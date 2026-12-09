import React, { createContext, useContext, useState, ReactNode, useEffect, useCallback, useRef } from 'react';
import { AppState, INITIAL_STATE, ViewType, OrderHistoryItem } from './types';
import {
  initFCMStartupReconciliation,
  showServiceWorkerNotification,
  syncOrderRemindersToBackend,
  playAlertChime,
  getCurrentFid,
  refreshDeviceRegistrationHeartbeat,
  sendDevicePresenceHeartbeat,
  getOrCreateSyncDeviceId,
  fetchCrossDeviceNotificationState,
  syncReadNotificationsToBackend,
  subscribeToNotificationStream,
  SyncedDeviceInfo,
  SyncedAlertEvent,
  ServerOrderReminder,
  CrossDeviceNotificationState,
} from './lib/fcm';
import { useBackgroundSync } from './utils/backgroundSync';
import { deduplicateHistoryList, smartFetchGoogleScript, normalizeUrgencyForSheet, isTemporaryOrderId, areDueDatesCompatible, getOrderDisplayLabel, isEditOrderValue, parseMainType, getPendingOfflineQueueOrderIds, hasPendingSyncForOrder } from './utils';
import { getOrderDueTimestamp } from './utils/orderWindow';
import { postToGoogleScript, DEFAULT_SPREADSHEET_ID, mergeRemoteSheetConfigs, resolveSpreadsheetIdForYear } from './utils/cloudConfig';


interface AppContextType {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  viewStack: ViewType[];
  notificationOrder: { id: string; missingLink: boolean } | null;
  openNotificationOrder: (id: string, missingLink?: boolean) => void;
  clearNotificationOrder: () => void;
  pushView: (view: ViewType, updates?: Partial<AppState>) => void;
  changeTab: (tab: ViewType) => void;
  startNewOrder: (view: ViewType, updates: Partial<AppState>) => void;
  popView: () => void;
  goHome: () => void;
  reset: () => void;
  resetOrderForm: () => void;
  generatedMessages: string[];
  setGeneratedMessages: (msgs: string[]) => void;
  history: OrderHistoryItem[];
  setHistory: React.Dispatch<React.SetStateAction<OrderHistoryItem[]>>;
  saveOrderToHistory: (messages: string[]) => void;
  updateOrderHistoryState: (updates: Partial<AppState>) => void;
  updateSpecificHistoryItem: (id: string, updates: Partial<AppState>) => void;
  deleteOrderFromHistory: (id: string, extraBlacklistIds?: string[]) => void;
  deleteLocalOrderFromHistory: (id: string) => 'removed' | 'changed' | 'pending';
  restoreOrderFromHistory: (id: string) => void;
  permanentlyDeleteOrderFromHistory: (id: string) => void;
  clearHistory: () => void;
  loadOrder: (item: OrderHistoryItem) => void;
  drafts: OrderHistoryItem[];
  saveAsDraft: () => void;
  deleteDraft: (id: string) => void;
  loadDraft: (item: OrderHistoryItem) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  appLanguage: 'ms' | 'en';
  toggleLanguage: () => void;
  isOnline: boolean;
  isSyncing: boolean;
  queueSize: number;
  lastSyncTime: number | null;
  syncOfflineQueue: () => Promise<void>;
  addToOfflineQueue: (payload: any, webhookUrl: string, orderId?: string) => void;
  deletedOrderIds: string[];
  historyDeliveryFilter: 'all' | 'delivered' | 'pending';
  setHistoryDeliveryFilter: (val: 'all' | 'delivered' | 'pending') => void;
  historyPendingTimeFilter: 'all' | 'today' | 'tomorrow' | '2days' | '3days';
  setHistoryPendingTimeFilter: (val: 'all' | 'today' | 'tomorrow' | '2days' | '3days') => void;
  remoteReminders: ServerOrderReminder[];
  recentSyncedAlerts: SyncedAlertEvent[];
  incomingAlertToast: SyncedAlertEvent | null;
  dismissIncomingAlertToast: () => void;
  syncedDevicesCount: number;
  syncedDevices: SyncedDeviceInfo[];
  sharedReadNotificationIds: string[];
  isSyncingNotifications: boolean;
  lastNotificationSyncAt: number | null;
  markNotificationsRead: (ids: string[], action?: 'read' | 'unread' | 'clear') => Promise<void>;
  syncAllDevicesNotifications: () => Promise<boolean>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('appTheme') as 'light' | 'dark';
      if (saved) return saved;
      return 'light';
    } catch {
      return 'light';
    }
  });

  const [appLanguage, setAppLanguage] = useState<'ms' | 'en'>(() => {
    try {
      const saved = localStorage.getItem('appLanguage') as 'ms' | 'en';
      if (saved) return saved;
      return 'ms';
    } catch {
      return 'ms';
    }
  });

  const [state, setState] = useState<AppState>(() => {
    try {
      const saved = localStorage.getItem('appState');
      const currentYear = String(new Date().getFullYear());
      const defaultSheetId = resolveSpreadsheetIdForYear(currentYear, DEFAULT_SPREADSHEET_ID);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...INITIAL_STATE,
          ...parsed,
          spreadsheetId: (parsed.spreadsheetId && String(parsed.spreadsheetId).trim()) || defaultSheetId,
          addons: Array.isArray(parsed.addons) ? parsed.addons : INITIAL_STATE.addons,
          clLangs: Array.isArray(parsed.clLangs) ? parsed.clLangs : INITIAL_STATE.clLangs,
          resumeLangs: Array.isArray(parsed.resumeLangs) ? parsed.resumeLangs : INITIAL_STATE.resumeLangs
        };
      }
      return { ...INITIAL_STATE, spreadsheetId: defaultSheetId };
    } catch {
      return INITIAL_STATE;
    }
  });
  
  const [viewStack, setViewStack] = useState<ViewType[]>(() => {
    try {
      const saved = localStorage.getItem('viewStack');
      return saved ? JSON.parse(saved) : ['home'];
    } catch {
      return ['home'];
    }
  });

  const [notificationOrder, setNotificationOrder] = useState<{ id: string; missingLink: boolean } | null>(null);
  const openNotificationOrder = useCallback((id: string, missingLink = false) => {
    setNotificationOrder({ id, missingLink });
    setViewStack(['home', 'history']);
  }, []);
  const clearNotificationOrder = useCallback(() => setNotificationOrder(null), []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get('notificationOrder');
    if (!id) return;
    openNotificationOrder(id, url.searchParams.get('notificationAction') === 'missing-link');
    url.searchParams.delete('notificationOrder');
    url.searchParams.delete('notificationAction');
    window.history.replaceState(window.history.state, '', url);
  }, [openNotificationOrder]);

  const [generatedMessages, setGeneratedMessages] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('generatedMessages');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

 const [history, setHistory] = useState<OrderHistoryItem[]>(() => {
  try {
    const saved = localStorage.getItem('orderHistory');

    if (!saved) {
      return [];
    }

    const parsed = JSON.parse(saved);

    return Array.isArray(parsed) ? deduplicateHistoryList(parsed) : [];
  } catch (error) {
    console.error(
      'Failed to load order history:',
      error
    );

    return [];
  }
});
  const historyRef = useRef(history);
  historyRef.current = history;
  const syncQueueInFlightRef = useRef(false);

  const [deletedOrderIds, setDeletedOrderIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('deletedOrderIds');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed.slice(-100) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem('deletedOrderIds', JSON.stringify(deletedOrderIds));
  }, [deletedOrderIds]);

  const [drafts, setDrafts] = useState<OrderHistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('orderDrafts');
      if (saved) {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed : [];
      }
      return [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem('appState', JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    localStorage.setItem('viewStack', JSON.stringify(viewStack));
  }, [viewStack]);

  useEffect(() => {
    localStorage.setItem('generatedMessages', JSON.stringify(generatedMessages));
  }, [generatedMessages]);

  useEffect(() => {
    localStorage.setItem('orderHistory', JSON.stringify(history));
  }, [history]);

  useEffect(() => {
    localStorage.setItem('orderDrafts', JSON.stringify(drafts));
  }, [drafts]);

  useEffect(() => {
    localStorage.setItem('appTheme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.body.classList.add('dark-theme-active');
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.remove('dark-theme-active');
    }
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('appLanguage', appLanguage);
  }, [appLanguage]);

  const deletedOrderIdsRef = useRef(deletedOrderIds);
  deletedOrderIdsRef.current = deletedOrderIds;
  const appLanguageRef = useRef(appLanguage);
  appLanguageRef.current = appLanguage;
  const isCheckingAlertsRef = useRef(false);

  const [remoteReminders, setRemoteReminders] = useState<ServerOrderReminder[]>([]);
  const [recentSyncedAlerts, setRecentSyncedAlerts] = useState<SyncedAlertEvent[]>([]);
  const [incomingAlertToast, setIncomingAlertToast] = useState<SyncedAlertEvent | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deliveredAlertIdsRef = useRef<string[]>((() => {
    try {
      const saved = localStorage.getItem('app_delivered_alert_ids');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed.slice(-100) : [];
    } catch {
      return [];
    }
  })());
  const [syncedDevicesCount, setSyncedDevicesCount] = useState<number>(0);
  const [syncedDevices, setSyncedDevices] = useState<SyncedDeviceInfo[]>([]);
  const [sharedReadNotificationIds, setSharedReadNotificationIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('app_read_notifications');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [isSyncingNotifications, setIsSyncingNotifications] = useState<boolean>(false);
  const [lastNotificationSyncAt, setLastNotificationSyncAt] = useState<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('app_read_notifications', JSON.stringify(sharedReadNotificationIds));
    } catch {}
  }, [sharedReadNotificationIds]);

  const dismissIncomingAlertToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setIncomingAlertToast(null);
  }, []);

  const processIncomingAlerts = useCallback((alerts: SyncedAlertEvent[]) => {
    if (!Array.isArray(alerts) || alerts.length === 0) return;

    const myDeviceId = getOrCreateSyncDeviceId();
    const myFidSuffix = getCurrentFid()?.slice(-8);
    const now = Date.now();
    const FRESH_WINDOW_MS = 5 * 60 * 1000;

    setRecentSyncedAlerts((prev) => {
      const map = new Map<string, SyncedAlertEvent>();
      for (const a of [...prev, ...alerts]) {
        if (a && a.id && now - (a.createdAt || now) < 24 * 60 * 60 * 1000) {
          map.set(a.id, a);
        }
      }
      return Array.from(map.values())
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .slice(0, 20);
    });

    let deliveredModified = false;
    const deliveredSet = new Set(deliveredAlertIdsRef.current);

    for (const alert of alerts) {
      if (!alert || !alert.id) continue;
      if (deliveredSet.has(alert.id)) continue;

      deliveredSet.add(alert.id);
      deliveredModified = true;

      const isFromSelf =
        (alert.senderDeviceId && alert.senderDeviceId === myDeviceId) ||
        (alert.senderFidSuffix && myFidSuffix && alert.senderFidSuffix === myFidSuffix);

      if (isFromSelf) continue;

      const isFresh = now - (alert.createdAt || now) <= FRESH_WINDOW_MS;
      if (!isFresh) continue;

      playAlertChime();
      showServiceWorkerNotification(alert.title || '🔥 Notifikasi Disegerakkan', {
        body: alert.body || '',
        tag: alert.id,
        data: { url: '/', orderId: alert.orderId },
      }).catch(() => {});

      setIncomingAlertToast(alert);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setIncomingAlertToast(null);
        toastTimerRef.current = null;
      }, 7000);
    }

    if (deliveredModified) {
      const trimmed = Array.from(deliveredSet).slice(-100);
      deliveredAlertIdsRef.current = trimmed;
      try {
        localStorage.setItem('app_delivered_alert_ids', JSON.stringify(trimmed));
      } catch {}
    }
  }, []);

  const applyCrossDeviceState = useCallback((data: Partial<CrossDeviceNotificationState>) => {
    if (!data) return;

    if (typeof data.activeDevicesCount === 'number') {
      setSyncedDevicesCount(data.activeDevicesCount);
    }
    if (Array.isArray(data.devices)) {
      setSyncedDevices(data.devices);
    }

    if (Array.isArray(data.recentAlerts)) {
      processIncomingAlerts(data.recentAlerts);
    }

    if (Array.isArray(data.readNotificationIds)) {
      setSharedReadNotificationIds((prev) => {
        const merged = Array.from(new Set([...prev, ...data.readNotificationIds!]));
        return merged.length === prev.length && merged.every((id, idx) => prev[idx] === id) ? prev : merged;
      });
    }

    if (Array.isArray(data.reminders)) {
      const currentDeleted = deletedOrderIdsRef.current;
      const isBlacklistedReminder = (r: ServerOrderReminder) =>
        currentDeleted.includes(r.id) ||
        Boolean(r.orderId && currentDeleted.includes(r.orderId)) ||
        Boolean(Array.isArray(r.previousIds) && r.previousIds.some((pid) => currentDeleted.includes(pid)));

      const filteredRemote = data.reminders.filter((r) => !r.isDeleted && !isBlacklistedReminder(r));
      setRemoteReminders(filteredRemote);

      // Merge remote order state updates (delivery, delete, alert flags, links) into matching local history
      const now = Date.now();
      const byId = new Map<string, ServerOrderReminder>();
      for (const r of data.reminders) {
        const rid = String(r.id ?? '').trim();
        const roid = String(r.orderId ?? '').trim();
        if (rid) byId.set(rid, r);
        if (roid) byId.set(roid, r);
      }
      for (const r of data.reminders) {
        if (Array.isArray(r.previousIds)) {
          for (const pid of r.previousIds) {
            const p = String(pid || '').trim();
            if (p && !byId.has(p)) byId.set(p, r);
          }
        }
      }

      const pendingQueueIds = getPendingOfflineQueueOrderIds();
      setHistory((prev) => {
        let changed = false;
        const updated = [...prev];
        const existingKeys = new Set<string>();
        for (const item of prev) {
          const itemId = String(item.id ?? '').trim();
          const stateOrderId = String(item.state?.orderId ?? '').trim();
          const stateHistoryId = String(item.state?.historyId ?? '').trim();
          if (itemId) existingKeys.add(itemId);
          if (stateOrderId) existingKeys.add(stateOrderId);
          if (stateHistoryId) existingKeys.add(stateHistoryId);
          if (Array.isArray(item.state?.previousOrderIds)) {
            item.state.previousOrderIds.forEach((p) => {
              const s = String(p || '').trim();
              if (s) existingKeys.add(s);
            });
          }
        }

        // 1. Update existing local items
        const mapped = updated.map((item) => {
          if (!item?.state) return item;
          const itemId = String(item.id ?? '').trim();
          const stateOrderId = String(item.state.orderId ?? '').trim();
          const prevIds = Array.isArray(item.state.previousOrderIds) ? item.state.previousOrderIds : [];
          let remote =
            (itemId ? byId.get(itemId) : undefined) ||
            (stateOrderId ? byId.get(stateOrderId) : undefined);
          if (!remote) {
            for (const pid of prevIds) {
              const candidate = byId.get(String(pid || '').trim());
              if (candidate) {
                remote = candidate;
                break;
              }
            }
          }
          if (!remote) return item;

          // Guard against accidental cross-order collision when both have distinct permanent IDs and different due dates
          const remoteCanonical = !isTemporaryOrderId(remote.orderId)
            ? String(remote.orderId).trim()
            : (!isTemporaryOrderId(remote.id) ? String(remote.id).trim() : '');
          const localCanonical = !isTemporaryOrderId(stateOrderId)
            ? stateOrderId
            : (!isTemporaryOrderId(itemId) ? itemId : '');
          if (
            remoteCanonical &&
            localCanonical &&
            remoteCanonical !== localCanonical &&
            (remote.customerDue || remote.dueTimestamp) &&
            (item.state.customerDue || item.state.dueTimestamp) &&
            !areDueDatesCompatible(item.state.customerDue, item.state.dueTimestamp, remote.customerDue, remote.dueTimestamp)
          ) {
            return item;
          }

          const localModified = Number(item.state.lastModifiedLocally) || Number(item.timestamp) || 0;
          const remoteModified = Number(remote.updatedAtMs) || (remote.updatedAt ? Date.parse(remote.updatedAt) || 0 : 0);
          const recentlyEditedLocally = now - (item.state.lastModifiedLocally || 0) < 45000;
          if (recentlyEditedLocally && remoteModified <= localModified) return item;

          const remoteIsNewer = remoteModified > localModified || (!item.state.lastModifiedLocally && remoteModified > 0);
          const hasPendingLocalSync = hasPendingSyncForOrder(pendingQueueIds, item);

          let mod = false;
          let nextItemId = itemId;
          const nextState = { ...item.state };

          if (remoteCanonical && (itemId !== remoteCanonical || stateOrderId !== remoteCanonical)) {
            if (isTemporaryOrderId(itemId) || stateOrderId === remoteCanonical || remoteIsNewer) {
              const prevSet = new Set<string>(prevIds);
              [itemId, stateOrderId, item.state.historyId].forEach((c) => {
                const s = String(c || '').trim();
                if (s && s !== remoteCanonical) prevSet.add(s);
              });
              nextItemId = remoteCanonical;
              nextState.orderId = remoteCanonical;
              nextState.historyId = remoteCanonical;
              const nextPrev = Array.from(prevSet).slice(-20);
              if (nextPrev.length > 0) nextState.previousOrderIds = nextPrev;
              existingKeys.add(remoteCanonical);
              mod = true;
            }
          }

          if (remote.hasNotified20Min && !nextState.hasNotified) {
            nextState.hasNotified = true;
            mod = true;
          }
          if (remote.hasDueAlerted && !nextState.hasDueAlerted) {
            nextState.hasDueAlerted = true;
            mod = true;
          }
          if (remote.hasThreeHourAlerted && !nextState.hasThreeHourChecked) {
            nextState.hasThreeHourChecked = true;
            nextState.threeHourAlerted = true;
            mod = true;
          }

          if (remoteIsNewer) {
            if (!hasPendingLocalSync && !recentlyEditedLocally && remote.isDelivered !== undefined && remote.isDelivered !== Boolean(nextState.isDelivered)) {
              nextState.isDelivered = remote.isDelivered;
              mod = true;
            }
            if (remote.isDeleted && !nextState.isDeleted) {
              nextState.isDeleted = true;
              mod = true;
            }
            if (remote.customerName && remote.customerName !== nextState.customerName) {
              nextState.customerName = remote.customerName;
              mod = true;
            }
            if (remote.customerPhone !== undefined && remote.customerPhone !== (nextState.customerPhone || '')) {
              nextState.customerPhone = remote.customerPhone;
              mod = true;
            }
            if (remote.customerDue !== undefined && remote.customerDue !== (nextState.customerDue || '')) {
              nextState.customerDue = remote.customerDue;
              mod = true;
            }
            if (remote.dueTimestamp !== undefined && remote.dueTimestamp !== (nextState.dueTimestamp || 0)) {
              nextState.dueTimestamp = remote.dueTimestamp;
              mod = true;
            }
            if (remote.customerOrder && remote.customerOrder !== nextState.customerOrder) {
              nextState.customerOrder = remote.customerOrder;
              nextState.mainType = remote.mainType || parseMainType(remote.customerOrder);
              nextState.isEditMode = isEditOrderValue(remote.customerOrder || remote.mainType);
              mod = true;
            } else if (remote.mainType && remote.mainType !== nextState.mainType) {
              nextState.mainType = remote.mainType;
              if (isEditOrderValue(remote.mainType)) {
                nextState.isEditMode = true;
              }
              mod = true;
            }
            if (remote.customerTemplate !== undefined && remote.customerTemplate !== (nextState.customerTemplate || '')) {
              nextState.customerTemplate = remote.customerTemplate;
              nextState.template = remote.customerTemplate;
              mod = true;
            }
            if (remote.customerBahasa !== undefined && remote.customerBahasa !== (nextState.customerBahasa || '')) {
              nextState.customerBahasa = remote.customerBahasa;
              mod = true;
            }
            if (remote.customerAddOn !== undefined && remote.customerAddOn !== (nextState.customerAddOn || '')) {
              nextState.customerAddOn = remote.customerAddOn;
              mod = true;
            }
            if (remote.customerJenis !== undefined && remote.customerJenis !== (nextState.customerJenis || '')) {
              nextState.customerJenis = remote.customerJenis;
              mod = true;
            }
            if (typeof remote.price === 'number' && remote.price !== (nextState.price ?? 0)) {
              nextState.price = remote.price;
              nextState.itemPrice = remote.price;
              nextState.harga = remote.price;
              nextState.bayaran = remote.price;
              mod = true;
            }
            if (remote.googleSheetLink !== undefined && remote.googleSheetLink !== (nextState.googleSheetLink || '')) {
              nextState.googleSheetLink = remote.googleSheetLink;
              nextState.orderLink = remote.googleSheetLink;
              mod = true;
            }
            if (mod && remoteModified > 0) {
              nextState.lastModifiedLocally = remoteModified;
            }
          } else if (remote.googleSheetLink && !nextState.googleSheetLink) {
            nextState.googleSheetLink = remote.googleSheetLink;
            nextState.orderLink = remote.googleSheetLink;
            mod = true;
          }

          if (mod) {
            changed = true;
            return { ...item, id: nextItemId, state: nextState };
          }
          return item;
        });

        // 2. Automatically add any remote reminders not yet present in local history
        for (const rem of filteredRemote) {
          const remId = String(rem.id ?? '').trim();
          const remOrderId = String(rem.orderId ?? '').trim();
          const remPrevIds = Array.isArray(rem.previousIds) ? rem.previousIds.map((p) => String(p || '').trim()).filter(Boolean) : [];
          if (
            !remId ||
            existingKeys.has(remId) ||
            (remOrderId && existingKeys.has(remOrderId)) ||
            remPrevIds.some((pid) => existingKeys.has(pid))
          ) {
            continue;
          }
          if (rem.isDeleted) continue;

          const canonicalRemId = !isTemporaryOrderId(remOrderId) ? remOrderId : remId;
          const remUpdatedMs = Number(rem.updatedAtMs) || (rem.updatedAt ? Date.parse(rem.updatedAt) || 0 : 0);
          const remPrice = typeof rem.price === 'number' ? rem.price : 0;
          const synthesized: OrderHistoryItem = {
            id: canonicalRemId,
            timestamp: rem.createdAt ? Date.parse(rem.createdAt) || now : now,
            state: {
              ...INITIAL_STATE,
              historyId: canonicalRemId,
              orderId: remOrderId || canonicalRemId,
              ...(remPrevIds.length > 0 ? { previousOrderIds: remPrevIds.filter((p) => p !== canonicalRemId) } : {}),
              customerName: rem.customerName || 'Pelanggan',
              customerPhone: rem.customerPhone || '',
              customerDue: rem.customerDue || '',
              customerOrder: rem.customerOrder || rem.mainType || 'Pesanan',
              customerTemplate: rem.customerTemplate || '',
              template: rem.customerTemplate || '',
              customerBahasa: rem.customerBahasa || '',
              customerAddOn: rem.customerAddOn || '',
              customerJenis: rem.customerJenis || '',
              price: remPrice,
              itemPrice: remPrice,
              harga: remPrice,
              bayaran: remPrice,
              mainType: rem.mainType || parseMainType(rem.customerOrder),
              isEditMode: isEditOrderValue(rem.customerOrder || rem.mainType),
              subType: rem.subType || '',
              dueTimestamp: rem.dueTimestamp || 0,
              isDelivered: Boolean(rem.isDelivered),
              isDeleted: Boolean(rem.isDeleted),
              googleSheetLink: rem.googleSheetLink || '',
              orderLink: rem.googleSheetLink || '',
              hasNotified: rem.hasNotified20Min,
              hasDueAlerted: rem.hasDueAlerted,
              hasThreeHourChecked: rem.hasThreeHourAlerted,
              threeHourAlerted: rem.hasThreeHourAlerted,
              lastModifiedLocally: remUpdatedMs || undefined,
              syncStatus: 'synced',
              syncLastSuccess: now,
            },
            messages: [],
          };
          mapped.unshift(synthesized);
          existingKeys.add(remId);
          existingKeys.add(canonicalRemId);
          if (remOrderId) existingKeys.add(remOrderId);
          remPrevIds.forEach((p) => existingKeys.add(p));
          changed = true;
        }

        return changed ? deduplicateHistoryList(mapped) : prev;
      });
    }

    if (data.sheetConfigs) {
      mergeRemoteSheetConfigs(data.sheetConfigs);
      setState((prev) => {
        if (prev.spreadsheetId && prev.spreadsheetId.trim()) return prev;
        const resolved = resolveSpreadsheetIdForYear(String(new Date().getFullYear()), DEFAULT_SPREADSHEET_ID);
        return resolved ? { ...prev, spreadsheetId: resolved } : prev;
      });
    }

    setLastNotificationSyncAt(Date.now());
  }, [processIncomingAlerts]);

  const syncAllDevicesNotifications = useCallback(async (): Promise<boolean> => {
    setIsSyncingNotifications(true);
    try {
      const [heartbeat] = await Promise.all([
        sendDevicePresenceHeartbeat().catch(() => null),
        refreshDeviceRegistrationHeartbeat().catch(() => {}),
      ]);
      if (heartbeat) {
        setSyncedDevicesCount(heartbeat.activeDevicesCount);
        setSyncedDevices(heartbeat.devices);
      }
      const stateData = await fetchCrossDeviceNotificationState();
      if (stateData) {
        applyCrossDeviceState(stateData);
        return true;
      }
      return Boolean(heartbeat);
    } finally {
      setIsSyncingNotifications(false);
    }
  }, [applyCrossDeviceState]);

  const markNotificationsRead = useCallback(
    async (ids: string[], action: 'read' | 'unread' | 'clear' = 'read') => {
      if (action === 'clear') {
        setSharedReadNotificationIds([]);
      } else if (action === 'unread') {
        setSharedReadNotificationIds((prev) => prev.filter((id) => !ids.includes(id)));
      } else {
        setSharedReadNotificationIds((prev) => Array.from(new Set([...prev, ...ids])));
      }

      const serverIds = await syncReadNotificationsToBackend(ids, action);
      if (Array.isArray(serverIds)) {
        setSharedReadNotificationIds(serverIds);
      }
    },
    []
  );

  // Mount-only FCM lifecycle reconciliation, SSE cross-device stream, & Service Worker notification click handler
  useEffect(() => {
    let cleanupFCM: (() => void) | undefined;
    initFCMStartupReconciliation().then((cleanup) => {
      cleanupFCM = cleanup;
    }).catch(console.warn);

    // Initial universal device heartbeat + cross-device notification state pull
    syncAllDevicesNotifications().catch(() => {});

    let syncDebounce: ReturnType<typeof setTimeout> | null = null;
    const triggerDebouncedPull = () => {
      if (syncDebounce) clearTimeout(syncDebounce);
      syncDebounce = setTimeout(() => {
        fetchCrossDeviceNotificationState().then((d) => {
          if (d) applyCrossDeviceState(d);
        }).catch(() => {});
      }, 200);
    };

    const cleanupSSE = subscribeToNotificationStream((evt) => {
      if (evt.reason === 'test_alert') {
        const incoming: SyncedAlertEvent = evt.alert || {
          id: evt.id || `sse_test_${evt.timestamp || Date.now()}`,
          type: 'test_alert',
          title: evt.title || '🔥 Ujian Notifikasi',
          body: evt.body || 'Ujian notifikasi disegerakkan dari peranti lain.',
          senderDeviceId: evt.senderDeviceId,
          senderDeviceLabel: evt.senderDeviceLabel,
          senderFidSuffix: evt.senderFidSuffix,
          createdAt: evt.timestamp || evt.createdAt || Date.now(),
        };
        processIncomingAlerts([incoming]);
        return;
      }

      if (evt.reason === 'order_alert') {
        const incoming: SyncedAlertEvent = evt.alert || {
          id: evt.id || `sse_order_${evt.orderId || Date.now()}`,
          type: 'order_alert',
          title: evt.title || 'Peringatan Tempahan',
          body: evt.body || '',
          orderId: evt.orderId,
          createdAt: evt.timestamp || Date.now(),
        };
        processIncomingAlerts([incoming]);
      }

      if (Array.isArray(evt.readNotificationIds)) {
        setSharedReadNotificationIds(evt.readNotificationIds);
      }
      if (typeof evt.activeDevicesCount === 'number') {
        setSyncedDevicesCount(evt.activeDevicesCount);
      }

      if (evt.reason === 'connected') {
        sendDevicePresenceHeartbeat().then((hb) => {
          if (hb) {
            setSyncedDevicesCount(hb.activeDevicesCount);
            setSyncedDevices(hb.devices);
          }
        }).catch(() => {});
        triggerDebouncedPull();
        return;
      }

      if (evt.reason === 'sheets_updated') {
        if (evt.sheetConfigs) {
          mergeRemoteSheetConfigs(evt.sheetConfigs);
        } else {
          triggerDebouncedPull();
        }
        return;
      }

      if (
        evt.reason === 'reminders_updated' ||
        evt.reason === 'devices_updated' ||
        evt.reason === 'read_updated' ||
        evt.reason === 'order_alert'
      ) {
        triggerDebouncedPull();
      }
    });

    let lastFocusSync = Date.now();
    const handleVisibilityOrFocus = () => {
      if (!navigator.onLine || document.visibilityState !== 'visible' || Date.now() - lastFocusSync < 60_000) return;
      lastFocusSync = Date.now();
      syncAllDevicesNotifications().catch(() => {});
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    let lastHeartbeat = Date.now();
    const periodicSync = setInterval(() => {
      if (!navigator.onLine || document.visibilityState !== 'visible') return;
      if (Date.now() - lastHeartbeat >= 5 * 60_000) {
        lastHeartbeat = Date.now();
        sendDevicePresenceHeartbeat().catch(() => {});
      }
      fetchCrossDeviceNotificationState().then((d) => {
        if (d) applyCrossDeviceState(d);
      }).catch(() => {});
    }, 120_000);

    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === 'NOTIFICATION_CLICKED' && event.data.orderId) {
        openNotificationOrder(String(event.data.orderId), event.data.missingLink === true);
      }
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    }

    return () => {
      if (cleanupFCM) {
        cleanupFCM();
      }
      cleanupSSE();
      if (syncDebounce) clearTimeout(syncDebounce);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      clearInterval(periodicSync);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
      }
    };
  }, [applyCrossDeviceState, openNotificationOrder, processIncomingAlerts, syncAllDevicesNotifications]);

  // Client-side foreground reminders loop (30s interval + triggered when orders update)
  useEffect(() => {
    const GOOGLE_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbw5KpBvJyFpIXmsHueg4XPSRkZ0mg6kxHqjMGp3WEs8Hx_JodvKSoKEg6RMsdH54iCa/exec';

    const extractId = (input: string) => {
      if (!input) return '';
      const trimmed = input.trim();
      if (trimmed.includes('docs.google.com/spreadsheets/d/')) {
        const matches = trimmed.match(/\/d\/([a-zA-Z0-9-_]+)/);
        return matches ? matches[1] : trimmed;
      }
      return trimmed;
    };

    const getActiveScriptUrl = (sId?: string) => {
      const globalUrl = localStorage.getItem('db_global_script_url');
      if (globalUrl && globalUrl.trim() !== '') {
        return globalUrl.trim();
      }
      const savedSheets = localStorage.getItem('db_annual_sheets');
      const annualSheets = savedSheets ? JSON.parse(savedSheets) : [];
      if (sId) {
        const targetId = extractId(sId);
        const found = annualSheets.find((s: any) => extractId(s.spreadsheetId) === targetId);
        if (found && found.scriptUrl && found.scriptUrl.trim() !== '') {
          return found.scriptUrl.trim();
        }
      }
      const firstActive = annualSheets.find((s: any) => s.scriptUrl && s.scriptUrl.trim() !== '');
      if (firstActive) {
        return firstActive.scriptUrl.trim();
      }
      return GOOGLE_SCRIPT_URL;
    };

    const jsonpRequest = (url: URL, _callbackName?: string): Promise<any> => {
      return smartFetchGoogleScript(url, 50000);
    };

    const checkAlerts = async () => {
      if (isCheckingAlertsRef.current) return;
      isCheckingAlertsRef.current = true;

      try {
        const currentHistory = historyRef.current;
        const currentDeleted = deletedOrderIdsRef.current;
        const lang = appLanguageRef.current;
        const now = Date.now();
        const TWENTY_MINS = 20 * 60 * 1000;
        const THREE_HOURS = 3 * 60 * 60 * 1000;
        const FORTY_EIGHT_HOURS = 48 * 60 * 60 * 1000;

        const pendingUpdates: { id: string; updates: Partial<AppState> }[] = [];

        for (const item of currentHistory) {
          if (!item?.state) continue;
          if (item.state.isDeleted || currentDeleted.includes(item.id) || (item.state.orderId && currentDeleted.includes(item.state.orderId))) {
            continue;
          }

          const { hasNotified, hasDueAlerted, hasThreeHourChecked, customerName, subType, isDelivered } = item.state;
          const displayOrderType = getOrderDisplayLabel(item.state);
          const dueTimestamp = getOrderDueTimestamp(item);

          if (dueTimestamp && !isDelivered) {
            const timeUntilDue = dueTimestamp - now;

            // 1. Check 3 hours before due time
            if (timeUntilDue > 0 && timeUntilDue <= THREE_HOURS && !hasThreeHourChecked) {
              const spreadsheetId = item.state?.spreadsheetId || '1kUAJYUVhr9bPYErtpnohpvuGGyhBSvJyEOIyzEFivJo';
              const oId = String(item.state?.orderId || (!isTemporaryOrderId(item.id) ? item.id : '') || '').trim();
              const altOId = String(
                (item.id && item.id !== oId ? item.id : '') ||
                (Array.isArray(item.state?.previousOrderIds) ? item.state.previousOrderIds[0] : '') ||
                ''
              ).trim();

              if (oId && spreadsheetId) {
                const callbackName = 'jsonp_auto_sync_' + Math.round(100000 * Math.random()) + '_' + item.id;
                const url = new URL(getActiveScriptUrl(spreadsheetId));
                url.searchParams.append('action', 'get_link');
                url.searchParams.append('orderId', oId);
                if (altOId) url.searchParams.append('oldOrderId', altOId);
                if (item.state?.customerName) url.searchParams.append('name', String(item.state.customerName));
                if (item.state?.customerPhone) url.searchParams.append('phone', String(item.state.customerPhone));
                if (item.state?.customerDue) url.searchParams.append('due', String(item.state.customerDue));
                url.searchParams.append('spreadsheetId', spreadsheetId);
                url.searchParams.append('callback', callbackName);

                jsonpRequest(url, callbackName)
                  .then(async (data) => {
                    const returnedId = String(data?.orderId || '').trim();
                    const idUpgrade =
                      returnedId && !isTemporaryOrderId(returnedId) && returnedId !== oId
                        ? { orderId: returnedId, historyId: returnedId }
                        : {};
                    if (data && data.status === 'success' && data.link) {
                      updateSpecificHistoryItem(item.id, {
                        googleSheetLink: data.link,
                        orderLink: data.link,
                        hasThreeHourChecked: true,
                        threeHourAlerted: true,
                        ...idUpgrade,
                      });
                    } else {
                      let displayed = false;
                      if (!item.state.googleSheetLink || item.state.googleSheetLink.trim() === '') {
                        const notifyTitle = lang === 'ms' ? 'Status Tempahan' : 'Ask Order Status';
                        const notifyBody = `${customerName || 'Customer'} (${displayOrderType || 'Tempahan'}) - Dah siap ke belum? Link masih belum dimasukkan.`;
                        displayed = await showServiceWorkerNotification(notifyTitle, {
                          body: notifyBody,
                          tag: `three_hour_${item.id}`,
                          data: { orderId: item.state?.orderId || item.id, url: '/' }
                        });
                        if (displayed) playAlertChime();
                      }
                      if (displayed || data) {
                        updateSpecificHistoryItem(item.id, {
                          hasThreeHourChecked: true,
                          threeHourAlerted: true
                        });
                      }
                    }
                  })
                  .catch(async (err) => {
                    console.warn('Auto background sync failed:', err);
                    if (!item.state.googleSheetLink || item.state.googleSheetLink.trim() === '') {
                      const notifyTitle = lang === 'ms' ? 'Status Tempahan' : 'Ask Order Status';
                      const notifyBody = `${customerName || 'Customer'} (${displayOrderType || 'Tempahan'}) - Dah siap ke belum? Link masih belum dimasukkan.`;
                      const displayed = await showServiceWorkerNotification(notifyTitle, {
                        body: notifyBody,
                        tag: `three_hour_${item.id}`,
                        data: { orderId: item.state?.orderId || item.id, url: '/' }
                      });
                      if (displayed) {
                        playAlertChime();
                        updateSpecificHistoryItem(item.id, {
                          hasThreeHourChecked: true,
                          threeHourAlerted: true
                        });
                      }
                    }
                  });
              } else {
                if (!item.state.googleSheetLink || item.state.googleSheetLink.trim() === '') {
                  const notifyTitle = lang === 'ms' ? 'Status Tempahan' : 'Ask Order Status';
                  const notifyBody = `${customerName || 'Customer'} (${displayOrderType || 'Tempahan'}) - Dah siap ke belum? Link masih belum dimasukkan.`;
                  const displayed = await showServiceWorkerNotification(notifyTitle, {
                    body: notifyBody,
                    tag: `three_hour_${item.id}`,
                    data: { orderId: item.state?.orderId || item.id, url: '/' }
                  });
                  if (displayed) {
                    playAlertChime();
                    pendingUpdates.push({ id: item.id, updates: { hasThreeHourChecked: true, threeHourAlerted: true } });
                  }
                }
              }
            }

            // 2. Check 20 mins logic
            if (!hasNotified && timeUntilDue > 0 && timeUntilDue <= TWENTY_MINS) {
              const title = lang === 'ms' ? 'Pesanan Bakal Selesai!' : 'Order Due Soon!';
              const body = lang === 'ms'
                ? `Pesanan untuk ${customerName || 'Pelanggan'} (${displayOrderType}${subType && !isEditOrderValue(displayOrderType) ? ' ' + subType : ''}) berbaki kurang dari 20 minit!`
                : `Order for ${customerName || 'Customer'} (${displayOrderType}${subType && !isEditOrderValue(displayOrderType) ? ' ' + subType : ''}) is due in less than 20 minutes!`;

              const displayed = await showServiceWorkerNotification(title, {
                body,
                tag: `due_soon_${item.id}`,
                data: { orderId: item.state?.orderId || item.id, url: '/' }
              });

              if (displayed) {
                playAlertChime();
                pendingUpdates.push({ id: item.id, updates: { hasNotified: true } });
              }
            }

            // 3. Check "Due Now" logic (within last 48h to avoid spamming ancient orders)
            if (!hasDueAlerted && timeUntilDue <= 0 && timeUntilDue >= -FORTY_EIGHT_HOURS) {
              const title = lang === 'ms' ? 'Tempahan Sudah Sampai Tempoh!' : 'Order Deadline Reached!';
              const body = lang === 'ms'
                ? `Tempahan untuk ${customerName || 'Pelanggan'} (${displayOrderType}${subType && !isEditOrderValue(displayOrderType) ? ' ' + subType : ''}) sudah sampai tempoh sekarang!`
                : `Order for ${customerName || 'Customer'} (${displayOrderType}${subType && !isEditOrderValue(displayOrderType) ? ' ' + subType : ''}) is due now!`;

              const displayed = await showServiceWorkerNotification(title, {
                body,
                tag: `due_now_${item.id}`,
                data: { orderId: item.state?.orderId || item.id, url: '/' }
              });

              if (displayed) {
                playAlertChime();
                pendingUpdates.push({ id: item.id, updates: { hasDueAlerted: true } });
              }
            }
          }
        }

        if (pendingUpdates.length > 0) {
          setHistory(prevHistory => {
            return prevHistory.map(item => {
              const match = pendingUpdates.find(u => u.id === item.id);
              if (match && item.state) {
                return {
                  ...item,
                  state: {
                    ...item.state,
                    ...match.updates
                  }
                };
              }
              return item;
            });
          });
        }
      } finally {
        isCheckingAlertsRef.current = false;
      }
    };

    const interval = setInterval(checkAlerts, 30000);
    checkAlerts();

    return () => {
      clearInterval(interval);
    };
  }, []);

  // Synchronize active order reminders & metadata to backend whenever any order status, fields, due timestamp, or deletion changes
  const reminderSyncPayload = history
    .filter(item => item?.state && item.id)
    .map(item => ({
      id: item.id,
      orderId: item.state.orderId,
      ...(Array.isArray(item.state.previousOrderIds) && item.state.previousOrderIds.length > 0
        ? { previousIds: item.state.previousOrderIds }
        : {}),
      customerName: item.state.customerName || 'Pelanggan',
      customerPhone: item.state.customerPhone || item.state.phone || '',
      customerDue: item.state.customerDue || '',
      customerOrder: item.state.customerOrder || getOrderDisplayLabel(item.state),
      customerTemplate: item.state.customerTemplate || item.state.template || '',
      customerBahasa: item.state.customerBahasa || '',
      customerAddOn: item.state.customerAddOn || '',
      customerJenis: item.state.customerJenis || item.state.urgency || '',
      price: Number(item.state.bayaran ?? item.state.harga ?? item.state.price ?? item.state.itemPrice ?? 0) || 0,
      mainType: item.state.mainType || 'Pesanan',
      subType: item.state.subType || '',
      dueTimestamp: getOrderDueTimestamp(item) || 0,
      isDelivered: Boolean(item.state.isDelivered),
      isDeleted: Boolean(
        item.state.isDeleted ||
        deletedOrderIds.includes(item.id) ||
        (item.state.orderId && deletedOrderIds.includes(item.state.orderId))
      ),
      hasNotified20Min: Boolean(item.state.hasNotified),
      hasDueAlerted: Boolean(item.state.hasDueAlerted),
      hasThreeHourAlerted: Boolean(item.state.hasThreeHourChecked || item.state.threeHourAlerted),
      googleSheetLink: item.state.googleSheetLink || item.state.orderLink || '',
      language: appLanguage,
      updatedAtMs: item.state.lastModifiedLocally || item.timestamp || 0,
    }));

  const reminderSyncSignature = reminderSyncPayload
    .map(o => `${o.id}:${o.orderId || ''}:${(o.previousIds || []).join(',')}:${o.dueTimestamp}:${o.isDelivered ? 1 : 0}:${o.isDeleted ? 1 : 0}:${o.hasNotified20Min ? 1 : 0}:${o.hasDueAlerted ? 1 : 0}:${o.updatedAtMs}:${o.customerName}:${o.customerPhone}:${o.googleSheetLink}`)
    .join('|');

  useEffect(() => {
    const timer = setTimeout(() => {
      syncOrderRemindersToBackend(reminderSyncPayload).then(res => {
        if (res?.reminderStates) {
          setHistory(prev => {
            let changed = false;
            const updated = prev.map(item => {
              const serverState =
                res.reminderStates?.[item.id] ||
                (item.state?.orderId ? res.reminderStates?.[item.state.orderId] : undefined);
              if (serverState && item.state) {
                let mod = false;
                const nextState = { ...item.state };
                if (serverState.hasNotified20Min && !nextState.hasNotified) {
                  nextState.hasNotified = true;
                  mod = true;
                }
                if (serverState.hasDueAlerted && !nextState.hasDueAlerted) {
                  nextState.hasDueAlerted = true;
                  mod = true;
                }
                if (serverState.hasThreeHourAlerted && !nextState.hasThreeHourChecked) {
                  nextState.hasThreeHourChecked = true;
                  nextState.threeHourAlerted = true;
                  mod = true;
                }
                if (mod) {
                  changed = true;
                  return { ...item, state: nextState };
                }
              }
              return item;
            });
            return changed ? updated : prev;
          });
        }
        if (res?.allReminders || res?.recentAlerts || res?.readNotificationIds || typeof res?.activeDevicesCount === 'number') {
          applyCrossDeviceState({
            reminders: res.allReminders,
            recentAlerts: res.recentAlerts,
            readNotificationIds: res.readNotificationIds,
            activeDevicesCount: res.activeDevicesCount,
          });
        }
      }).catch(() => {});
    }, 800);

    return () => clearTimeout(timer);
  }, [reminderSyncSignature, appLanguage, applyCrossDeviceState]);

  const [isOnline, setIsOnline] = useState<boolean>(() => typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [historyDeliveryFilter, setHistoryDeliveryFilter] = useState<'all' | 'delivered' | 'pending'>('pending');
  const [historyPendingTimeFilter, setHistoryPendingTimeFilter] = useState<'all' | 'today' | 'tomorrow' | '2days' | '3days'>('today');
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [queueSize, setQueueSize] = useState<number>(() => {
    try {
      const q = localStorage.getItem('db_offline_sync_queue');
      if (q) {
        const parsed = JSON.parse(q);
        return Array.isArray(parsed) ? parsed.length : 0;
      }
    } catch {}
    return 0;
  });
  const [lastSyncTime, setLastSyncTime] = useState<number | null>(() => {
    try {
      const t = localStorage.getItem('db_last_sync_time');
      return t ? parseInt(t, 10) : null;
    } catch {
      return null;
    }
  });

  const updateQueueSize = () => {
    try {
      const q = localStorage.getItem('db_offline_sync_queue');
      if (q) {
        const parsed = JSON.parse(q);
        setQueueSize(Array.isArray(parsed) ? parsed.length : 0);
        return;
      }
    } catch {}
    setQueueSize(0);
  };

  const addToOfflineQueue = (payload: any, webhookUrl: string, orderId: string = '') => {
    try {
      const queueStr = localStorage.getItem('db_offline_sync_queue');
      let queue: any[] = queueStr ? JSON.parse(queueStr) : [];
      if (!Array.isArray(queue)) queue = [];
      const targetId = String(orderId || payload?.orderId || payload?.rowData?.[10] || '').trim();
      const action = payload?.action;

      if (targetId && action === 'update_delivered') {
        const nextDelivered = Boolean(payload?.isDelivered);
        queue = queue
          .filter((q: any) => {
            const qId = String(q?.id || q?.payload?.orderId || '').trim();
            return !(q?.payload?.action === 'update_delivered' && qId === targetId);
          })
          .map((q: any) => {
            const qId = String(q?.id || q?.payload?.rowData?.[10] || q?.payload?.orderId || '').trim();
            if (q?.payload?.action === 'update_order' && qId === targetId && Array.isArray(q.payload.rowData)) {
              const nextRow = [...q.payload.rowData];
              nextRow[0] = nextDelivered;
              return { ...q, payload: { ...q.payload, rowData: nextRow } };
            }
            return q;
          });
      } else if (targetId && action === 'update_order') {
        queue = queue.filter((q: any) => {
          const qId = String(q?.id || q?.payload?.rowData?.[10] || q?.payload?.orderId || '').trim();
          return !(q?.payload?.action === 'update_order' && qId === targetId);
        });
      }

      const uid = Math.random().toString(36).substring(2) + Date.now().toString(36);
      queue.push({
        uid,
        payload,
        webhookUrl,
        id: orderId,
        timestamp: Date.now()
      });
      localStorage.setItem('db_offline_sync_queue', JSON.stringify(queue));
      updateQueueSize();
    } catch (e) {
      console.warn('Failed to add to offline queue', e);
    }
  };

  const syncOfflineQueue = async () => {
    if (syncQueueInFlightRef.current) {
      return;
    }
    if (!navigator.onLine) {
      setIsOnline(false);
      return;
    }
    setIsOnline(true);

    const queueStr = localStorage.getItem('db_offline_sync_queue');
    if (!queueStr) {
      updateQueueSize();
      return;
    }

    let queue: any[] = [];
    try {
      queue = JSON.parse(queueStr);
    } catch (e) {
      localStorage.removeItem('db_offline_sync_queue');
      updateQueueSize();
      return;
    }

    if (!Array.isArray(queue) || queue.length === 0) {
      updateQueueSize();
      return;
    }

    syncQueueInFlightRef.current = true;
    setIsSyncing(true);
    let processedCount = 0;

    try {
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        if (!navigator.onLine) {
          setIsOnline(false);
          break;
        }

        try {
          let payloadToSend = item.payload;
          const targetOrderId = String(item.id || item.payload?.rowData?.[10] || item.payload?.orderId || '').trim();
          const matchedLocalOrder = targetOrderId
            ? historyRef.current.find(h => matchesTargetId(h, targetOrderId))
            : undefined;

          if (
            payloadToSend?.action === 'update_order' &&
            Array.isArray(payloadToSend?.rowData) &&
            payloadToSend.rowData.length > 7
          ) {
            const nextRowData = [...payloadToSend.rowData];
            nextRowData[7] = normalizeUrgencyForSheet(nextRowData[7]);
            if (matchedLocalOrder?.state?.isDelivered !== undefined) {
              nextRowData[0] = Boolean(matchedLocalOrder.state.isDelivered);
            }
            payloadToSend = { ...payloadToSend, rowData: nextRowData };
          }
          let result = await postToGoogleScript(item.webhookUrl, payloadToSend);
          if (result?.status === 'success' && item.payload?.action === 'update_delivered' && result?.updated === false && item.payload?.oldOrderId) {
            result = await postToGoogleScript(item.webhookUrl, {
              ...item.payload,
              orderId: item.payload.oldOrderId,
              oldOrderId: item.payload.orderId,
            });
          }
          if (result?.status === 'success' && item.payload?.action === 'update_delivered' && result?.updated === false && matchedLocalOrder?.state?.customerName && matchedLocalOrder?.state?.customerDue) {
            const st = matchedLocalOrder.state;
            const parsedDue = getOrderDueTimestamp(matchedLocalOrder);
            const targetDate = parsedDue ? new Date(parsedDue) : new Date();
            const monthNamesEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
            const monthNamesMs = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
            const priceVal = Number(st.bayaran ?? st.harga ?? st.price ?? st.itemPrice ?? 0) || 0;
            const resolvedId = String(st.orderId || matchedLocalOrder.id || targetOrderId).trim();
            const fallbackRes = await postToGoogleScript(item.webhookUrl, {
              action: 'update_order',
              oldOrderId: item.payload.oldOrderId || resolvedId,
              spreadsheetId: item.payload.spreadsheetId || st.spreadsheetId,
              sheetName: `${monthNamesEn[targetDate.getMonth()]} ${targetDate.getFullYear()}`,
              sheetNameEn: `${monthNamesEn[targetDate.getMonth()]} ${targetDate.getFullYear()}`,
              sheetNameMs: `${monthNamesMs[targetDate.getMonth()]} ${targetDate.getFullYear()}`,
              rowData: [
                Boolean(item.payload.isDelivered),
                st.customerName || '',
                st.customerPhone || '',
                st.customerOrder || st.mainType || 'Resume',
                st.customerTemplate || st.template || '',
                st.customerBahasa || '',
                st.customerAddOn || '',
                normalizeUrgencyForSheet(st.customerJenis),
                st.customerDue || '',
                st.orderLink || st.googleSheetLink || '',
                resolvedId,
                priceVal > 0 ? String(priceVal) : '',
              ],
            });
            if (fallbackRes?.status === 'success') {
              result = { ...fallbackRes, updated: true };
            }
          }
          if (result?.status !== 'success') continue;
          if (item.payload?.action === 'update_delivered' && result?.updated === false) continue;

          const returnedId = String(result?.orderId || '').trim();
          if (targetOrderId && (item.payload?.action === 'update_order' || item.payload?.action === 'update_delivered')) {
            const nextCanonicalId = returnedId && !isTemporaryOrderId(returnedId) ? returnedId : '';
            const syncedAt = Date.now();
            setHistory(prev =>
              deduplicateHistoryList(
                prev.map(h => {
                  const hId = String(h.id || '').trim();
                  const hOrderId = String(h.state?.orderId || '').trim();
                  const hPrev = Array.isArray(h.state?.previousOrderIds) ? h.state.previousOrderIds : [];
                  if (hId === targetOrderId || hOrderId === targetOrderId || hPrev.includes(targetOrderId)) {
                    const finalId = nextCanonicalId || (!isTemporaryOrderId(hOrderId) ? hOrderId : hId);
                    const mergedPrev = Array.from(
                      new Set([...hPrev, hId, hOrderId, targetOrderId].map(v => String(v || '').trim()).filter(v => v && v !== finalId))
                    ).slice(-20);
                    return {
                      ...h,
                      id: finalId,
                      state: {
                        ...h.state,
                        orderId: finalId,
                        historyId: finalId,
                        ...(mergedPrev.length > 0 ? { previousOrderIds: mergedPrev } : {}),
                        syncStatus: 'synced' as const,
                        syncLastSuccess: syncedAt,
                        lastModifiedLocally: syncedAt,
                        syncFailCount: 0,
                      },
                    };
                  }
                  return h;
                })
              )
            );
          }

          const currentQueue = JSON.parse(localStorage.getItem('db_offline_sync_queue') || '[]');
          const remainingQueue = currentQueue.filter((queued: any) =>
            item.uid ? queued.uid !== item.uid : queued.id !== item.id
          );
          processedCount++;

          if (remainingQueue.length === 0) {
            localStorage.removeItem('db_offline_sync_queue');
          } else {
            localStorage.setItem('db_offline_sync_queue', JSON.stringify(remainingQueue));
          }
          updateQueueSize();
        } catch (e) {
          console.warn('Failed to sync offline item', e);
        }
      }
    } finally {
      syncQueueInFlightRef.current = false;
      setIsSyncing(false);
      updateQueueSize();
    }

    if (processedCount > 0) {
      const now = Date.now();
      setLastSyncTime(now);
      localStorage.setItem('db_last_sync_time', String(now));
    }
  };

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncOfflineQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'db_offline_sync_queue') {
        updateQueueSize();
      }
    };
    window.addEventListener('storage', handleStorageChange);

    // Initial check
    syncOfflineQueue();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [appLanguage]);

  const toggleTheme = () => setTheme(t => t === 'light' ? 'dark' : 'light');
  const toggleLanguage = () => setAppLanguage(l => l === 'ms' ? 'en' : 'ms');

  const saveOrderToHistory = (messages: string[]) => {
    let currentId = state.historyId;
    let currentTimestamp = state.timestamp;
    
    if (!currentId) {
      currentTimestamp = Date.now();
      currentId = currentTimestamp.toString();
    }
    
    const modifiedAt = Date.now();
    const finalState = {
      ...state,
      historyId: currentId,
      timestamp: currentTimestamp,
      lastModifiedLocally: modifiedAt,
    };
    
    const newItem: OrderHistoryItem = {
      id: currentId,
      timestamp: currentTimestamp!,
      state: { ...finalState, syncStatus: 'saved_locally', lastModifiedLocally: modifiedAt },
      messages: [...messages]
    };
    
    setHistory(prev => {
      const exists = prev.find(item => item.id === currentId);
      if (exists) {
        return deduplicateHistoryList(prev.map(item => item.id === currentId ? newItem : item));
      }
      return deduplicateHistoryList([newItem, ...prev]);
    });
    
    setState(finalState);
  };
  
  const updateOrderHistoryState = (updates: Partial<AppState>) => {
    setState(prev => {
      const previousHistoryId = prev.historyId;
      const finalState = { ...prev, ...updates, lastModifiedLocally: Date.now() };

      const targetId = finalState.historyId;
      if (targetId) {
        setHistory(hPrev => {
          const matchIndex = hPrev.findIndex(item => 
            item.id === targetId || 
            (previousHistoryId && item.id === previousHistoryId) ||
            (updates.orderId && item.state?.orderId === updates.orderId)
          );

          if (matchIndex !== -1) {
            const updatedHistory = [...hPrev];
            const existingItem = updatedHistory[matchIndex];
            const updatedItem: OrderHistoryItem = {
              ...existingItem,
              id: targetId,
              state: {
                ...existingItem.state,
                ...finalState,
                historyId: targetId
              }
            };
            updatedHistory[matchIndex] = updatedItem;
            return deduplicateHistoryList(updatedHistory);
          }

          const newItem: OrderHistoryItem = {
            id: targetId,
            timestamp: finalState.timestamp || Date.now(),
            state: finalState,
            messages: []
          };
          return deduplicateHistoryList([newItem, ...hPrev]);
        });
      }
      return finalState;
    });
  };

  const matchesTargetId = (item: OrderHistoryItem, targetId: string): boolean => {
    const t = String(targetId || '').trim();
    if (!t) return false;
    return (
      item.id === t ||
      item.state?.orderId === t ||
      item.state?.historyId === t ||
      (Array.isArray(item.state?.previousOrderIds) && item.state.previousOrderIds.includes(t))
    );
  };

  const updateSpecificHistoryItem = (id: string, updates: Partial<AppState>) => {
    const target = String(id || '').trim();
    if (!target) return;
    setHistory(prev => {
      const hasExact = prev.some(item => item.id === target);
      return prev.map(item => {
        const matched = hasExact ? item.id === target : matchesTargetId(item, target);
        if (matched) {
          const nextId =
            updates.orderId && !isTemporaryOrderId(updates.orderId)
              ? String(updates.orderId).trim()
              : item.id;
          const prevSet = new Set<string>(Array.isArray(item.state?.previousOrderIds) ? item.state.previousOrderIds : []);
          if (item.id && item.id !== nextId) prevSet.add(item.id);
          if (item.state?.orderId && item.state.orderId !== nextId) prevSet.add(item.state.orderId);
          const nextPrevIds = Array.from(prevSet).filter(Boolean).slice(-20);
          return {
            ...item,
            id: nextId,
            state: {
              ...item.state,
              ...updates,
              ...(nextId !== item.id ? { historyId: nextId } : {}),
              ...(nextPrevIds.length > 0 ? { previousOrderIds: nextPrevIds } : {}),
              lastModifiedLocally: Date.now()
            }
          };
        }
        return item;
      });
    });
  };

  const deleteOrderFromHistory = (id: string, extraBlacklistIds: string[] = []) => {
    const target = String(id || '').trim();
    const cleanedExtras = extraBlacklistIds.map(value => String(value || '').trim()).filter(Boolean);
    if (!target && cleanedExtras.length === 0) return;
    const itemToDelete = target
      ? (history.find(h => h.id === target) || history.find(h => matchesTargetId(h, target)))
      : undefined;
    const idsToBlacklist = [
      target,
      ...cleanedExtras,
      itemToDelete?.id,
      itemToDelete?.state?.orderId,
      itemToDelete?.state?.historyId,
      ...(itemToDelete?.state?.previousOrderIds || []),
    ].map(value => String(value || '').trim()).filter(Boolean);
    setDeletedOrderIds(prev => [...new Set([...prev, ...idsToBlacklist])].slice(-200));

    if (itemToDelete) {
      // Mark as deleted in state to persist the status
      setHistory(prev => prev.map(item => 
        (item.id === itemToDelete.id || matchesTargetId(item, target))
          ? { ...item, state: { ...item.state, isDeleted: true, lastModifiedLocally: Date.now() } } 
          : item
      ));
    }
  };

  const restoreOrderFromHistory = (id: string) => {
    const target = String(id || '').trim();
    const itemToRestore = history.find(h => h.id === target) || history.find(h => matchesTargetId(h, target));
    if (itemToRestore) {
      setDeletedOrderIds(prev => {
        const blacklisted = [
          itemToRestore.id,
          itemToRestore.state?.orderId,
          itemToRestore.state?.historyId,
          ...(Array.isArray(itemToRestore.state?.previousOrderIds) ? itemToRestore.state.previousOrderIds : []),
        ].map(v => String(v || '').trim()).filter(Boolean);
        return prev.filter(x => !blacklisted.includes(x));
      });

      setHistory(prev => prev.map(item => 
        (item.id === itemToRestore.id || matchesTargetId(item, target))
          ? { ...item, state: { ...item.state, isDeleted: false, syncStatus: 'failed', lastModifiedLocally: Date.now() } } 
          : item
      ));

      if (itemToRestore.state) {
        const {
          scriptUrl,
          spreadsheetId,
          orderId,
          customerName,
          customerPhone,
          customerOrder,
          customerTemplate,
          template,
          customerBahasa,
          customerAddOn,
          customerJenis,
          customerDue,
          googleSheetLink,
          orderLink,
          isDelivered
        } = itemToRestore.state;
        const effectiveOrderId = String(orderId || itemToRestore.id || '').trim();
        const oldOrderId = String(
          (itemToRestore.id !== effectiveOrderId ? itemToRestore.id : '') ||
          (Array.isArray(itemToRestore.state?.previousOrderIds) ? itemToRestore.state.previousOrderIds[0] : '') ||
          ''
        ).trim();

        if (scriptUrl && spreadsheetId && effectiveOrderId) {
          const priceVal = itemToRestore.state.bayaran || itemToRestore.state.harga || itemToRestore.state.price || itemToRestore.state.itemPrice || '';
          const orderRow = [
            isDelivered || false,
            customerName || '',
            customerPhone || '',
            customerOrder || '',
            customerTemplate || template || '',
            customerBahasa || '',
            customerAddOn || '',
            normalizeUrgencyForSheet(customerJenis),
            customerDue || '',
            orderLink || googleSheetLink || '',
            effectiveOrderId,
            priceVal ? String(priceVal) : ''
          ];
          addToOfflineQueue({
            action: 'update_order',
            spreadsheetId: spreadsheetId,
            orderId: effectiveOrderId,
            ...(oldOrderId ? { oldOrderId } : {}),
            rowData: orderRow
          }, scriptUrl, effectiveOrderId);
        }
      }
    }
  };

  const deleteLocalOrderFromHistory = (id: string) => {
    const isLocalOrder = (item: OrderHistoryItem) =>
      item.id === id && !item.state?.isDeleted && item.state?.syncStatus === 'saved_locally';
    const item = historyRef.current.find(isLocalOrder);
    if (!item) return 'changed';
    if (hasPendingSyncForOrder(getPendingOfflineQueueOrderIds(), item)) return 'pending';

    // Do not create a trash marker: reconciliation can turn those into Sheet deletions.
    setHistory(prev => prev.filter(item => !isLocalOrder(item)));
    return 'removed';
  };

  const permanentlyDeleteOrderFromHistory = (id: string) => {
    const target = String(id || '').trim();
    setHistory(prev => {
      const hasExact = prev.some(item => item.id === target);
      return prev.filter(item => !(hasExact ? item.id === target : matchesTargetId(item, target)));
    });
  };

  const saveAsDraft = () => {
    // If this is a real order (not starting with 'draft_' or already present in history), do not save it as a draft
    if (state.historyId && (!state.historyId.startsWith('draft_') || history.some(item => item.id === state.historyId))) {
      return;
    }

    const draftId = state.historyId || `draft_${Date.now()}`;
    const timestamp = state.timestamp || Date.now();
    
    const draftItem: OrderHistoryItem = {
      id: draftId,
      timestamp,
      state: { ...state, historyId: draftId, timestamp },
      messages: []
    };
    
    setDrafts(prev => {
      const exists = prev.find(d => d.id === draftId);
      if (exists) {
        return prev.map(d => d.id === draftId ? draftItem : d);
      }
      return [draftItem, ...prev];
    });
    
    setState(prev => ({ ...prev, historyId: draftId, timestamp }));
  };

  const deleteDraft = (id: string) => {
    setDrafts(prev => prev.filter(d => d.id !== id));
  };

  const loadDraft = (item: OrderHistoryItem) => {
    const s = (item.state || {}) as any;
    setState({
      ...INITIAL_STATE,
      ...s,
      customerName: String(s.customerName || s.name || INITIAL_STATE.customerName || ''),
      customerPhone: String(s.customerPhone || s.phone || INITIAL_STATE.customerPhone || ''),
      addons: Array.isArray(s.addons) ? s.addons : INITIAL_STATE.addons,
      clLangs: Array.isArray(s.clLangs) ? s.clLangs : INITIAL_STATE.clLangs,
      resumeLangs: Array.isArray(s.resumeLangs) ? s.resumeLangs : INITIAL_STATE.resumeLangs,
      timestamp: item.timestamp,
      historyId: item.id,
      isEditMode: Boolean(s.isEditMode || isEditOrderValue(s.customerOrder) || isEditOrderValue(s.mainType))
    });
    // Go to the appropriate form view based on state
    if (s.mainType === 'Resume' || s.mainType === 'Edit Resume' || s.mainType === 'Curriculum Vitae') {
      setViewStack(['home', 'resume-type', 'resume-form-fields', 'customer-info']);
    } else {
      setViewStack(['home', 'general-form', 'customer-info']);
    }
  };


  const clearHistory = () => {
    setHistory([]);
    localStorage.removeItem('orderHistory');
  };

  const loadOrder = (item: OrderHistoryItem) => {
    // If it's a remote item not in history, add it to history now so it's persisted locally
    setHistory(prev => {
      const exists = prev.some(
        h =>
          h.id === item.id ||
          (h.state?.orderId && h.state.orderId === item.id) ||
          (Array.isArray(h.state?.previousOrderIds) && h.state.previousOrderIds.includes(item.id))
      );
      if (exists) return prev;
      return [item, ...prev];
    });

    const s = (item.state || {}) as any;
    setState({
      ...INITIAL_STATE,
      ...s,
      customerName: String(s.customerName || s.name || INITIAL_STATE.customerName || ''),
      customerPhone: String(s.customerPhone || s.phone || INITIAL_STATE.customerPhone || ''),
      addons: Array.isArray(s.addons) ? s.addons : INITIAL_STATE.addons,
      clLangs: Array.isArray(s.clLangs) ? s.clLangs : INITIAL_STATE.clLangs,
      resumeLangs: Array.isArray(s.resumeLangs) ? s.resumeLangs : INITIAL_STATE.resumeLangs,
      timestamp: item.timestamp,
      historyId: item.id,
      isEditMode: Boolean(s.isEditMode || isEditOrderValue(s.customerOrder) || isEditOrderValue(s.mainType))
    });
    setViewStack(['home', 'history', 'customer-info']);
  };

  const startNewOrder = (view: ViewType, updates: Partial<AppState>) => {
    try {
      localStorage.removeItem('customer_form_progress');
    } catch (e) {
      // ignore
    }
    setState(prev => ({
      ...INITIAL_STATE,
      language: prev.language,
      spreadsheetId: prev.spreadsheetId || INITIAL_STATE.spreadsheetId,
      dashboardFilterMonth: prev.dashboardFilterMonth || INITIAL_STATE.dashboardFilterMonth,
      dashboardFilterYear: prev.dashboardFilterYear || INITIAL_STATE.dashboardFilterYear,
      historyId: '',
      timestamp: Date.now(),
      ...updates,
    }));
    setViewStack(['home', view]);
  };

  const pushView = (view: ViewType, updates?: Partial<AppState>) => {
    if (view === 'history') {
      setHistoryDeliveryFilter('pending');
      setHistoryPendingTimeFilter('today');
    }
    if (updates) {
      setState(prev => ({ ...prev, ...updates }));
    }
    setViewStack(prev => [...prev, view]);
  };

  const changeTab = (tab: ViewType) => {
    if (tab === 'history') {
      setHistoryDeliveryFilter('pending');
      setHistoryPendingTimeFilter('today');
    }
    if (tab === 'home') {
      setViewStack(['home']);
    } else {
      setViewStack(['home', tab]);
    }
  };

  const popView = () => {
    setViewStack(prev => {
      if (prev.length <= 1) return prev;
      return prev.slice(0, -1);
    });
  };

  const goHome = () => {
    reset();
  };

  const resetOrderForm = () => {
    try {
      localStorage.removeItem('customer_form_progress');
    } catch (e) {
      // ignore
    }
    setState(prev => ({
      ...INITIAL_STATE,
      language: prev.language,
      spreadsheetId: prev.spreadsheetId || INITIAL_STATE.spreadsheetId,
      dashboardFilterMonth: prev.dashboardFilterMonth || INITIAL_STATE.dashboardFilterMonth,
      dashboardFilterYear: prev.dashboardFilterYear || INITIAL_STATE.dashboardFilterYear,
      historyId: '',
      timestamp: Date.now(),
    }));
  };

  const reset = () => {
    setState(INITIAL_STATE);
    setViewStack(['home']);
    setGeneratedMessages([]);
    localStorage.removeItem('appState');
    localStorage.removeItem('viewStack');
    localStorage.removeItem('generatedMessages');
    localStorage.removeItem('customer_form_progress');
  };

  // Background synchronization utility checking for new order updates every 5 minutes when active
  useBackgroundSync(setHistory, deletedOrderIds);

  return (
    <AppContext.Provider value={{ state, setState, viewStack, notificationOrder, openNotificationOrder, clearNotificationOrder, pushView, changeTab, startNewOrder, popView, goHome, reset, resetOrderForm, generatedMessages, setGeneratedMessages, history, setHistory, saveOrderToHistory, updateOrderHistoryState, updateSpecificHistoryItem, deleteOrderFromHistory, deleteLocalOrderFromHistory, restoreOrderFromHistory, permanentlyDeleteOrderFromHistory, clearHistory, loadOrder, drafts, saveAsDraft, deleteDraft, loadDraft, theme, toggleTheme, appLanguage, toggleLanguage, isOnline, isSyncing, queueSize, lastSyncTime, syncOfflineQueue, addToOfflineQueue, deletedOrderIds, historyDeliveryFilter, setHistoryDeliveryFilter, historyPendingTimeFilter, setHistoryPendingTimeFilter, remoteReminders, recentSyncedAlerts, incomingAlertToast, dismissIncomingAlertToast, syncedDevicesCount, syncedDevices, sharedReadNotificationIds, isSyncingNotifications, lastNotificationSyncAt, markNotificationsRead, syncAllDevicesNotifications }}>
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useAppContext must be used within an AppProvider');
  }
  return context;
}
