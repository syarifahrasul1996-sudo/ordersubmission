import { hasResumeBudgetMarker, RESUME_BUDGET_LABEL, resumeTier } from '../utils/resumePricing';
import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { AppState, INITIAL_STATE } from '../types';
import { cn } from '../cn';
import { Clock, Trash2, Calendar, AlertCircle, RefreshCcw, Save, Bell, Check, Search, Database, Phone, Settings, ChevronDown, ChevronUp, Link, X, ArrowRight, Zap, Code, ExternalLink } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { formatPhoneUniversal, getWhatsAppLink, preserveContactUsername, parsePhoneAndUsername, parseDateStringToTimestamp, normalizeNameStr, normalizePhoneDigits, parseMainType, getOrderDisplayLabel, isEditOrderValue, deduplicateHistoryList, reconcileOrdersByUniqueId, extractPendapatanValue, smartFetchGoogleScript, isTemporaryOrderId, normalizeUrgencyForSheet, getPendingOfflineQueueOrderIds, hasPendingSyncForOrder, dedupeSyncedSheetOrders } from '../utils';
import { getOrderDueTimestamp, isActivePendingOrder } from '../utils/orderWindow';
import { getPhoneSearchDigits, matchesPhoneSearch } from '../utils/phoneSearch';
import {
  getAnnualSheets,
  mergeMissingDefaultYears,
  getGlobalScriptUrl,
  setGlobalScriptUrl as persistGlobalScriptUrl,
  getScriptSecret,
  setScriptSecret as persistScriptSecret,
  isValidAppsScriptUrl,
  postToGoogleScript,
  deleteSavedOrderFromCloud,
  extractSpreadsheetId as extractSheetIdUtil,
  getSpreadsheetUrl,
  DEFAULT_SCRIPT_URL,
  syncSheetConfigsToServer,
  fetchSheetConfigsFromServer,
  mergeRemoteSheetConfigs,
} from '../utils/cloudConfig';
import {
  getCurrentFirebaseUser,
  signInWithFirebaseGoogle,
  subscribeToFirebaseAuth,
} from '../firebaseClient';
import { safeSetLocalStorage, safeSetLocalStorageJSON } from '../utils/storage';
import { SetupHelper } from '../components/SetupHelper';


const orderCardAccents = { super: 'bg-super', urgent: 'bg-urgent', semi: 'bg-semi', noturgent: 'bg-noturgent', bajet: 'bg-violet-700' } as const;

function getOrderCardAccent(jenis?: string | null, addOn?: string | null, urgency?: string | null) {
  const tier = hasResumeBudgetMarker(addOn) ? 'bajet' : resumeTier(jenis) || resumeTier(urgency);
  return tier ? orderCardAccents[tier] : 'bg-gray-300';
}

function OrderCardDocuments({ value }: { value: string }) {
  const links = new Map<string, string>();
  const unlinked: string[] = [];
  let pending = '';
  const add = (href: string, name: string) => {
    try {
      const url = new URL(href);
      if (url.protocol !== 'https:' && url.protocol !== 'http:' || links.has(url.href)) return;
      const label = name.trim().replace(/[:| -]+$/, '');
      const short = /\breference\b/i.test(label) ? 'Reference'
        : /\bATS\b/i.test(label) ? 'ATS Resume'
        : /\bcover letter\b/i.test(label) ? 'Cover Letter'
        : /\bguidelines?\b/i.test(label) ? 'Guidelines'
        : label || (/(^|\.)canva\.com$|^canva\.link$/.test(url.hostname) ? 'Canva'
        : /\.pdf$/i.test(url.pathname) ? 'PDF'
        : /\.docx?$/i.test(url.pathname) ? 'Word' : 'Dokumen ' + (links.size + 1));
      links.set(url.href, short);
    } catch { /* non-URL text is not a link */ }
  };

  for (const row of value.split(/\r?\n/)) {
    const line = row.trim();
    if (!line) continue;
    const markdown = [...line.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi)];
    if (markdown.length) {
      for (const match of markdown) add(match[2], match[1]);
      pending = '';
      continue;
    }
    const urls = [...line.matchAll(/https?:\/\/[^\s<>|]+/gi)];
    if (!urls.length) {
      if (pending) unlinked.push(pending);
      pending = line;
      continue;
    }
    urls.forEach((match, i) => add(match[0].replace(/[),;]+$/, ''), i === 0 ? (line.slice(0, match.index).trim() || pending) : ''));
    pending = '';
  }
  if (pending) unlinked.push(pending);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" onClick={e => e.stopPropagation()}>
      {[...links].map(([href, label]) => (
        <a key={href} href={href} target="_blank" rel="noopener noreferrer" title={label}
          className="inline-flex min-h-9 max-w-full items-center rounded-md text-[11px] font-semibold text-blue-700 dark:text-blue-300">
          <span className="inline-flex h-7 min-w-0 items-center gap-1 rounded-md border border-blue-200/70 bg-blue-50/50 px-2 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/30">
            <span className="truncate">{label}</span><ExternalLink className="h-2.5 w-2.5 shrink-0" />
          </span>
        </a>
      ))}
      {unlinked.length > 0 && <span className="break-words text-xs text-subtext">{unlinked.join(' · ')}</span>}
    </div>
  );
}

const formatCustomerName = (name?: any) => {
  const str = String(name || '').trim();
  if (!str) return '';
  const words = str.split(/\s+/).slice(0, 2);
  return words
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
};

const formatDisplayPhone = (phone?: string) => {
  return formatPhoneUniversal(phone);
};

const getRelativeDayDetails = (orderTime: number, appLanguage: string) => {
  if (!orderTime || orderTime <= 0) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  
  const orderDate = new Date(orderTime);
  orderDate.setHours(0, 0, 0, 0);
  
  const diffTime = orderDate.getTime() - now.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
  
  if (diffDays === 0) {
    return {
      text: appLanguage === 'ms' ? 'HARI INI' : 'TODAY',
      className: 'bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50'
    };
  } else if (diffDays === 1) {
    return {
      text: appLanguage === 'ms' ? 'ESOK' : 'TOMORROW',
      className: 'bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border border-amber-200 dark:border-amber-900/50'
    };
  } else if (diffDays === 2) {
    return {
      text: appLanguage === 'ms' ? '2 HARI LAGI' : 'IN 2 DAYS',
      className: 'bg-indigo-500/10 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-900/50'
    };
  } else if (diffDays === 3) {
    return {
      text: appLanguage === 'ms' ? '3 HARI LAGI' : 'IN 3 DAYS',
      className: 'bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400 border border-blue-200 dark:border-blue-900/50'
    };
  } else if (diffDays > 3) {
    return {
      text: appLanguage === 'ms' ? `${diffDays} HARI LAGI` : `IN ${diffDays} DAYS`,
      className: 'bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400 border border-blue-200 dark:border-blue-900/50'
    };
  } else if (diffDays === -1) {
    return {
      text: appLanguage === 'ms' ? 'SEMALAM' : 'YESTERDAY',
      className: 'bg-gray-500/10 text-gray-600 dark:bg-gray-500/20 dark:text-gray-400 border border-gray-200 dark:border-gray-800'
    };
  } else if (diffDays === -2) {
    return {
      text: appLanguage === 'ms' ? '2 HARI LEPAS' : '2 DAYS AGO',
      className: 'bg-slate-500/10 text-slate-600 dark:bg-slate-500/20 dark:text-slate-400 border border-slate-200 dark:border-slate-800'
    };
  } else if (diffDays < -2) {
    return {
      text: appLanguage === 'ms' ? `${Math.abs(diffDays)} HARI LEPAS` : `${Math.abs(diffDays)} DAYS AGO`,
      className: 'bg-slate-500/10 text-slate-600 dark:bg-slate-500/20 dark:text-slate-400 border border-slate-200 dark:border-slate-800'
    };
  }
  return null;
};

const parseDueTimestamp = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value !== 'string' || !value.trim()) {
    return 0;
  }

  return parseDateStringToTimestamp(value, 0).timestamp;
};

export function HistoryView() {
  const {
    state,
    history,
    setHistory,
    clearHistory,
    deleteOrderFromHistory,
    deleteLocalOrderFromHistory,
    restoreOrderFromHistory,
    permanentlyDeleteOrderFromHistory,
    loadOrder,
    notificationOrder,
    clearNotificationOrder,
    drafts,
    deleteDraft,
    loadDraft,
    pushView,
    appLanguage,
    updateSpecificHistoryItem,
    updateOrderHistoryState,
    addToOfflineQueue,
    syncOfflineQueue,
    deletedOrderIds,
    viewStack,
    isOnline,
    historyDeliveryFilter,
    setHistoryDeliveryFilter,
    historyPendingTimeFilter,
    setHistoryPendingTimeFilter
  } = useAppContext();
  const historyRef = useRef(history);
  const deletedOrderIdsRef = useRef(deletedOrderIds);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    deletedOrderIdsRef.current = deletedOrderIds;
  }, [deletedOrderIds]);

  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [confirmAction, setConfirmAction] = useState<{ 
    title?: string; 
    message: string; 
    onConfirm: () => void | Promise<void>; 
    isDestructive?: boolean;
    confirmText?: string;
    cancelText?: string;
  } | null>(null);
  const [isConfirmLoading, setIsConfirmLoading] = useState(false);
  const [alertMsg, setAlertMsg] = useState<{ title?: string; message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [syncErrorToast, setSyncErrorToast] = useState<{ message: string; visible: boolean } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pullProgress, setPullProgress] = useState(0);
  const [startY, setStartY] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const deliveryFilter = historyDeliveryFilter;
  const setDeliveryFilter = setHistoryDeliveryFilter;
  const pendingTimeFilter = historyPendingTimeFilter;
  const setPendingTimeFilter = setHistoryPendingTimeFilter;

  const [activeTab, setActiveTab] = useState<'local' | 'drafts' | 'trash'>('local');
  const [searchQuery, setSearchQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<any[]>([]);
  const [remoteResultQuery, setRemoteResultQuery] = useState('');
  const [searchRetry, setSearchRetry] = useState(0);
  const searchRequest = useRef(0);
  const normalizedQuery = searchQuery.trim();
  const isOrderSearch = activeTab === 'local' && Boolean(normalizedQuery);
  const matchingCloudOrders = remoteResultQuery === normalizedQuery ? remoteResults : [];
  const historyVisible = viewStack[viewStack.length - 1] === 'history';
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [showDbSettings, setShowDbSettings] = useState(false);
  const [showSetupHelper, setShowSetupHelper] = useState(false);
  const [globalScriptUrl, setGlobalScriptUrl] = useState<string>(() => getGlobalScriptUrl());
  const [scriptSecret, setScriptSecret] = useState<string>(() => getScriptSecret());
  const [showSecretValue, setShowSecretValue] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState(() => getCurrentFirebaseUser());
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);

  useEffect(() => {
    return subscribeToFirebaseAuth((u) => setFirebaseUser(u));
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!firebaseUser) return () => { cancelled = true; };

    fetchSheetConfigsFromServer().then((remote) => {
      if (!cancelled && remote) mergeRemoteSheetConfigs(remote);
    });
    return () => { cancelled = true; };
  }, [firebaseUser]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCurrentTime(Date.now());
    }, 60 * 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const [annualSheets, setAnnualSheets] = useState<{ year: string; spreadsheetId: string; scriptUrl: string }[]>(() =>
    getAnnualSheets()
  );

  useEffect(() => {
    const handleSheetConfigRefresh = () => {
      setAnnualSheets(getAnnualSheets());
      setGlobalScriptUrl(getGlobalScriptUrl());
    };
    window.addEventListener('sheet-configs-updated', handleSheetConfigRefresh);
    return () => window.removeEventListener('sheet-configs-updated', handleSheetConfigRefresh);
  }, []);

  const localizedHistoryItems = useMemo(() => {
    const deliveredSince = new Date(currentTime);
    deliveredSince.setHours(0, 0, 0, 0);
    deliveredSince.setDate(deliveredSince.getDate() - 7);

    const deliveredUntil = new Date(currentTime);
    deliveredUntil.setHours(24, 0, 0, 0);

    const reconciled = reconcileOrdersByUniqueId(history);
    return reconciled.filter(Boolean).filter((item) => {
      if (item.state?.isDeleted) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return String(item.state?.customerName || item.state?.name || '').toLowerCase().includes(q) ||
          [item.id, item.state?.orderId, ...(item.state?.previousOrderIds || [])].some(id => String(id || '').toLowerCase().includes(q)) ||
          matchesPhoneSearch(item.state?.customerPhone || item.state?.phone, q);
      }
      if (deliveryFilter === 'delivered') {
        const due = getOrderDueTimestamp(item);
        if (!item.state?.isDelivered || due === null ||
            due < deliveredSince.getTime() || due >= deliveredUntil.getTime()) return false;
      }
      if (deliveryFilter === 'pending' && !isActivePendingOrder(item, new Date(currentTime))) return false;
      
      // If pending filter is active, apply sub-time filters
      if (deliveryFilter === 'pending' && pendingTimeFilter !== 'all') {
        const orderTime = getOrderDueTimestamp(item);
        if (!orderTime) return false;

        const d = new Date(orderTime);
        d.setHours(0, 0, 0, 0);
        const orderDateTs = d.getTime();

        const n = new Date(currentTime);
        n.setHours(0, 0, 0, 0);
        const todayTs = n.getTime();

        const t = new Date(n);
        t.setDate(n.getDate() + 1);
        const tomorrowTs = t.getTime();

        const d2 = new Date(n);
        d2.setDate(n.getDate() + 2);
        const day2Ts = d2.getTime();

        const d3 = new Date(n);
        d3.setDate(n.getDate() + 3);
        const day3Ts = d3.getTime();

        if (pendingTimeFilter === 'today' && orderDateTs > todayTs) return false;
        if (pendingTimeFilter === 'tomorrow' && orderDateTs !== tomorrowTs) return false;
        if (pendingTimeFilter === '2days' && orderDateTs !== day2Ts) return false;
        if (pendingTimeFilter === '3days' && orderDateTs !== day3Ts) return false;
      }
      
      return true;
    }).sort((a, b) => {
      const aDelivered = !!a.state?.isDelivered;
      const bDelivered = !!b.state?.isDelivered;

      // 1. Pending orders appear above delivered orders
      if (!aDelivered && bDelivered) return -1;
      if (aDelivered && !bDelivered) return 1;

      const aDue = getOrderDueTimestamp(a);
      const bDue = getOrderDueTimestamp(b);

      if (!aDelivered) {
        // Pending orders:
        // Both have due dates -> sort chronologically ascending by due date (earliest deadline / overdue first)
        if (aDue !== null && bDue !== null) {
          if (aDue !== bDue) {
            return aDue - bDue;
          }
          // Same deadline -> latest modified/created first
          return (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0);
        }

        // Only one has a due date -> order with due date comes first
        if (aDue !== null && bDue === null) return -1;
        if (aDue === null && bDue !== null) return 1;

        // Neither has a due date -> latest created/edited first
        return (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0);
      }

      // Delivered orders: latest due date or completion timestamp first (descending)
      if (aDue !== null && bDue !== null) {
        if (aDue !== bDue) {
          return bDue - aDue;
        }
        return (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0);
      }

      if (aDue !== null && bDue === null) return -1;
      if (aDue === null && bDue !== null) return 1;

      return (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0);
    });
  }, [history, deliveryFilter, pendingTimeFilter, searchQuery, currentTime]);

  const filteredDrafts = useMemo(() => {
    if (!searchQuery.trim()) return drafts;
    const query = searchQuery.toLowerCase().trim();
    return drafts.filter(draft => {
      const nameMatch = String(draft.data?.customerName || draft.data?.name || '').toLowerCase().includes(query);
      const phoneMatch = matchesPhoneSearch(draft.data?.customerPhone || draft.data?.phone, query);
      const typeMatch = String(draft.type || '').toLowerCase().includes(query);
      const orderMatch = String(draft.data?.mainType || '').toLowerCase().includes(query);
      return nameMatch || phoneMatch || typeMatch || orderMatch;
    });
  }, [drafts, searchQuery]);

  const filteredTrash = useMemo(() => {
    const deletedItems = reconcileOrdersByUniqueId(history).filter(item => item?.state?.isDeleted);
    if (!searchQuery.trim()) return deletedItems;
    const query = searchQuery.toLowerCase().trim();
    return deletedItems.filter(item => {
      const nameMatch = String(item.state?.customerName || item.state?.name || '').toLowerCase().includes(query);
      const idMatch = String(item.state?.orderId || '').toLowerCase().includes(query);
      const phoneMatch = matchesPhoneSearch(item.state?.customerPhone || item.state?.phone, query);
      return nameMatch || idMatch || phoneMatch;
    });
  }, [history, searchQuery]);

  const pendingStats = useMemo(() => {
    const now = new Date(currentTime);
    now.setHours(0, 0, 0, 0);
    const todayTs = now.getTime();
    
    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    const tomorrowTs = tomorrow.getTime();

    const day2 = new Date(now);
    day2.setDate(now.getDate() + 2);
    const day2Ts = day2.getTime();

    const day3 = new Date(now);
    day3.setDate(now.getDate() + 3);
    const day3Ts = day3.getTime();

    let todayCount = 0;
    let tomorrowCount = 0;
    let day2Count = 0;
    let day3Count = 0;

    // Use reconciled history for stats to prevent duplicate counting
    const reconciled = reconcileOrdersByUniqueId(history);
    reconciled.forEach(item => {
      if (!isActivePendingOrder(item, new Date(currentTime))) return;
      
      const due = getOrderDueTimestamp(item);
      if (!due) return;
      
      const dueDate = new Date(due);
      dueDate.setHours(0, 0, 0, 0);
      const dueDateTs = dueDate.getTime();
      
      if (dueDateTs <= todayTs) todayCount++;
      else if (dueDateTs === tomorrowTs) tomorrowCount++;
      else if (dueDateTs === day2Ts) day2Count++;
      else if (dueDateTs === day3Ts) day3Count++;
    });

    return { today: todayCount, tomorrow: tomorrowCount, day2: day2Count, day3: day3Count };
  }, [history, currentTime]);

  const extractId = extractSheetIdUtil;

  const getActiveScriptUrl = (sId?: string) => {
    if (globalScriptUrl && globalScriptUrl.trim() !== '') {
      return globalScriptUrl.trim();
    }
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
    return '';
  };

  const handleSyncLink = async (e: React.MouseEvent, item: any) => {
    e.preventDefault();
    e.stopPropagation();

    const spreadsheetId = item.state?.spreadsheetId || state.spreadsheetId;
    const activeUrl = getActiveScriptUrl(spreadsheetId);
    const primaryOrderId = String(item.state?.orderId || item.id || '').trim();
    const alternateId = String(
      (item.id && item.id !== primaryOrderId ? item.id : '') ||
      (Array.isArray(item.state?.previousOrderIds) ? item.state.previousOrderIds[0] : '') ||
      ''
    ).trim();

    if (!primaryOrderId || !spreadsheetId || !isValidAppsScriptUrl(activeUrl)) {
      setAlertMsg({
        type: 'error',
        message:
          appLanguage === 'ms'
            ? 'Kekurangan Order ID, Spreadsheet ID, atau URL Apps Script.'
            : 'Missing Order ID, Spreadsheet ID, or Apps Script URL.',
      });
      return;
    }

    setSyncingId(item.id);

    try {
      const url = new URL(activeUrl);

      url.searchParams.append('action', 'get_link');
      url.searchParams.append('orderId', primaryOrderId);
      if (alternateId) url.searchParams.append('oldOrderId', alternateId);
      if (item.state?.customerName) url.searchParams.append('name', String(item.state.customerName));
      if (item.state?.customerPhone) url.searchParams.append('phone', String(item.state.customerPhone));
      if (item.state?.customerDue) url.searchParams.append('due', String(item.state.customerDue));
      url.searchParams.append('spreadsheetId', spreadsheetId);

      const data = await smartFetchGoogleScript(url);
      const returnedId = String(data?.orderId || '').trim();
      const idUpgrade =
        returnedId && !isTemporaryOrderId(returnedId) && returnedId !== primaryOrderId
          ? { orderId: returnedId, historyId: returnedId }
          : {};

      if (data.status === 'success' && data.link) {
        updateSpecificHistoryItem(item.id, {
          googleSheetLink: data.link,
          orderLink: data.link,
          spreadsheetId,
          ...idUpgrade,
        });
        setAlertMsg({ type: 'success', message: appLanguage === 'ms' ? 'Pautan berjaya dikemaskini!' : 'Link successfully updated!' });
      } else if (data.status === 'success') {
        if (Object.keys(idUpgrade).length > 0) {
          updateSpecificHistoryItem(item.id, idUpgrade);
        }
        setAlertMsg({ type: 'info', message: appLanguage === 'ms' ? 'Tiada pautan dijumpai dalam rekod Google Sheet.' : 'No link found in the Google Sheet record.' });
      } else {
        setAlertMsg({ type: 'error', message: 'Error: ' + (data.message || 'Unknown error') });
      }
    } catch (err) {
      setAlertMsg({ type: 'error', message: 'Failed to sync link: ' + String(err) });
    } finally {
      setSyncingId(null);
    }
  };

  const performDeliveredToggle = async (
    item: any,
    currentStatus: boolean,
    isRetry = false
  ) => {
    const spreadsheetId = item.state?.spreadsheetId || state.spreadsheetId;
    const orderId = String(
      item.state?.orderId || (!isTemporaryOrderId(item.id) ? item.id : '') || ''
    ).trim();
    const alternateIds = Array.from(
      new Set(
        [
          item.id,
          ...(Array.isArray(item.state?.previousOrderIds) ? item.state.previousOrderIds : []),
        ]
          .map(v => String(v || '').trim())
          .filter(v => v && v !== orderId)
      )
    );
    const newStatus = isRetry ? currentStatus : !currentStatus;
    const now = Date.now();

    // 1. Instantly update local state for perfect responsiveness and offline action
    updateSpecificHistoryItem(item.id, {
      isDelivered: newStatus,
      hasNotified: false,
      ...(spreadsheetId ? { spreadsheetId } : {}),
      ...(spreadsheetId && orderId ? {
        syncStatus: 'syncing',
        syncLastAttempt: now,
      } : {
        syncStatus: 'saved_locally'
      }),
    });

    // 2. If spreadsheetId, orderId, and script URL are configured, sync POST-only update with Google Sheets
    const activeUrl = getActiveScriptUrl(spreadsheetId);
    if (spreadsheetId && orderId && isValidAppsScriptUrl(activeUrl)) {
      const payload: Record<string, any> = {
        action: 'update_delivered',
        spreadsheetId,
        orderId,
        ...(alternateIds[0] ? { oldOrderId: alternateIds[0] } : {}),
        ...(item.state?.customerName ? { customerName: item.state.customerName } : {}),
        ...(item.state?.customerPhone ? { customerPhone: item.state.customerPhone } : {}),
        ...(item.state?.customerDue ? { customerDue: item.state.customerDue } : {}),
        ...(item.state?.customerOrder ? { customerOrder: item.state.customerOrder } : {}),
        isDelivered: newStatus,
      };

      try {
        let result = await postToGoogleScript(activeUrl, payload);

        // If the deployed Apps Script returned updated: false, retry any known alternate IDs
        if (result?.status === 'success' && result?.updated === false && alternateIds.length > 0) {
          for (const altId of alternateIds) {
            const altRes = await postToGoogleScript(activeUrl, { ...payload, orderId: altId, oldOrderId: orderId });
            if (altRes?.status === 'success' && altRes?.updated !== false) {
              result = altRes;
              break;
            }
          }
        }

        // If update_delivered still didn't find the row, try full update_order fallback (which uses fallback name+phone+due+order matching)
        if (result?.status === 'success' && result?.updated === false && item.state?.customerName && item.state?.customerDue) {
          const parsedDue = parseDueTimestamp(item.state.customerDue);
          const targetDate = parsedDue ? new Date(parsedDue) : new Date();
          const monthNamesEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
          const monthNamesMs = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
          const priceVal = extractPendapatanValue(item);
          const fallbackPayload = {
            action: 'update_order',
            oldOrderId: alternateIds[0] || orderId,
            spreadsheetId,
            sheetName: `${monthNamesEn[targetDate.getMonth()]} ${targetDate.getFullYear()}`,
            sheetNameEn: `${monthNamesEn[targetDate.getMonth()]} ${targetDate.getFullYear()}`,
            sheetNameMs: `${monthNamesMs[targetDate.getMonth()]} ${targetDate.getFullYear()}`,
            rowData: [
              newStatus,
              item.state.customerName || '',
              item.state.customerPhone || '',
              item.state.customerOrder || item.state.mainType || 'Resume',
              item.state.customerTemplate || item.state.template || '',
              item.state.customerBahasa || '',
              item.state.customerAddOn || '',
              normalizeUrgencyForSheet(item.state.customerJenis),
              item.state.customerDue || '',
              item.state.orderLink || item.state.googleSheetLink || '',
              orderId,
              priceVal > 0 ? String(priceVal) : '',
            ],
          };
          const fallbackRes = await postToGoogleScript(activeUrl, fallbackPayload);
          if (fallbackRes?.status === 'success') {
            result = { ...fallbackRes, updated: true };
          }
        }

        if (result?.status === 'success' && result?.updated !== false) {
          const returnedOrderId = String(result?.orderId || '').trim();
          updateSpecificHistoryItem(item.id, {
            ...(returnedOrderId && !isTemporaryOrderId(returnedOrderId) && returnedOrderId !== orderId
              ? { orderId: returnedOrderId, historyId: returnedOrderId }
              : {}),
            syncStatus: 'synced',
            syncLastSuccess: Date.now(),
            syncFailCount: 0,
          });
        } else if (result?.status === 'sent_unverified') {
          updateSpecificHistoryItem(item.id, {
            syncStatus: 'sent_unverified',
            syncLastAttempt: Date.now(),
          });
        } else {
          console.warn('POST update_delivered could not match row in Sheet:', result);
          addToOfflineQueue(payload, activeUrl, item.id);
          updateSpecificHistoryItem(item.id, {
            syncStatus: 'failed',
            syncFailCount: (item.state?.syncFailCount || 0) + 1,
            syncLastAttempt: Date.now(),
          });
        }
      } catch (postErr) {
        console.warn('POST update_delivered failed, queuing for offline:', postErr);
        addToOfflineQueue(payload, activeUrl, item.id);
        updateSpecificHistoryItem(item.id, {
          syncStatus: 'failed',
          syncFailCount: (item.state?.syncFailCount || 0) + 1,
          syncLastAttempt: Date.now(),
        });
      }
    }
  };

  const handleDeliveredToggle = async (
    e: React.MouseEvent | undefined,
    item: any,
    currentStatus: boolean,
    isRetry = false
  ) => {
    e?.preventDefault();
    e?.stopPropagation();

    // If marking as delivered (pending -> delivered) and not a retry, ask confirmation first
    if (!currentStatus && !isRetry) {
      const custName = item.state?.customerName ? ` (${item.state.customerName})` : '';
      setConfirmAction({
        title: appLanguage === 'ms' ? 'Dah siap hantar ke?' : 'Order delivered already?',
        message: appLanguage === 'ms'
          ? `Order${custName} dah selamat sampai kat customer? Nak mark sebagai dah settle?`
          : `Did order${custName} safely reach the customer? Mark as all done?`,
        confirmText: appLanguage === 'ms' ? 'Dah Hantar' : 'Mark as Sent',
        cancelText: appLanguage === 'ms' ? 'Belum Lagi' : 'Not Yet',
        isDestructive: false,
        onConfirm: async () => {
          setConfirmAction(null);
          const itemOrderId = String(item.state?.orderId || '').trim();
          const latest = historyRef.current.find(order =>
            order.id === item.id ||
            (itemOrderId && (order.id === itemOrderId || order.state?.orderId === itemOrderId)) ||
            (Array.isArray(order.state?.previousOrderIds) && order.state.previousOrderIds.includes(item.id))
          );
          if (latest && !latest.state?.isDeleted && !latest.state?.isDelivered) {
            await performDeliveredToggle(latest, false);
          }
        }
      });
      return;
    }

    await performDeliveredToggle(item, currentStatus, isRetry);
  };

  useEffect(() => {
    if (!notificationOrder) return;
    const { id, missingLink } = notificationOrder;
    const item = history.find(order =>
      order.id === id || order.state?.orderId === id || order.state?.previousOrderIds?.includes(id)
    );
    if (!item) {
      const timeout = window.setTimeout(() => {
        clearNotificationOrder();
        setAlertMsg({
          type: 'error',
          message: appLanguage === 'ms' ? 'Tempahan tidak ditemui.' : 'Order not found.',
        });
      }, 8000);
      return () => window.clearTimeout(timeout);
    }

    clearNotificationOrder();
    if (item.state?.isDeleted) return;
    if (missingLink) loadOrder(item);
    else if (!item.state?.isDelivered) void handleDeliveredToggle(undefined, item, false);
  }, [notificationOrder, history, appLanguage, clearNotificationOrder]);

  const handleGlobalSync = async (silent = false) => {
    const latestAnnualSheets = getAnnualSheets();
    const effectiveSheets = latestAnnualSheets.length > 0 ? latestAnnualSheets : annualSheets;
    const latestGlobalScriptUrl = getGlobalScriptUrl() || globalScriptUrl;

    // Collect all active annual sheets with valid script URL
    const activeConfigs = effectiveSheets.filter(
      sheet =>
        sheet.spreadsheetId &&
        sheet.spreadsheetId.trim() !== '' &&
        isValidAppsScriptUrl(sheet.scriptUrl.trim() || latestGlobalScriptUrl)
    );

    if (activeConfigs.length === 0) {
      if (!silent) {
        setAlertMsg({
          type: 'error',
          message: appLanguage === 'ms'
            ? 'Sila konfigurasikan sekurang-kurangnya satu Spreadsheet ID dan Pautan Apps Script di bahagian Tetapan Database terlebih dahulu.'
            : 'Please configure at least one Spreadsheet ID and Apps Script URL in Database Settings first.'
        });
      }
      return;
    }

    setRefreshing(true);
    setSyncErrorToast(null);

    // Wait for offline queue to attempt to clear before pulling results
    await syncOfflineQueue();

    try {
      const currentNow = Date.now();
      let totalNewCou = 0;
      let totalUpdCou = 0;

      // Perform sync_recent requests across all active yearly sheets
      const fetchPromises = activeConfigs.map(async (sheet) => {
        const rawId = sheet.spreadsheetId.trim();
        const sId = extractId(rawId);
        const sUrl = sheet.scriptUrl.trim() || latestGlobalScriptUrl;

        const url = new URL(sUrl);

        url.searchParams.append('action', 'sync_recent');
        url.searchParams.append('spreadsheetId', sId);

        try {
          const data = await smartFetchGoogleScript(url);
          if (data && data.status === 'success' && Array.isArray(data.orders)) {
            return { year: sheet.year, orders: data.orders, spreadsheetId: sId, success: true };
          }
          return { year: sheet.year, orders: [], spreadsheetId: sId, success: false, error: data?.message || 'Invalid format' };
        } catch (e) {
          console.warn(`Sync failed for year ${sheet.year}:`, e);
          return { year: sheet.year, orders: [], spreadsheetId: sId, success: false, error: String(e) };
        }
      });

      const results = await Promise.all(fetchPromises);

      const pendingQueueIds = getPendingOfflineQueueOrderIds();
      setHistory(prevHistory => {
        let updatedHistory = [...prevHistory];

        for (const res of results) {
          if (!res.success) continue;

          const dedupedOrders = dedupeSyncedSheetOrders(res.orders);
          for (const orderData of dedupedOrders) {
            const rawSheetOrderId = String(orderData.orderId ?? '').trim();
            const generatedOrderId =
              rawSheetOrderId ||
              `SYNC-${orderData.name || 'UNKNOWN'}-${orderData.phone || ''}-${orderData.due || ''}`
                .replace(/\s+/g, '-')
                .replace(/[^a-zA-Z0-9-]/g, '');

            // Use the up-to-date deletedOrderIds ref to skip any deleted items
            if (
              deletedOrderIdsRef.current.includes(generatedOrderId) ||
              (rawSheetOrderId && deletedOrderIdsRef.current.includes(rawSheetOrderId))
            ) {
              continue;
            }

            const normSheetName = normalizeNameStr(orderData.name);
            const normSheetPhone = normalizePhoneDigits(orderData.phone);
            const normSheetOrderId = rawSheetOrderId;
            const dueTs = parseDueTimestamp(orderData.due);
            const sheetHasPermanentId = !isTemporaryOrderId(normSheetOrderId);

            const existingIdx = updatedHistory.findIndex(h => {
              const hOrderId = String(h.state?.orderId || '').trim();
              const hId = String(h.id || '').trim();
              const hPrevIds = Array.isArray(h.state?.previousOrderIds) ? h.state.previousOrderIds : [];
              const localCanonicalId = !isTemporaryOrderId(hOrderId)
                ? hOrderId
                : (!isTemporaryOrderId(hId) ? hId : '');

              // 1. Direct Order ID match
              if (
                (generatedOrderId && (hOrderId === generatedOrderId || hId === generatedOrderId)) ||
                (normSheetOrderId && (hOrderId === normSheetOrderId || hId === normSheetOrderId))
              ) {
                return true;
              }

              // 1b. Previous / upgraded order ID match
              if (
                (generatedOrderId && hPrevIds.includes(generatedOrderId)) ||
                (normSheetOrderId && hPrevIds.includes(normSheetOrderId))
              ) {
                if (!localCanonicalId || !sheetHasPermanentId || localCanonicalId === normSheetOrderId) {
                  return true;
                }
              }

              // Guard: do not cross-match two distinct permanent orders for repeat customers
              if (
                localCanonicalId &&
                sheetHasPermanentId &&
                localCanonicalId !== normSheetOrderId
              ) {
                return false;
              }

              // 2. Match by Name + Phone (if phone digits exist)
              if (normSheetName && normSheetPhone) {
                const hName = normalizeNameStr(h.state?.customerName || h.state?.name);
                const hPhone = normalizePhoneDigits(h.state?.customerPhone || h.state?.phone);
                if (hName === normSheetName && hPhone === normSheetPhone) {
                  return true;
                }
              }

              // 3. Match by Name + Order type
              if (normSheetName) {
                const hName = normalizeNameStr(h.state?.customerName || h.state?.name);
                if (hName === normSheetName) {
                  const hOrder = String(h.state?.customerOrder || h.state?.mainType || '').trim().toLowerCase();
                  const sheetOrder = String(orderData.order || '').trim().toLowerCase();
                  if (!hOrder || !sheetOrder || hOrder === sheetOrder) {
                    return true;
                  }
                }
              }

              return false;
            });

            let parsedName = orderData.name ? String(orderData.name).trim() : '';
            parsedName = parsedName.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
            
            let parsedTemplate = orderData.template ? String(orderData.template).trim().toUpperCase() : '';

            const sheetOrderText = String(orderData.order || '').trim();
            const parsedType = parseMainType(sheetOrderText);
            const parsedIsEdit = sheetOrderText ? isEditOrderValue(sheetOrderText) : undefined;
            const parsedPrice = extractPendapatanValue(orderData);

            const newState = {
              isDelivered: !!orderData.isDelivered,
              spreadsheetId: res.spreadsheetId,
              customerName: parsedName,
              customerPhone: orderData.phone,
              customerOrder: sheetOrderText || parsedType,
              template: parsedTemplate,
              customerTemplate: parsedTemplate,
              customerBahasa: orderData.bahasa,
              customerAddOn: orderData.addon,
              customerJenis: orderData.jenis,
              customerDue: orderData.due,
              orderLink: orderData.link,
              googleSheetLink: orderData.link,
              orderId: generatedOrderId,
              dueTimestamp: dueTs,
              syncStatus: 'synced' as const,
              syncLastSuccess: currentNow,
              mainType: parsedType,
              ...(parsedIsEdit !== undefined ? { isEditMode: parsedIsEdit } : {}),
              subType: '',
              itemPrice: parsedPrice,
              price: parsedPrice,
              harga: parsedPrice,
              bayaran: parsedPrice
            };

            if (existingIdx !== -1) {
              const existingItem = updatedHistory[existingIdx];

              if (existingItem.state?.isDeleted) {
                const activeSheet = effectiveSheets.find(s => extractSheetIdUtil(s.spreadsheetId) === res.spreadsheetId);
                const resolvedScript = activeSheet?.scriptUrl?.trim() || latestGlobalScriptUrl;
                if (activeSheet && isValidAppsScriptUrl(resolvedScript)) {
                  addToOfflineQueue({
                    action: 'delete_order',
                    spreadsheetId: res.spreadsheetId,
                    orderId: generatedOrderId
                  }, resolvedScript);
                }
                continue;
              }

              const localState: Partial<AppState> = existingItem.state || {};
              newState.customerPhone = preserveContactUsername(
                newState.customerPhone, localState.customerPhone || localState.phone
              );

              const canonicalId = !isTemporaryOrderId(generatedOrderId)
                ? generatedOrderId
                : (!isTemporaryOrderId(existingItem.id) ? String(existingItem.id).trim() : generatedOrderId);

              if (deletedOrderIdsRef.current.includes(canonicalId)) {
                continue;
              }

              const hasDiff =
                extractPendapatanValue(localState) !== parsedPrice ||
                String(existingItem.id || '').trim() !== canonicalId ||
                String(localState.orderId || '').trim() !== canonicalId ||
                !!localState.isDelivered !== !!newState.isDelivered ||
                String(localState.customerName || '').trim() !== String(newState.customerName || '').trim() ||
                String(localState.customerPhone || '').trim() !== String(newState.customerPhone || '').trim() ||
                String(localState.customerOrder || '').trim() !== String(newState.customerOrder || '').trim() ||
                String(localState.mainType || '').trim() !== String(newState.mainType || '').trim() ||
                (parsedIsEdit !== undefined && !!localState.isEditMode !== parsedIsEdit) ||
                String(localState.customerTemplate || '').trim() !== String(newState.customerTemplate || '').trim() ||
                String(localState.customerBahasa || '').trim() !== String(newState.customerBahasa || '').trim() ||
                String(localState.customerAddOn || '').trim() !== String(newState.customerAddOn || '').trim() ||
                String(localState.customerJenis || '').trim() !== String(newState.customerJenis || '').trim() ||
                String(localState.customerDue || '').trim() !== String(newState.customerDue || '').trim() ||
                String(localState.orderLink || '').trim() !== String(newState.orderLink || '').trim() ||
                localState.syncStatus !== 'synced';

              if (hasDiff) {
                const nowMs = Date.now();
                const recentlyToggledOrEdited =
                  Boolean(localState.lastModifiedLocally) &&
                  Math.abs(nowMs - Number(localState.lastModifiedLocally)) < 45000;
                const hasPendingLocalSync = hasPendingSyncForOrder(pendingQueueIds, existingItem);

                if (!recentlyToggledOrEdited && !hasPendingLocalSync) {
                  const finalLink = (orderData.link || '').trim() || localState.orderLink || localState.googleSheetLink || '';
                  const prevIdSet = new Set<string>(
                    Array.isArray(localState.previousOrderIds) ? localState.previousOrderIds : []
                  );
                  [existingItem.id, localState.orderId, localState.historyId].forEach(cand => {
                    const s = String(cand || '').trim();
                    if (s && s !== canonicalId) prevIdSet.add(s);
                  });
                  const previousOrderIds = Array.from(prevIdSet).slice(-20);

                  updatedHistory[existingIdx] = {
                    ...existingItem,
                    id: canonicalId,
                    state: {
                      ...INITIAL_STATE,
                      ...localState,
                      ...newState,
                      orderLink: finalLink,
                      googleSheetLink: finalLink,
                      historyId: canonicalId,
                      orderId: canonicalId,
                      ...(previousOrderIds.length > 0 ? { previousOrderIds } : {}),
                      lastModifiedLocally: nowMs,
                      syncStatus: 'synced'
                    }
                  };

                  totalUpdCou++;
                }
              }
} else {
  updatedHistory.push({
    id: generatedOrderId,
    timestamp: currentNow,
    state: {
      ...INITIAL_STATE,
      ...newState,
      historyId: generatedOrderId,
      lastModifiedLocally: currentNow
    },
    messages: []
  });

  totalNewCou++;
}
          }
        }

        return deduplicateHistoryList(updatedHistory);
      });

      safeSetLocalStorage('db_last_sync_time', String(currentNow));
      console.log(`[Sync Debug] Manual sync finished at ${new Date(currentNow).toISOString()}`, {
        successfulSheets: results.filter(r => r.success).length,
        failedSheets: results.filter(r => !r.success).length,
        totalOrdersReceived: results.reduce((sum, r) => sum + (r.orders?.length || 0), 0),
        newLastSyncTimestamp: new Date(currentNow).toISOString()
      });

      const failed = results.filter(r => !r.success);

      if (failed.length > 0) {
        if (!silent) {
          const failedYears = failed.map(f => f.year || 'UNKNOWN').join(', ');
          const firstErr = String(failed.find(f => f.error)?.error || '');
          const isAuthErr = /unauthorized|invalid or missing credentials|401/i.test(firstErr);
          setSyncErrorToast({
            message: isAuthErr
              ? (appLanguage === 'ms'
                  ? `Gagal menyelaraskan (${failedYears}): Kunci rahsia Apps Script (APPS_SCRIPT_SECRET) tiada atau salah. Sila isi di Sejarah > Tetapan Database.`
                  : `Sync failed (${failedYears}): Missing or invalid APPS_SCRIPT_SECRET. Enter it in History > Database Settings.`)
              : firstErr
                ? (appLanguage === 'ms'
                    ? `Gagal menyelaraskan database (${failedYears}): ${firstErr}`
                    : `Failed to sync database (${failedYears}): ${firstErr}`)
                : (appLanguage === 'ms'
                    ? `Gagal menyelaraskan database bagi tahun: ${failedYears}`
                    : `Failed to sync database for years: ${failedYears}`),
            visible: true
          });
        }
      } else {
        if (!silent) {
          setAlertMsg({
            type: 'success',
            message: appLanguage === 'ms'
              ? `Berjaya dikemaskini daripada ${activeConfigs.length} database tahunan!\nBaru: ${totalNewCou}\nDikemaskini: ${totalUpdCou}`
              : `Aggregated sync complete across ${activeConfigs.length} annual sheets!\nNew: ${totalNewCou}\nUpdated: ${totalUpdCou}`
          });
        }
      }
    } catch (e) {
      if (!silent) {
        setSyncErrorToast({
          message: appLanguage === 'ms'
            ? 'Penyelarasan gagal: ' + String(e)
            : 'Sync failed: ' + String(e),
          visible: true
        });
      }
    } finally {
      setRefreshing(false);
      setPullProgress(0);
    }
  };

  const handleGlobalSyncRef = useRef(handleGlobalSync);
  handleGlobalSyncRef.current = handleGlobalSync;

  useEffect(() => {
    if (navigator.onLine) {
      handleGlobalSyncRef.current(true);
    }

    const interval = setInterval(() => {
      if (navigator.onLine) {
        handleGlobalSyncRef.current(true);
      }
    }, 30000);

    const handleFocus = () => {
      if (navigator.onLine) {
        handleGlobalSyncRef.current(true);
      }
    };

    window.addEventListener('focus', handleFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  const onTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY <= 0) {
      setStartY(e.touches[0].clientY);
      setIsPulling(true);
    }
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!isPulling || refreshing) return;

    const currentY = e.touches[0].clientY;
    const diff = currentY - startY;

    if (diff > 0) {
      setPullProgress(Math.min(diff * 0.5, 80));
    } else {
      setPullProgress(0);
    }
  };

  const onTouchEnd = () => {
    if (!isPulling) return;
    setIsPulling(false);

    if (pullProgress >= 60) {
      handleGlobalSync();
    }
  };

  const handleClearConfirm = () => {
    setConfirmAction({
      title: appLanguage === 'ms' ? 'Padam Semua Sejarah?' : 'Delete All History?',
      message: appLanguage === 'ms'
        ? 'Tindakan ini tidak boleh diundurkan. Semua rekod tempahan akan dipadam.'
        : 'This action cannot be undone. All order records will be deleted.',
      onConfirm: () => {
        clearHistory();
        setConfirmAction(null);
      }
    });
  };

  const handleRemoteSearch = useCallback(async (q: string, requestId: number) => {
    const activeConfigs = new Map<string, Map<string, string>>();
    for (const sheet of annualSheets) {
      const id = extractSheetIdUtil(sheet.spreadsheetId);
      const url = sheet.scriptUrl.trim() || globalScriptUrl;
      if (!id || !isValidAppsScriptUrl(url)) continue;
      const endpoints = activeConfigs.get(id) ?? new Map<string, string>();
      endpoints.set(url, sheet.year);
      activeConfigs.set(id, endpoints);
    }
    const allMatches: any[] = [];
    let unavailable = 0;
    const isHandle = q.startsWith('@');
    const remoteQuery = isHandle ? q.replace(/^@+/, '').trim() : q;
    const archiveLookup = getScriptSecret() ? (async () => {
      try {
        const result = await postToGoogleScript<{
          status: string; orders?: any[]; failedYears?: string[];
        }>(DEFAULT_SCRIPT_URL, {
          action: 'search_archived_orders',
          query: remoteQuery,
          configuredSheetIds: Array.from(activeConfigs.keys()),
        });
        if (requestId !== searchRequest.current) return;
        if (result.status !== 'success' || !Array.isArray(result.orders)) {
          unavailable++;
          return;
        }
        unavailable += result.failedYears?.length || 0;
        const blocked = new Set(deletedOrderIdsRef.current.map(id => String(id || '').trim().toLowerCase()));
        for (const row of result.orders) {
          if (!['2024', '2025'].includes(row.archiveYear) || !/^[\w-]{20,}$/.test(String(row.spreadsheetId || ''))) continue;
          if (isHandle && !matchesPhoneSearch(row.phone, q)) continue;
          const generatedId = row.orderId || ('SYNC-' + [row.name, row.phone, row.due].join('-')).replace(/[^a-zA-Z0-9-]/g, '');
          if (blocked.has(String(generatedId).toLowerCase())) continue;
          allMatches.push({ ...row, generatedId, archiveReadOnly: true, sheetName: row.sheetName || row.archiveYear });
        }
      } catch { unavailable++; }
    })() : Promise.resolve();
    await Promise.all([archiveLookup, ...Array.from(activeConfigs, async ([spreadsheetId, endpoints]) => {
      for (const [scriptUrl, year] of endpoints) {
        if (requestId !== searchRequest.current) return;
        try {
          const url = new URL(scriptUrl);
          url.searchParams.set('action', 'search_database');
          url.searchParams.set('spreadsheetId', spreadsheetId);
          url.searchParams.set('query', remoteQuery);
          const data = await smartFetchGoogleScript(url, 12_000);
          if (data.status !== 'success' || !Array.isArray(data.orders)) continue;
          const blocked = new Set(deletedOrderIdsRef.current.map(id => String(id || '').trim().toLowerCase()));
          for (const row of data.orders) {
            if (isHandle && !matchesPhoneSearch(row.phone, q)) continue;
            const generatedId = row.orderId || ('SYNC-' + [row.name, row.phone, row.due].join('-')).replace(/[^a-zA-Z0-9-]/g, '');
            if (blocked.has(String(generatedId).toLowerCase())) continue;
            allMatches.push({ ...row, generatedId, spreadsheetId, scriptUrl, sheetName: row.sheetName || year });
          }
          return;
        } catch { /* Try the configured endpoint fallback for this Sheet. */ }
      }
      unavailable++;
    })]);
    if (requestId !== searchRequest.current) return;

    // A copied row can be found in more than one annual workbook. Collapse
    // exact copies across workbooks, not conflicting records or same-sheet IDs.
    const preferredSheet = new Map(historyRef.current.map(item => [
      String(item.state?.orderId || item.id || '').trim().toLowerCase(),
      item.state?.spreadsheetId,
    ]));
    const unique: any[] = [];
    for (const row of allMatches) {
      const id = String(row.orderId || '').trim().toLowerCase();
      const duplicate = id ? unique.findIndex(other =>
        other.spreadsheetId !== row.spreadsheetId &&
        String(other.orderId || '').trim().toLowerCase() === id &&
        String(other.name || '').trim().toLowerCase() === String(row.name || '').trim().toLowerCase() &&
        String(other.order || '').trim().toLowerCase() === String(row.order || '').trim().toLowerCase() &&
        String(other.due || '').trim() === String(row.due || '').trim()
      ) : -1;
      if (duplicate < 0) unique.push(row);
      else if (
        (unique[duplicate].archiveReadOnly && !row.archiveReadOnly) ||
        (Boolean(unique[duplicate].archiveReadOnly) === Boolean(row.archiveReadOnly) &&
          row.spreadsheetId === preferredSheet.get(id))
      ) unique[duplicate] = row;
    }
    setRemoteResults(unique);
    setRemoteResultQuery(q);
    setSearchError(unavailable || !activeConfigs.size
      ? (appLanguage === 'ms' ? 'Sebahagian Order List tidak dapat dicari.' : 'Some Order Lists could not be searched.')
      : '');
    setIsSearching(false);
  }, [annualSheets, globalScriptUrl, appLanguage]);

  useEffect(() => {
    const requestId = ++searchRequest.current;
    setIsSearching(false);
    setSearchError('');
    if (!isOrderSearch) {
      setRemoteResults([]);
      setRemoteResultQuery('');
      return;
    }
    if (!historyVisible) return;
    setRemoteResults([]);
    setRemoteResultQuery('');
    if (!isOnline) return;
    const q = normalizedQuery;
    // Short or partial inputs still match device records without scanning Sheets.
    const numeric = /^[+\d\s().-]+$/.test(q);
    if (numeric ? !getPhoneSearchDigits(q) : q.replace(/^@+/, '').length < 3) return;
    setIsSearching(true);
    const timer = window.setTimeout(() => { void handleRemoteSearch(q, requestId); }, 550);
    return () => { window.clearTimeout(timer); ++searchRequest.current; };
  }, [isOrderSearch, historyVisible, isOnline, normalizedQuery, searchRetry, handleRemoteSearch]);

  const cloudOrderIds = useMemo(() => new Set(matchingCloudOrders.map(row => String(row.orderId || '').trim().toLowerCase()).filter(Boolean)), [remoteResults, remoteResultQuery, normalizedQuery]);
  const visibleLocalOrders = isOrderSearch ? localizedHistoryItems.filter(item => {
    const ids = [item.state?.orderId, item.id, ...(item.state?.previousOrderIds || [])];
    return !ids.some(id => cloudOrderIds.has(String(id || '').trim().toLowerCase()));
  }) : localizedHistoryItems;

  const handleLoadRemoteOrder = (orderData: any) => {
    if (orderData.archiveReadOnly) return;
    const generatedOrderId =
      orderData.orderId ||
      `SYNC-${orderData.name || 'UNKNOWN'}-${orderData.phone || ''}-${orderData.due || ''}`
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9-]/g, '');

    // Check if we already have this in local history (by generatedOrderId, orderId, or previousOrderIds) to avoid creating a duplicate card
    const localMatch = history.find(item => 
      item.id === generatedOrderId || 
      (item.state?.orderId && item.state.orderId === generatedOrderId) ||
      (Array.isArray(item.state?.previousOrderIds) && item.state.previousOrderIds.includes(generatedOrderId))
    );

    if (localMatch && !['synced', undefined].includes(localMatch.state?.syncStatus)) {
      // Don't replace pending device edits with a search snapshot.
      loadOrder(localMatch);
      return;
    }

    const dueTs = parseDueTimestamp(orderData.due);

    const stateToApply: AppState = {
      ...INITIAL_STATE,
      ...localMatch?.state,
      syncStatus: 'synced',
      isDelivered: !!orderData.isDelivered,
      spreadsheetId: orderData.spreadsheetId || state.spreadsheetId,
      customerName: orderData.name,
      customerPhone: orderData.phone,
      customerOrder: orderData.order,
      template: orderData.template,
      customerTemplate: orderData.template,
      customerBahasa: orderData.bahasa,
      customerAddOn: orderData.addon,
      customerJenis: orderData.jenis,
      customerDue: orderData.due,
      orderLink: orderData.link,
      googleSheetLink: orderData.link,
      orderId: generatedOrderId,
      dueTimestamp: dueTs,
      mainType: parseMainType(orderData.order),
      isEditMode: isEditOrderValue(orderData.order),
      subType: '',
      customerInfo: '',
      itemPrice: extractPendapatanValue(orderData),
    };

    const mockHistoryItem = {
      id: localMatch?.id || generatedOrderId,
      timestamp: localMatch?.timestamp || Date.now(),
      state: stateToApply,
      messages: []
    };

    loadOrder(mockHistoryItem);
  };

  const performRemoteDeliveredToggle = async (
    index: number,
    orderData: any,
    isRetry = false
  ) => {
    const spreadsheetId = orderData.spreadsheetId || state.spreadsheetId;
    const scriptUrl = orderData.scriptUrl || getActiveScriptUrl(spreadsheetId);
    const orderId = String(orderData.orderId || orderData.generatedId || '').trim();
    const currentStatus = !!orderData.isDelivered;
    const newStatus = isRetry ? currentStatus : !currentStatus;

    if (!spreadsheetId || !orderId || !isValidAppsScriptUrl(scriptUrl)) {
      setAlertMsg({
        type: 'error',
        message:
          appLanguage === 'ms'
            ? 'Kekurangan Order ID, Spreadsheet ID, atau URL Apps Script.'
            : 'Missing Order ID, Spreadsheet ID, or Apps Script URL.',
      });
      return;
    }

    // Instantly update local UI
    const now = Date.now();
    setRemoteResults((prev) =>
      prev.map((item, idx) => (idx === index ? { 
        ...item, 
        isDelivered: newStatus,
        syncStatus: 'syncing',
        syncLastAttempt: now
      } : item))
    );

    // If it exists in local history too, update there
    const existingIdx = history.findIndex(
      (h) =>
        h.id === orderId ||
        h.state?.orderId === orderId ||
        (Array.isArray(h.state?.previousOrderIds) && h.state.previousOrderIds.includes(orderId))
    );
    if (existingIdx !== -1) {
      updateSpecificHistoryItem(history[existingIdx].id, {
        isDelivered: newStatus,
        syncStatus: 'syncing',
        syncLastAttempt: now
      });
    }

    const payload: Record<string, any> = {
      action: 'update_delivered',
      spreadsheetId,
      orderId,
      ...(orderData.name ? { customerName: orderData.name } : {}),
      ...(orderData.phone ? { customerPhone: orderData.phone } : {}),
      ...(orderData.due ? { customerDue: orderData.due } : {}),
      ...(orderData.order ? { customerOrder: orderData.order } : {}),
      isDelivered: newStatus,
    };

    try {
      const result = await postToGoogleScript(scriptUrl, payload);
      if (result?.status === 'success' && result?.updated !== false) {
        const returnedId = String(result?.orderId || '').trim();
        setRemoteResults((prev) =>
          prev.map((item, idx) => (idx === index ? {
            ...item,
            ...(returnedId ? { orderId: returnedId } : {}),
            syncStatus: 'synced',
            syncLastSuccess: Date.now(),
            syncFailCount: 0
          } : item))
        );
        if (existingIdx !== -1) {
          updateSpecificHistoryItem(history[existingIdx].id, {
            ...(returnedId && !isTemporaryOrderId(returnedId) ? { orderId: returnedId, historyId: returnedId } : {}),
            syncStatus: 'synced',
            syncLastSuccess: Date.now(),
            syncFailCount: 0
          });
        }
      } else if (result?.status === 'sent_unverified') {
        setRemoteResults((prev) =>
          prev.map((item, idx) =>
            idx === index
              ? {
                  ...item,
                  syncStatus: 'sent_unverified',
                  syncLastAttempt: Date.now()
                }
              : item
          )
        );
        if (existingIdx !== -1) {
          updateSpecificHistoryItem(history[existingIdx].id, {
            syncStatus: 'sent_unverified',
            syncLastAttempt: Date.now()
          });
        }
      } else {
        throw new Error(result?.message || 'Row not found or update failed');
      }
    } catch (postErr) {
      console.error("POST delivered status update failed, queuing for offline:", postErr);
      addToOfflineQueue(payload, scriptUrl, existingIdx !== -1 ? history[existingIdx].id : undefined);

      setRemoteResults((prev) =>
        prev.map((item, idx) => (idx === index ? {
          ...item,
          syncStatus: 'failed',
          syncFailCount: (item.syncFailCount || 0) + 1,
          syncLastAttempt: Date.now()
        } : item))
      );
      if (existingIdx !== -1) {
        updateSpecificHistoryItem(history[existingIdx].id, {
          syncStatus: 'failed',
          syncFailCount: (history[existingIdx].state?.syncFailCount || 0) + 1,
          syncLastAttempt: Date.now()
        });
      }
    }
  };

  const handleRemoteDeliveredToggle = async (
    e: React.MouseEvent,
    index: number,
    orderData: any,
    isRetry = false
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const currentStatus = !!orderData.isDelivered;

    // If marking as delivered (pending -> delivered) and not a retry, ask confirmation first
    if (!currentStatus && !isRetry) {
      const custName = orderData.customerName ? ` (${orderData.customerName})` : '';
      setConfirmAction({
        title: appLanguage === 'ms' ? 'Dah siap hantar ke?' : 'Order delivered already?',
        message: appLanguage === 'ms'
          ? `Order${custName} dah selamat sampai kat customer? Nak mark sebagai dah settle?`
          : `Did order${custName} safely reach the customer? Mark as all done?`,
        confirmText: appLanguage === 'ms' ? 'Dah Siap!' : 'Yep, All Done!',
        cancelText: appLanguage === 'ms' ? 'Belum Lagi' : 'Not Yet',
        isDestructive: false,
        onConfirm: async () => {
          setConfirmAction(null);
          await performRemoteDeliveredToggle(index, orderData, isRetry);
        }
      });
      return;
    }

    await performRemoteDeliveredToggle(index, orderData, isRetry);
  };

  return (
    <div
      className="flex flex-col bg-background w-full md:min-h-screen pb-4 md:pb-32"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      <div
        className="w-full flex items-center justify-center overflow-hidden"
        style={{
          height: `${pullProgress}px`,
          transition: isPulling && !refreshing ? 'none' : 'height 0.3s ease-out'
        }}
      >
        <div
          className="flex items-center justify-center w-8 h-8 rounded-full bg-surface shadow-sm text-subtext"
          style={{
            transform: refreshing ? 'none' : `rotate(${pullProgress * 4}deg)`,
            opacity: pullProgress / 40 > 1 ? 1 : pullProgress / 40
          }}
        >
          <RefreshCcw className={`w-4 h-4 ${refreshing ? 'animate-spin text-primary' : ''}`} />
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-4">
        {/* Unified Search Bar */}
        <div className="flex gap-2 mb-2">
          <div className="relative flex-1 group">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label={appLanguage === 'ms' ? 'Cari tempahan' : 'Search orders'}
              placeholder={appLanguage === 'ms' ? 'Cari nama, Order ID, no. telefon, atau username...' : 'Search name, Order ID, phone, or username...'}
              className="w-full h-11 bg-gray-100/80 dark:bg-zinc-900/50 rounded-xl pl-10 pr-10 font-bold text-text border border-transparent outline-none focus:bg-white dark:focus:bg-zinc-900 focus:border-primary/50 focus:ring-2 ring-primary/10 transition-all text-[11px] sm:text-xs placeholder:text-gray-400 placeholder:font-medium"
            />
            <Search className="w-4 h-4 text-subtext/75 absolute left-3.5 top-3.5" />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3.5 top-3 w-5 h-5 rounded-full bg-gray-200 dark:bg-zinc-800 hover:bg-gray-300 dark:hover:bg-zinc-700 text-subtext flex items-center justify-center transition-colors"
              >
                <X className="w-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => isOrderSearch ? setSearchRetry(value => value + 1) : handleGlobalSync(false)}
            disabled={refreshing || isSearching}
            aria-label={appLanguage === 'ms' ? 'Muat semula' : 'Refresh'}
            className="w-11 h-11 bg-gray-100/80 dark:bg-zinc-900/50 text-subtext hover:bg-gray-200 dark:hover:bg-zinc-800 active:scale-95 flex items-center justify-center rounded-xl transition-all duration-200 shadow-sm"
          >
            <RefreshCcw className={cn('h-4 w-4', (refreshing || isSearching) && 'animate-spin text-primary')} />
          </button>
        </div>

        {/* Tab Segment Selector */}
        <div className="flex bg-gray-100/80 p-1 rounded-xl shadow-sm mb-1">
          <button
            type="button"
            onClick={() => setActiveTab('local')}
            className={`flex-1 text-center text-[10px] sm:text-xs font-bold py-2 px-1 rounded-lg transition-all duration-200 flex items-center justify-center space-x-1 ${
              activeTab === 'local'
                ? 'bg-white text-primary shadow-sm'
                : 'text-subtext/70 hover:text-text hover:bg-white/40'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span className="truncate">{appLanguage === 'ms' ? 'Sejarah' : 'History'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('drafts')}
            className={`flex-1 text-center text-[10px] sm:text-xs font-bold py-2 px-1 rounded-lg transition-all duration-200 flex items-center justify-center space-x-1 ${
              activeTab === 'drafts'
                ? 'bg-white text-primary shadow-sm'
                : 'text-subtext/70 hover:text-text hover:bg-white/40'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span className="truncate">{appLanguage === 'ms' ? 'Draf' : 'Drafts'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('trash');
            }}
            className={`flex-1 text-center text-[10px] sm:text-xs font-bold py-2 px-1 rounded-lg transition-all duration-200 flex items-center justify-center space-x-1 ${
              activeTab === 'trash'
                ? 'bg-rose-50 border border-rose-200/50 dark:bg-rose-950/20 dark:border-rose-900/30 text-rose-600 dark:text-rose-400 shadow-sm'
                : 'text-subtext/70 hover:text-text hover:bg-white/40'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="truncate">{appLanguage === 'ms' ? 'Tong Sampah' : 'Trash Bin'}</span>
            {(() => {
              const deletedCount = history.filter(item => item?.state?.isDeleted).length;
              return deletedCount > 0 ? (
                <span className="px-1.5 py-0.5 text-[9px] font-black bg-rose-600 dark:bg-rose-500 text-white rounded-full scale-90 select-none animate-pulse">
                  {deletedCount}
                </span>
              ) : null;
            })()}
          </button>
        </div>
        {activeTab === 'local' && (
          <div className="space-y-4">
            {!isOrderSearch && history.filter(item => !item.state?.isDeleted).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-subtext space-y-4">
                <Clock className="w-16 h-16 opacity-50" />
                <p className="font-bold">
                  {appLanguage === 'ms' ? 'Tiada sejarah tempahan' : 'No order history'}
                </p>
                <button
                  type="button"
                  onClick={() => handleGlobalSync(false)}
                  disabled={refreshing}
                  className="inline-flex items-center text-xs font-semibold px-4 py-2 rounded-xl bg-gray-100 text-subtext border border-transparent hover:bg-gray-200 active:scale-95 transition-all duration-200"
                >
                  <RefreshCcw className={`w-3.5 h-3.5 mr-1.5 ${refreshing ? 'animate-spin' : ''}`} />
                  {appLanguage === 'ms' ? 'Sync dari Google Sheet' : 'Sync from Google Sheet'}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* No local search input here anymore, moved to top */}

            {!isOrderSearch && <div className="flex bg-gray-100 p-1 rounded-xl">
              {(['all', 'pending', 'delivered'] as const).map((filterOpt) => {
                const isActive = deliveryFilter === filterOpt;
                let label = '';
                if (filterOpt === 'all') {
                  label = appLanguage === 'ms' ? 'Semua' : 'All';
                } else if (filterOpt === 'pending') {
                  label = appLanguage === 'ms' ? 'Pending' : 'Pending';
                } else if (filterOpt === 'delivered') {
                  label = appLanguage === 'ms' ? 'Dihantar' : 'Delivered';
                }

                return (
                  <button
                    key={filterOpt}
                    type="button"
                    onClick={() => setDeliveryFilter(filterOpt)}
                    className={`flex-1 text-center text-xs font-bold py-2 px-3 rounded-lg transition-all duration-200 ${
                      isActive
                        ? 'bg-white text-primary shadow-sm'
                        : 'text-subtext/70 hover:text-text hover:bg-white/40'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>}

            {!isOrderSearch && deliveryFilter !== 'delivered' && (
              <div className="grid grid-cols-4 gap-1.5 mb-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDeliveryFilter('pending');
                    setCurrentTime(Date.now());
                    setPendingTimeFilter(pendingTimeFilter === 'today' ? 'all' : 'today');
                  }}
                  className={cn(
                    "flex-1 border rounded-xl p-1.5 flex flex-col items-center justify-center transition-all active:scale-95 duration-150 min-w-0 outline-none",
                    pendingTimeFilter === 'today' && deliveryFilter === 'pending'
                      ? "bg-rose-500 text-white border-rose-600 shadow-sm"
                      : "bg-rose-50/50 border-rose-100 hover:bg-rose-50/80 dark:border-gray-800"
                  )}
                >
                  <span className={cn("text-[10px] font-black uppercase tracking-tighter truncate w-full text-center leading-none", pendingTimeFilter === 'today' && deliveryFilter === 'pending' ? "text-white/80" : "text-rose-600")}>
                    {appLanguage === 'ms' ? 'Hari Ini' : 'Today'}
                  </span>
                  <span className={cn("text-base font-black leading-none mt-1 sm:mt-1.5", pendingTimeFilter === 'today' && deliveryFilter === 'pending' ? "text-white" : "text-rose-700")}>{pendingStats.today}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeliveryFilter('pending');
                    setCurrentTime(Date.now());
                    setPendingTimeFilter(pendingTimeFilter === 'tomorrow' ? 'all' : 'tomorrow');
                  }}
                  className={cn(
                    "flex-1 border rounded-xl p-1.5 flex flex-col items-center justify-center transition-all active:scale-95 duration-150 min-w-0 outline-none",
                    pendingTimeFilter === 'tomorrow' && deliveryFilter === 'pending'
                      ? "bg-amber-500 text-white border-amber-600 shadow-sm"
                      : "bg-amber-50/50 border-amber-100 hover:bg-amber-50/80 dark:border-gray-800"
                  )}
                >
                  <span className={cn("text-[10px] font-black uppercase tracking-tighter truncate w-full text-center leading-none", pendingTimeFilter === 'tomorrow' && deliveryFilter === 'pending' ? "text-white/80" : "text-amber-600")}>
                    {appLanguage === 'ms' ? 'Esok' : 'Tomorrow'}
                  </span>
                  <span className={cn("text-base font-black leading-none mt-1 sm:mt-1.5", pendingTimeFilter === 'tomorrow' && deliveryFilter === 'pending' ? "text-white" : "text-amber-700")}>{pendingStats.tomorrow}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeliveryFilter('pending');
                    setCurrentTime(Date.now());
                    setPendingTimeFilter(pendingTimeFilter === '2days' ? 'all' : '2days');
                  }}
                  className={cn(
                    "flex-1 border rounded-xl p-1.5 flex flex-col items-center justify-center transition-all active:scale-95 duration-150 min-w-0 outline-none",
                    pendingTimeFilter === '2days' && deliveryFilter === 'pending'
                      ? "bg-indigo-500 text-white border-indigo-600 shadow-sm"
                      : "bg-indigo-50/50 border-indigo-100 hover:bg-indigo-50/80 dark:border-gray-800"
                  )}
                >
                  <span className={cn("text-[10px] font-black uppercase tracking-tighter truncate w-full text-center leading-none", pendingTimeFilter === '2days' && deliveryFilter === 'pending' ? "text-white/80" : "text-indigo-600")}>
                    {appLanguage === 'ms' ? '2 Hari' : '2 Days'}
                  </span>
                  <span className={cn("text-base font-black leading-none mt-1 sm:mt-1.5", pendingTimeFilter === '2days' && deliveryFilter === 'pending' ? "text-white" : "text-indigo-700")}>{pendingStats.day2}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeliveryFilter('pending');
                    setCurrentTime(Date.now());
                    setPendingTimeFilter(pendingTimeFilter === '3days' ? 'all' : '3days');
                  }}
                  className={cn(
                    "flex-1 border rounded-xl p-1.5 flex flex-col items-center justify-center transition-all active:scale-95 duration-150 min-w-0 outline-none",
                    pendingTimeFilter === '3days' && deliveryFilter === 'pending'
                      ? "bg-blue-500 text-white border-blue-600 shadow-sm"
                      : "bg-blue-50/50 border-blue-100 hover:bg-blue-50/80 dark:border-gray-800"
                  )}
                >
                  <span className={cn("text-[10px] font-black uppercase tracking-tighter truncate w-full text-center leading-none", pendingTimeFilter === '3days' && deliveryFilter === 'pending' ? "text-white/80" : "text-blue-600")}>
                    {appLanguage === 'ms' ? '3 Hari' : '3 Days'}
                  </span>
                  <span className={cn("text-base font-black leading-none mt-1 sm:mt-1.5", pendingTimeFilter === '3days' && deliveryFilter === 'pending' ? "text-white" : "text-blue-700")}>{pendingStats.day3}</span>
                </button>
              </div>
            )}

            {(() => {
              const matchedItems = visibleLocalOrders;

              if (matchedItems.length === 0) {
                if (isOrderSearch) return null;
                return (
                  <div className="flex flex-col items-center justify-center py-16 text-subtext bg-surface border border-dashed border-gray-200 rounded-2xl">
                    <Clock className="w-12 h-12 mb-3 opacity-30" />
                    <p className="font-bold text-sm">
                      {appLanguage === 'ms'
                        ? 'Tiada tempahan yang dijumpai'
                        : 'No matching orders found'}
                    </p>
                  </div>
                );
              }

              const seenMatchedKeys = new Set<string>();
              return (
                <div className="space-y-2">
                  {matchedItems.map((item, idx) => {
                  const baseKey = String(item.id || item.state?.orderId || `order-${idx}`).trim() || `order-${idx}`;
                  const uniqueItemKey = seenMatchedKeys.has(baseKey) ? `${baseKey}__${idx}` : baseKey;
                  seenMatchedKeys.add(uniqueItemKey);
                  const cardLink = String(item.state?.googleSheetLink || item.state?.orderLink || '').trim();
                  const lastEditedDateObj = new Date(item.timestamp || Date.now());
                  const formattedLastEditedDate = lastEditedDateObj.toLocaleString(
                    appLanguage === 'ms' ? 'ms-MY' : 'en-US',
                    {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit'
                    }
                  );

                  const rawDueTimestamp = getOrderDueTimestamp(item);
                  const hasDue = rawDueTimestamp !== null && rawDueTimestamp > 0;
                  const dueTimestamp = hasDue ? rawDueTimestamp : 0;
                  const formattedDueDate = hasDue
                    ? new Date(rawDueTimestamp).toLocaleString(
                        appLanguage === 'ms' ? 'ms-MY' : 'en-US',
                        {
                          weekday: 'long',
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        }
                      )
                    : '';

                  const now = currentTime;
                  const isDelivered = !!item.state?.isDelivered;
                  const timeUntilDue = hasDue ? rawDueTimestamp - now : 0;
                  const isDueSoon = !isDelivered && hasDue && timeUntilDue > 0 && timeUntilDue <= 20 * 60 * 1000;
                  const isOverdue = !isDelivered && hasDue && timeUntilDue <= 0;

                  const relDetails = hasDue ? getRelativeDayDetails(rawDueTimestamp, appLanguage) : null;

                  const barColor = getOrderCardAccent(item.state?.customerJenis, item.state?.customerAddOn, item.state?.urgency);

                  return (
                    <div
                      key={uniqueItemKey}
                      onClick={() => loadOrder(item)}
                      className={`bg-surface border relative overflow-hidden ${
                        isDelivered
                          ? 'border-blue-100 bg-blue-50/5 hover:border-blue-200'
                          : isDueSoon
                          ? 'border-red-200 bg-red-50/5 hover:border-red-300'
                          : isOverdue
                          ? 'border-amber-200 bg-amber-50/5 hover:border-amber-300/80'
                          : 'border-gray-200/60 hover:border-gray-300 shadow-sm'
                      } rounded-xl p-2.5 flex flex-col space-y-1 hover:bg-gray-50/65 cursor-pointer active:scale-[0.995] transition-all duration-200`}
                    >
                      {/* Left Accent Bar */}
                      <div className={`absolute left-0 top-0 bottom-0 w-1 rounded-r ${barColor}`} />

                      <div className="pl-1.5">
                        <div className="flex justify-between items-start border-b border-gray-100/60 pb-1">
                          <div className="flex-1">
                            <div className="flex flex-wrap items-center gap-1 mb-0.5">
                              <div
                                className={`flex items-center ${
                                  isDelivered
                                    ? 'text-blue-500 font-bold'
                                    : isDueSoon
                                    ? 'text-rose-600 font-bold'
                                    : isOverdue
                                    ? 'text-amber-600 font-bold'
                                    : 'text-primary/75 font-semibold'
                                } text-[10px] sm:text-[10.5px] uppercase tracking-wider`}
                              >
                                {isDelivered ? (
                                  <Check className="w-3 h-3 mr-1 text-blue-500" />
                                ) : isDueSoon ? (
                                  <Bell className="w-3 h-3 mr-1 text-rose-500 animate-pulse" />
                                ) : (
                                  <Calendar className="w-3 h-3 mr-1" />
                                )}

                                {item.state?.customerDue || formattedDueDate}

                                {isDueSoon && (
                                  <span className="ml-1 text-rose-600 lowercase font-bold">
                                    ({Math.ceil(timeUntilDue / 60000)}m)
                                  </span>
                                )}

                                {isDelivered && (
                                  <span className="ml-1 text-blue-500 lowercase">
                                    ({appLanguage === 'ms' ? 'Dihantar' : 'Delivered'})
                                  </span>
                                )}
                              </div>

                              {relDetails && (
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black tracking-wider ${relDetails.className}`}>
                                  {relDetails.text}
                                </span>
                              )}
                            </div>

                            <p className="font-bold text-sm sm:text-[13.5px] leading-tight text-[#111827]">
                              {getOrderDisplayLabel(item.state)}
                              {item.state?.customerName
                                ? ` - ${formatCustomerName(item.state.customerName)}`
                                : ''}
                            </p>
                          </div>

                        <div className="flex items-center space-x-1.5 shrink-0 ml-1.5 cursor-default" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const localOnly = item.state?.syncStatus === 'saved_locally';
                              setConfirmAction({
                                title: localOnly
                                  ? (appLanguage === 'ms' ? 'Padam daripada peranti ini?' : 'Delete from this device?')
                                  : (appLanguage === 'ms' ? 'Padam Rekod?' : 'Delete Record?'),
                                message: localOnly
                                  ? (appLanguage === 'ms'
                                    ? 'Salinan pada peranti ini akan dipadam secara kekal. Google Sheet tidak akan diubah.'
                                    : 'This permanently removes the copy on this device. Google Sheets will not be changed.')
                                  : (appLanguage === 'ms'
                                    ? 'Adakah anda pasti mahu memadam rekod ini? Ia juga akan dipadamkan daripada Google Sheet anda.'
                                    : 'Are you sure you want to delete this record? It will also be deleted from your Google Sheet.'),
                                onConfirm: async () => {
                                  setConfirmAction(null);
                                  const changedMessage = appLanguage === 'ms'
                                    ? 'Status tempahan sudah berubah. Semak tempahan dan cuba lagi.'
                                    : 'The order status changed. Check the order and try again.';
                                  if (localOnly) {
                                    const result = deleteLocalOrderFromHistory(item.id);
                                    if (result !== 'removed') {
                                      setAlertMsg({
                                        type: 'error',
                                        message: result === 'pending'
                                          ? (appLanguage === 'ms'
                                            ? 'Tempahan ini sedang menunggu penyelarasan. Semak statusnya sebelum memadam.'
                                            : 'This order is queued to sync. Check its status before deleting.')
                                          : changedMessage,
                                      });
                                    }
                                    return;
                                  }
                                  const current = historyRef.current.find(order => order.id === item.id);
                                  if (!current || current.state?.isDeleted || current.state?.syncStatus === 'saved_locally') {
                                    setAlertMsg({ type: 'error', message: changedMessage });
                                    return;
                                  }
                                  try {
                                    await deleteSavedOrderFromCloud(current, state.spreadsheetId);
                                    deleteOrderFromHistory(current.id);
                                    handleGlobalSyncRef.current?.(true);
                                  } catch (error) {
                                    setAlertMsg({
                                      type: 'error',
                                      message: error instanceof Error ? error.message : 'The order could not be deleted.',
                                    });
                                  }
                                }
                              });
                            }}
                            className="relative z-20 flex h-9 w-9 items-center justify-center rounded-lg text-subtext hover:bg-red-100 hover:text-red-600 active:scale-95 transition-all"
                            title={appLanguage === 'ms' ? 'Padam' : 'Delete'}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs mt-1 leading-normal">
                        <div className="w-full flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          {[
                            (() => {
                              const pVal = extractPendapatanValue(item);
                              return pVal > 0 ? (
                                <span key="price" className="font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-1.5 py-0.5 rounded text-[10.5px]">
                                  RM {pVal.toFixed(2)}
                                </span>
                              ) : null;
                            })(),
                            (item.state?.mainType === 'Resume' && !item.state?.isEditMode && !isEditOrderValue(item.state?.customerOrder) && item.state?.template) ? (
                              <span key="template" className="font-medium text-text">{item.state.template}</span>
                            ) : null,
                            item.state?.customerBahasa ? (
                              <span key="bahasa" className="font-medium text-text">{item.state.customerBahasa}</span>
                            ) : null,
                            item.state?.customerJenis ? (() => {
                              const val = String(item.state.customerJenis).toLowerCase().trim();
                              if (val === 'resume bajet' || hasResumeBudgetMarker(item.state.customerAddOn)) return <span key="jenis" className="text-violet-700 dark:text-violet-300 font-bold">{RESUME_BUDGET_LABEL}</span>;
                              let bColor = "text-gray-500 font-medium";
                              let displayVal = item.state.customerJenis;
                              if (val.includes('super')) { bColor = "text-super font-bold"; displayVal = "Super Urgent"; }
                              else if (val.includes('semi')) { bColor = "text-semi font-bold"; displayVal = "Semi Urgent"; }
                              else if (val.includes('normal') || val.includes('tak') || val.includes('not') || val.includes('tidak')) { bColor = "text-noturgent font-bold"; displayVal = appLanguage === 'ms' ? "Tak Urgent" : "Not Urgent"; }
                              else if (val.includes('urgent')) { bColor = "text-urgent font-bold"; displayVal = "Urgent"; }
                              return <span key="jenis" className={bColor}>{displayVal}</span>;
                            })() : null
                          ].filter(Boolean).map((part, index, array) => (
                            <React.Fragment key={index}>
                              {part}
                              {index < array.length - 1 && <span className="text-gray-300 font-bold mx-0.5">•</span>}
                            </React.Fragment>
                          ))}
                        </div>

                        {item.state?.customerAddOn && (
                          <div className="w-full">
                            <span className="text-subtext">
                              {appLanguage === 'ms' ? 'Tambahan' : 'Add-ons'}:
                            </span>{' '}
                            <span className="font-medium text-text">{item.state.customerAddOn}</span>
                          </div>
                        )}

                        {item.state?.customerPhone && (
                          <div className="w-full flex items-center space-x-1.5 mt-0.5">
                            <span className="text-subtext">
                              {(() => {
                                const p = parsePhoneAndUsername(item.state.customerPhone);
                                if (p.phone && p.username) return appLanguage === 'ms' ? 'Tel / WA' : 'Phone / WA';
                                if (p.username) return 'WA';
                                return appLanguage === 'ms' ? 'Tel' : 'Phone';
                              })()}:
                            </span>{' '}
                            <a
                              href={getWhatsAppLink(item.state.customerPhone)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="font-semibold text-blue-600 hover:underline hover:text-blue-700 bg-blue-50/50 px-1.5 py-0 rounded flex items-center space-x-1 inline-flex text-[10px]"
                              title={appLanguage === 'ms' ? 'Hubungi di WhatsApp' : 'Contact on WhatsApp'}
                            >
                              <Phone className="w-2.5 h-2.5 text-blue-500 shrink-0" />
                              <span className="select-all font-mono">
                              {formatDisplayPhone(String(item.state.customerPhone))}
                            </span>
                            </a>
                          </div>
                        )}


                        {(cardLink || item.state?.orderId) && (
                          <div className="flex w-full items-start justify-between gap-2">
                            {cardLink ? <OrderCardDocuments value={cardLink} /> : (
                              <span className="self-center text-xs text-subtext">{appLanguage === 'ms' ? 'Tiada pautan' : 'No links yet'}</span>
                            )}
                            {item.state?.orderId && (
                              <button type="button" onClick={(e) => handleSyncLink(e, item)} disabled={syncingId === item.id}
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-subtext hover:bg-background hover:text-primary disabled:opacity-50"
                                aria-label={appLanguage === 'ms' ? 'Segerakkan pautan' : 'Sync links'}
                                title={appLanguage === 'ms' ? 'Segerakkan pautan' : 'Sync links'}>
                                <RefreshCcw className={cn('h-4 w-4', syncingId === item.id && 'animate-spin text-primary')} />
                              </button>
                            )}
                          </div>
                        )}

                        <div className="w-full pt-1.5 mt-1 border-t border-gray-100/65 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={(e) => handleDeliveredToggle(e, item, isDelivered)}
                            className={`px-2 py-1 text-[10px] font-bold rounded-md flex items-center hover:scale-[1.02] active:scale-95 transition-all duration-200 shadow-xs ${
                              isDelivered
                                ? 'bg-blue-50 text-blue-600 border border-blue-200/60 hover:bg-blue-100'
                                : 'bg-white text-gray-400 border border-gray-150 hover:bg-gray-50 hover:text-gray-600'
                            }`}
                          >
                            <Check
                              className={`w-3 h-3 mr-1 ${
                                isDelivered ? 'text-blue-500' : 'text-gray-400'
                              }`}
                            />
                            {appLanguage === 'ms'
                              ? isDelivered
                                ? 'Dihantar'
                                : 'Belum Dihantar'
                              : isDelivered
                              ? 'Delivered'
                              : 'Not Delivered'}
                          </button>


                          {item.state.syncStatus === 'synced' && (
                            <span title={(appLanguage === 'ms' ? 'Disunting: ' : 'Edited: ') + formattedLastEditedDate}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              <Check className="h-3 w-3" /> {appLanguage === 'ms' ? 'Disegerakkan' : 'Synced'}
                            </span>
                          )}
                        </div>

                        {item.state.syncStatus && item.state.syncStatus !== 'synced' && (
                          <div className="w-full pt-2 mt-1.5 border-t border-dashed border-gray-100/80 flex items-start justify-between bg-gray-50/50 -mx-3 -mb-3 px-3 py-2 rounded-b-xl">
                            <div className="text-[9.5px] flex items-center">
                              {item.state.syncStatus === 'saved_locally' && <span className="text-gray-500 font-medium">Saved locally</span>}
                              {item.state.syncStatus === 'queued' && <span className="font-semibold text-amber-700">{appLanguage === 'ms' ? 'Menunggu sync' : 'Queued to sync'}</span>}
                              {item.state.syncStatus === 'syncing' && <span className="text-blue-500 font-semibold animate-pulse flex items-center"><RefreshCcw className="w-2.5 h-2.5 mr-1 animate-spin" /> Syncing…</span>}
                              {item.state.syncStatus === 'sent_unverified' && (
  <span className="text-amber-600 font-semibold flex items-center">
    <AlertCircle className="w-2.5 h-2.5 mr-1" />
    Sent — awaiting verification
  </span>
)}
                              {item.state.syncStatus === 'failed' && (
                                <button 
                                  type="button"
                                  className="text-red-600 font-bold hover:underline flex items-center active:scale-95 transition-transform"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const queuedIds = getPendingOfflineQueueOrderIds();
                                    const ids = [item.id, item.state?.orderId, item.state?.historyId, ...(item.state?.previousOrderIds || [])];
                                    if (ids.some(id => queuedIds.has(String(id || '').trim()))) {
                                      void syncOfflineQueue();
                                    } else if (item.state?.syncOrderWritePending) {
                                      loadOrder(item);
                                    } else {
                                      handleDeliveredToggle(e, item, isDelivered, true);
                                    }
                                  }}
                                >
                                  <AlertCircle className="w-2.5 h-2.5 mr-1" /> Sync failed — tap to retry
                                </button>
                              )}
                            </div>
                            {(item.state.syncLastSuccess || item.state.syncFailCount) && (
                              <div className="text-[8.5px] text-gray-400 text-right leading-tight">
                                {item.state.syncLastSuccess && <div>Last sync: <span className="font-medium text-gray-500">{new Date(item.state.syncLastSuccess).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>}
                                {!!item.state.syncFailCount && item.state.syncFailCount > 0 && <div className="text-red-400 font-medium mt-0.5">Failed attempts: {item.state.syncFailCount}</div>}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>
    )}
  </div>
)}

{activeTab === 'drafts' && (
      <div className="space-y-4">
        <div className="mb-1">
          <div className="bg-blue-50/50 p-3 rounded-2xl border border-blue-100/50">
            <p className="text-xs text-blue-700 leading-relaxed font-medium">
              {appLanguage === 'ms' 
                ? 'Draf disimpan secara tempatan sahaja dan tidak dihantar ke Google Sheets. Tekan draf untuk memuatkan semula borang.' 
                : 'Drafts are saved locally only and are not sent to Google Sheets. Tap a draft to reload the form.'}
            </p>
          </div>
        </div>

        {filteredDrafts.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-subtext space-y-4">
            <Save className="w-16 h-16 opacity-30" />
            <p className="font-bold">
              {appLanguage === 'ms' ? 'Tiada draf dijumpai' : 'No drafts found'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredDrafts.map((draft, idx) => {
              const date = new Date(draft.timestamp);
              const formattedDate = date.toLocaleString(appLanguage === 'ms' ? 'ms-MY' : 'en-US', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit'
              });

              return (
                <div
                  key={`${String(draft.id || 'draft').trim() || 'draft'}-${idx}`}
                  onClick={() => loadDraft(draft)}
                  className="bg-surface border border-gray-200/60 rounded-xl p-3 flex flex-col space-y-2 hover:border-blue-300 hover:bg-blue-50/5 cursor-pointer active:scale-[0.995] transition-all shadow-sm"
                >
                  <div className="flex justify-between items-start">
                    <div className="flex-1">
                      <h4 className="font-bold text-sm text-text truncate">
                        {draft.state.customerName || (appLanguage === 'ms' ? 'Tanpa Nama' : 'Untitled')}
                      </h4>
                      <p className="text-xs text-subtext font-medium">
                        {getOrderDisplayLabel(draft.state)} • {formattedDate}
                      </p>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmAction({
                          title: appLanguage === 'ms' ? 'Padam Draf?' : 'Delete Draft?',
                          message: appLanguage === 'ms' 
                            ? 'Adakah anda pasti mahu memadam draf ini?' 
                            : 'Are you sure you want to delete this draft?',
                          onConfirm: () => {
                            deleteDraft(draft.id);
                            setConfirmAction(null);
                          }
                        });
                      }}
                      className="w-9 h-9 flex items-center justify-center text-red-500 hover:bg-red-50 rounded-full transition-all active:scale-90"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-gray-100">
                    {draft.state.customerOrder && (
                      <span className="text-[10px] bg-gray-100 text-subtext px-1.5 py-0.5 rounded font-bold">
                        {draft.state.customerOrder}
                      </span>
                    )}
                    {draft.state.customerJenis && (
                      <span className="text-[10px] bg-gray-100 text-subtext px-1.5 py-0.5 rounded font-bold">
                        {draft.state.customerJenis}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    )}

    {activeTab === 'local' && (!isOrderSearch || searchError) && (
      <div className="space-y-2 mt-3">
        {/* Pautan & Tetapan Database (3 Tahun) */}
        <div className="bg-surface border border-gray-100 rounded-xl shadow-sm overflow-hidden transition-all duration-200">
          <button
            type="button"
            onClick={() => setShowDbSettings(!showDbSettings)}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-text hover:bg-gray-50/50 transition-colors"
            id="btn-db-settings-toggle"
          >
            <div className="flex items-center space-x-2">
              <Settings className="w-4 h-4 text-primary" />
              <span>{appLanguage === 'ms' ? 'Pautan & Tetapan Database Tahunan' : 'Annual Database Connection & Settings'}</span>
            </div>
            {showDbSettings ? (
              <ChevronUp className="w-4 h-4 text-subtext/70" />
            ) : (
              <ChevronDown className="w-4 h-4 text-subtext/70" />
            )}
          </button>

          {showDbSettings && (
            <div className="p-4 border-t border-gray-100 bg-gray-50/30 space-y-4 animate-in slide-in-from-top-1 duration-150">
              <div className="bg-blue-50/50 p-2.5 rounded-lg border border-blue-100 text-xs text-blue-800 leading-relaxed">
                {appLanguage === 'ms' 
                  ? 'Konfigurasikan Spreadsheet ID bagi setiap tahun. Anda boleh memasukkan pautan Google Sheet penuh (URL) atau ID terus.'
                  : 'Configure the Spreadsheet ID for each year. You can paste the full Google Sheet Link (URL) or directly the Spreadsheet ID.'}
              </div>

              {/* Authenticated Account Status for Cloud Proxy & Reminders */}
              <div className="p-3 bg-white rounded-lg border border-gray-100 shadow-sm flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-black uppercase tracking-wider text-primary block">
                    {appLanguage === 'ms' ? 'Pengesahan Akaun (Cloud Proxy):' : 'Account Authentication (Cloud Proxy):'}
                  </span>
                  <span className="text-[11px] text-subtext truncate block">
                    {firebaseUser
                      ? `${firebaseUser.email || firebaseUser.displayName || 'Signed In'}`
                      : appLanguage === 'ms'
                        ? 'Log masuk Google diperlukan untuk proxy awan & segerak peringatan.'
                        : 'Google sign-in is required for the backend proxy & reminder sync.'}
                  </span>
                </div>
                {!firebaseUser && (
                  <button
                    type="button"
                    disabled={isSigningInGoogle}
                    onClick={async () => {
                      try {
                        setIsSigningInGoogle(true);
                        await signInWithFirebaseGoogle();
                      } catch (err: any) {
                        setAlertMsg({
                          type: 'error',
                          message: err?.message || 'Google Sign-In failed',
                        });
                      } finally {
                        setIsSigningInGoogle(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-primary text-white font-bold text-[11px] shrink-0 active:scale-95 transition-all disabled:opacity-50"
                  >
                    {isSigningInGoogle ? '...' : appLanguage === 'ms' ? 'Log Masuk' : 'Sign In'}
                  </button>
                )}
              </div>

              {/* Web App Script URL block shared for all */}
              <div className="p-3 bg-white rounded-lg border border-gray-100 shadow-sm space-y-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-primary block">
                      {appLanguage === 'ms' ? 'Pautan Web App Apps Script (Kongsi Untuk Semua):' : 'Global Web App Apps Script URL (Shared for All):'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSetupHelper(true)}
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:text-blue-700 hover:underline shrink-0"
                    >
                      <Code className="w-3 h-3" />
                      <span>{appLanguage === 'ms' ? 'Kod & Panduan Apps Script' : 'Apps Script Code & Setup'}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    className="w-full text-xs bg-gray-50 font-mono rounded px-2.5 py-1.5 border border-gray-200 outline-none text-text focus:bg-white"
                    value={globalScriptUrl}
                    onChange={(e) => setGlobalScriptUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-primary block">
                      {appLanguage === 'ms' ? 'Kunci Rahsia Apps Script (APPS_SCRIPT_SECRET):' : 'Apps Script Shared Secret (APPS_SCRIPT_SECRET):'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSecretValue(!showSecretValue)}
                      className="text-[10px] font-bold text-subtext hover:text-text"
                    >
                      {showSecretValue ? (appLanguage === 'ms' ? 'Sembunyi' : 'Hide') : (appLanguage === 'ms' ? 'Papar' : 'Show')}
                    </button>
                  </div>
                  <input
                    type={showSecretValue ? 'text' : 'password'}
                    className="w-full text-xs bg-gray-50 font-mono rounded px-2.5 py-1.5 border border-gray-200 outline-none text-text focus:bg-white"
                    value={scriptSecret}
                    onChange={(e) => setScriptSecret(e.target.value)}
                    placeholder={appLanguage === 'ms' ? 'Masukkan kunci rahsia dari Script Properties...' : 'Enter shared secret from Script Properties...'}
                    autoComplete="off"
                  />
                </div>
              </div>

              <div className="space-y-4">
                {annualSheets.map((sheet, index) => (
                  <div key={index} className="p-3 bg-white rounded-lg border border-gray-100 shadow-sm space-y-2.5 relative">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <label className="text-[10px] font-black uppercase tracking-wider text-primary shrink-0">
                          {appLanguage === 'ms' ? 'Tahun:' : 'Year:'}
                        </label>
                        <input
                          type="text"
                          value={sheet.year}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAnnualSheets(prev => prev.map((s, idx) => idx === index ? { ...s, year: val } : s));
                          }}
                          className="bg-gray-50 px-2 py-0.5 rounded text-[10px] font-bold text-text border border-gray-200 max-w-[80px] outline-none text-left"
                          placeholder="e.g. 2024"
                        />
                      </div>
                      {annualSheets.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmAction({
                              title: appLanguage === 'ms' ? 'Padam Konfigurasi?' : 'Delete Configuration?',
                              message: appLanguage === 'ms' 
                                ? `Anda pasti mahu memadam konfigurasi tahun ${sheet.year}?` 
                                : `Are you sure you want to delete year ${sheet.year} configuration?`,
                              onConfirm: () => {
                                setAnnualSheets(prev => prev.filter((_, idx) => idx !== index));
                                setConfirmAction(null);
                              }
                            });
                          }}
                          className="w-8 h-8 flex items-center justify-center hover:bg-red-50 text-red-500 rounded-full transition-all active:scale-90"
                          title={appLanguage === 'ms' ? 'Hapus' : 'Delete'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-subtext font-medium block">
                        {appLanguage === 'ms' ? 'Pautan / ID Google Sheet:' : 'Google Sheet URL / Spreadsheet ID:'}
                      </span>
                      <div className="relative">
                        <input
                          type="text"
                          value={sheet.spreadsheetId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAnnualSheets(prev => prev.map((s, idx) => idx === index ? { ...s, spreadsheetId: val } : s));
                          }}
                          placeholder={appLanguage === 'ms' ? 'Salin pautan Google Sheet di sini...' : 'Paste Google Sheet Link here...'}
                          className="w-full text-xs bg-gray-50 font-mono rounded px-2.5 py-1.5 border border-gray-200 outline-none text-text focus:bg-white"
                        />
                        {sheet.spreadsheetId && (
                          <div className="flex items-center justify-between gap-2 mt-1">
                            <span className="text-[10px] text-green-600 font-semibold truncate">
                              ✓ ID: {extractSheetIdUtil(sheet.spreadsheetId) || 'URL valid'}
                            </span>
                            {getSpreadsheetUrl(sheet.spreadsheetId) && (
                              <a
                                href={getSpreadsheetUrl(sheet.spreadsheetId)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-primary hover:underline shrink-0"
                              >
                                <span>{appLanguage === 'ms' ? 'Buka Google Sheet' : 'Open Google Sheet'}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-subtext font-medium block">
                        {appLanguage === 'ms' ? 'URL Apps Script Khusus Tahun Ini (Pilihan - jika berbeza):' : 'Year-Specific Apps Script URL (Optional - if different):'}
                      </span>
                      <input
                        type="text"
                        value={sheet.scriptUrl}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAnnualSheets(prev => prev.map((s, idx) => idx === index ? { ...s, scriptUrl: val } : s));
                        }}
                        placeholder={appLanguage === 'ms' ? 'Kosongkan untuk guna URL global di atas...' : 'Leave blank to use Global Web App URL above...'}
                        className="w-full text-xs bg-gray-50 font-mono rounded px-2.5 py-1.5 border border-gray-200 outline-none text-text focus:bg-white"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAnnualSheets(prev => mergeMissingDefaultYears(prev));
                  }}
                  className="flex-1 py-2.5 px-3 border border-blue-200 hover:border-blue-400 text-blue-700 font-bold rounded-xl flex items-center justify-center space-x-1.5 text-xs active:scale-[0.98] transition-all bg-blue-50/60"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{appLanguage === 'ms' ? 'Lengkapkan Slot 2024–2026' : 'Restore 2024–2026 Year Slots'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAnnualSheets(prev => [...prev, { year: '', spreadsheetId: '', scriptUrl: '' }]);
                  }}
                  className="flex-1 py-2.5 px-3 border border-dashed border-gray-300 hover:border-blue-400 hover:text-blue-600 text-subtext font-bold rounded-xl flex items-center justify-center space-x-1.5 text-xs active:scale-[0.98] transition-all bg-white"
                >
                  <span className="text-base font-normal">+</span>
                  <span>{appLanguage === 'ms' ? 'Tambah Tahun Baru' : 'Add New Year'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={async () => {
                  safeSetLocalStorageJSON('db_annual_sheets', annualSheets);
                  persistGlobalScriptUrl(globalScriptUrl);
                  persistScriptSecret(scriptSecret);
                  window.dispatchEvent(new CustomEvent('sheet-configs-updated'));

                  const firstActive = annualSheets.find(s => s.spreadsheetId !== '');
                  if (firstActive) {
                    updateOrderHistoryState({ spreadsheetId: extractSheetIdUtil(firstActive.spreadsheetId) });
                  }

                  const synced = await syncSheetConfigsToServer(annualSheets, globalScriptUrl);
                  setAlertMsg(synced
                    ? {
                        type: 'success',
                        message: appLanguage === 'ms'
                          ? 'Konfigurasi pautan database berjaya disimpan dan disegerakkan.'
                          : 'Database settings saved and synced across devices.'
                      }
                    : {
                        type: 'error',
                        message: appLanguage === 'ms'
                          ? 'Tetapan disimpan pada peranti ini sahaja. Log masuk Google dan cuba simpan semula untuk penyegerakan.'
                          : 'Settings were saved on this device only. Sign in with Google and save again to sync across devices.'
                      });
                  setShowDbSettings(false);
                  handleGlobalSync(true);
                }}
                className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center justify-center space-x-1 text-xs active:scale-95 transition-all shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{appLanguage === 'ms' ? 'Simpan Tetapan' : 'Save Connection Settings'}</span>
              </button>
            </div>
          )}
        </div>

      </div>
    )}

    {isOrderSearch && (
      <div aria-label={appLanguage === 'ms' ? 'Hasil carian tempahan' : 'Order search results'} className="space-y-2">
        {searchError && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{searchError}</p>}
        {isSearching && (
          <p role="status" className="flex items-center gap-2 px-2 text-xs text-subtext">
            <RefreshCcw className="h-3.5 w-3.5 animate-spin text-primary" />
            {appLanguage === 'ms' ? 'Menyemak Order List…' : 'Checking the Order Lists…'}
          </p>
        )}
        {matchingCloudOrders.length > 0 && (
          <div className="space-y-2">
            {matchingCloudOrders.map((item, idx) => {

              const isDelivered = !!item.isDelivered;
              const orderId = item.orderId || item.generatedId || `SYNC-TMP-${idx}`;
              const sheetOrderId = String(item.orderId || '').trim();
              const repeatedId = !!sheetOrderId && remoteResults.some((other, otherIndex) =>
                otherIndex !== idx && other.spreadsheetId === item.spreadsheetId &&
                String(other.orderId || '').trim() === sheetOrderId
              );
              const deleteTitle = !sheetOrderId
                ? (appLanguage === 'ms' ? 'Tiada ID tempahan' : 'No order ID')
                : repeatedId
                  ? (appLanguage === 'ms' ? 'ID tempahan berulang' : 'Duplicate order ID')
                  : (appLanguage === 'ms' ? 'Padam tempahan' : 'Delete order');

              return (
                <div
                  key={orderId + '-' + idx}
                  onClick={item.archiveReadOnly ? undefined : () => handleLoadRemoteOrder(item)}
                  className={`bg-surface border relative overflow-hidden ${
                    isDelivered
                      ? 'border-blue-100 bg-blue-50/5 hover:border-blue-200'
                      : 'border-gray-200/60 hover:border-gray-300 shadow-sm'
                  } rounded-xl p-2.5 flex flex-col space-y-1 transition-all duration-200 ${item.archiveReadOnly ? '' : 'hover:bg-gray-50/65 cursor-pointer active:scale-[0.995]'}`}
                >
                  {/* Left Accent Bar */}
                  <div className={`absolute left-0 top-0 bottom-0 w-1 rounded-r ${getOrderCardAccent(item.jenis, item.addon)}`} />

                  <div className="pl-1.5">
                    <div className="flex justify-between items-start border-b border-gray-100/60 pb-1">
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-1 mb-0.5">
                          <div
                            className={`flex items-center ${
                              isDelivered
                                ? 'text-blue-500 font-bold'
                                : 'text-primary/75 font-semibold'
                            } text-[10px] sm:text-[10.5px] uppercase tracking-wider`}
                          >
                            {isDelivered ? (
                              <Check className="w-3 h-3 mr-1 text-blue-500" />
                            ) : (
                              <Calendar className="w-3 h-3 mr-1" />
                            )}
                            {item.due || (appLanguage === 'ms' ? 'Tiada Tarikh' : 'No Date')}

                            {isDelivered && (
                              <span className="ml-1 text-blue-500 lowercase">
                                ({appLanguage === 'ms' ? 'Dihantar' : 'Delivered'})
                              </span>
                            )}
                          </div>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black tracking-wider bg-purple-100 text-purple-700">
                            <Database className="w-2.5 h-2.5 inline mr-0.5" />
                            {item.sheetName || 'Google Sheet'}
                          </span>
                        </div>

                        <p className="font-bold text-sm sm:text-[13.5px] leading-tight text-[#111827]">
                          {item.order || 'Pesanan'}
                          {item.name ? ` - ${formatCustomerName(item.name)}` : ''}
                        </p>
                      </div>
                      {!item.archiveReadOnly && (
                      <div onClick={e => e.stopPropagation()} title={deleteTitle} className="shrink-0">
                        <button
                          type="button"
                          disabled={!sheetOrderId || repeatedId}
                          aria-label={deleteTitle}
                          className="grid h-9 w-9 place-items-center rounded-full text-red-600 hover:bg-red-50 disabled:opacity-40"
                          onClick={e => {
                            e.stopPropagation();
                            setConfirmAction({
                              title: appLanguage === 'ms' ? 'Padam Tempahan?' : 'Delete Order?',
                              message: appLanguage === 'ms'
                                ? `Padam tempahan ${sheetOrderId} untuk ${item.name || 'pelanggan ini'} daripada senarai dan Google Sheet?`
                                : `Delete order ${sheetOrderId} for ${item.name || 'this customer'} from the list and Google Sheet?`,
                              onConfirm: async () => {
                                try {
                                  await deleteSavedOrderFromCloud({
                                    id: sheetOrderId,
                                    state: { orderId: sheetOrderId, spreadsheetId: item.spreadsheetId, scriptUrl: item.scriptUrl },
                                  }, state.spreadsheetId);
                                  deleteOrderFromHistory(sheetOrderId);
                                  setRemoteResults(results => results.filter(row =>
                                    String(row.orderId || '').trim() !== sheetOrderId ||
                                    row.spreadsheetId !== item.spreadsheetId
                                  ));
                                } catch (error) {
                                  setSearchError(error instanceof Error ? error.message : (appLanguage === 'ms' ? 'Tempahan tidak dapat dipadamkan.' : 'The order could not be deleted.'));
                                } finally {
                                  setConfirmAction(null);
                                }
                              },
                            });
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs mt-1 leading-normal">
                      <div className="w-full flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        {[
                          item.template ? (
                            <span key="template" className="font-medium text-[#374151]">{item.template}</span>
                          ) : null,
                          item.bahasa ? (
                            <span key="bahasa" className="font-medium text-[#374151]">{item.bahasa}</span>
                          ) : null,
                          item.jenis ? (() => {
                            if (resumeTier(item.jenis) === 'bajet' || hasResumeBudgetMarker(item.addon)) return <span key="jenis" className="text-violet-700 dark:text-violet-300 font-bold">{RESUME_BUDGET_LABEL}</span>;
                            const val = String(item.jenis).toLowerCase();
                            let bColor = "text-gray-500 font-medium";
                            let displayVal = item.jenis;
                            if (val.includes('super')) { bColor = "text-super font-bold"; displayVal = "Super Urgent"; }
                            else if (val.includes('semi')) { bColor = "text-semi font-bold"; displayVal = "Semi Urgent"; }
                            else if (val.includes('normal') || val.includes('tak') || val.includes('not') || val.includes('tidak')) { bColor = "text-noturgent font-bold"; displayVal = appLanguage === 'ms' ? "Tak Urgent" : "Not Urgent"; }
                            else if (val.includes('urgent')) { bColor = "text-urgent font-bold"; displayVal = "Urgent"; }
                            return <span key="jenis" className={bColor}>{displayVal}</span>;
                          })() : null
                        ].filter(Boolean).map((part, index, array) => (
                          <React.Fragment key={index}>
                            {part}
                            {index < array.length - 1 && <span className="text-gray-300 font-bold mx-0.5">•</span>}
                          </React.Fragment>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col gap-0.5 mt-1 text-[11.5px] text-subtext leading-snug">
                      {item.addon && (
                        <div className="truncate">
                          <span className="font-semibold text-gray-500">{(appLanguage === 'ms' ? 'Tambahan: ' : 'Add On: ')}</span>
                          <span className="text-gray-700 font-medium">{item.addon}</span>
                        </div>
                      )}
                      
                      {item.phone && (
                        <div className="flex items-center space-x-1.5 mt-0.5">
                          <span className="font-semibold text-gray-500">
                            {(() => {
                              const p = parsePhoneAndUsername(item.phone);
                              if (p.phone && p.username) return appLanguage === 'ms' ? 'Tel / WA:' : 'Phone / WA:';
                              if (p.username) return 'WA:';
                              return appLanguage === 'ms' ? 'Tel:' : 'Phone:';
                            })()}
                          </span>
                          <a
                            href={getWhatsAppLink(item.phone)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="font-semibold text-blue-600 hover:underline hover:text-blue-700 bg-blue-50/50 px-1.5 py-0 rounded flex items-center space-x-1 inline-flex text-[10px]"
                            title={appLanguage === 'ms' ? 'Hubungi di WhatsApp' : 'Contact on WhatsApp'}
                          >
                            <Phone className="w-2.5 h-2.5 text-blue-500 shrink-0" />
                            <span className="select-all font-mono">
                              {formatDisplayPhone(item.phone)}
                            </span>
                          </a>
                        </div>
                      )}

                      {item.orderId && (
                        <div className="mt-0.5"><span className="font-semibold text-gray-500">ID:</span> <span className="font-mono text-[10.5px] font-semibold text-text/80 bg-gray-55 px-1 rounded">{item.orderId}</span></div>
                      )}

                      {item.link && <OrderCardDocuments value={item.link} />}
                    </div>

                    <div className="w-full pt-1.5 mt-1 border-t border-gray-100/65 flex items-center justify-between">
                      {item.archiveReadOnly ? (
                        <a className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold text-primary"
                          href={getSpreadsheetUrl(item.spreadsheetId)} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="size-3" />
                          {appLanguage === 'ms' ? 'Buka Order List Arkib' : 'Open Archive Order List'}
                        </a>
                      ) : (
                      <button
                        type="button"
                        onClick={(e) => handleRemoteDeliveredToggle(e, idx, item)}
                        className={`px-2 py-1 text-[10px] font-bold rounded-md flex items-center hover:scale-[1.02] active:scale-95 transition-all duration-200 shadow-xs ${
                          isDelivered
                            ? 'bg-blue-50 text-blue-600 border border-blue-200/60 hover:bg-blue-100'
                            : 'bg-white text-gray-400 border border-gray-150 hover:bg-gray-50 hover:text-gray-600'
                        }`}
                      >
                        <Check
                          className={`w-3 h-3 mr-1 ${
                            isDelivered ? 'text-blue-500' : 'text-gray-400'
                          }`}
                        />
                        {appLanguage === 'ms'
                          ? isDelivered
                            ? 'Dihantar'
                            : 'Belum Dihantar'
                          : isDelivered
                          ? 'Delivered'
                          : 'Not Delivered'}
                      </button>
                      )}
                    </div>

                    {item.syncStatus && (
                      <div className="w-full pt-2 mt-1.5 border-t border-dashed border-gray-100/80 flex items-start justify-between bg-gray-50/50 -mx-3 -mb-3 px-3 py-2 rounded-b-xl">
                        <div className="text-[9.5px] flex items-center">
                          {item.syncStatus === 'syncing' && <span className="text-blue-500 font-semibold animate-pulse flex items-center"><RefreshCcw className="w-2.5 h-2.5 mr-1 animate-spin" /> Syncing…</span>}
                          {item.syncStatus === 'sent_unverified' && (
  <span className="text-amber-600 font-semibold flex items-center">
    <AlertCircle className="w-2.5 h-2.5 mr-1" />
    Sent — awaiting verification
  </span>
)}
                          {item.syncStatus === 'synced' && <span className="text-emerald-600 font-bold flex items-center"><Check className="w-2.5 h-2.5 mr-1"/> Synced</span>}
                          {item.syncStatus === 'failed' && (
                            <button 
                              type="button"
                              className="text-red-600 font-bold hover:underline flex items-center active:scale-95 transition-transform"
                              onClick={(e) => handleRemoteDeliveredToggle(e, idx, item, true)}
                            >
                              <AlertCircle className="w-2.5 h-2.5 mr-1" /> Sync failed — tap to retry
                            </button>
                          )}
                        </div>
                        {(item.syncLastSuccess || item.syncFailCount) && (
                          <div className="text-[8.5px] text-gray-400 text-right leading-tight">
                            {item.syncLastSuccess && <div>Last sync: <span className="font-medium text-gray-500">{new Date(item.syncLastSuccess).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>}
                            {!!item.syncFailCount && item.syncFailCount > 0 && <div className="text-red-400 font-medium mt-0.5">Failed attempts: {item.syncFailCount}</div>}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!isSearching && visibleLocalOrders.length === 0 && matchingCloudOrders.length === 0 && (
          <p className="rounded-xl border border-dashed border-gray-200 p-5 text-center text-sm text-subtext">
            {!isOnline
              ? (appLanguage === 'ms' ? 'Tiada pada peranti ini. Sambung internet untuk semak Order List.' : 'No device matches. Go online to check the Order Lists.')
              : (appLanguage === 'ms' ? 'Tiada tempahan yang dijumpai.' : 'No matching orders found.')}
          </p>
        )}
      </div>
    )}

    {activeTab === 'trash' && (
      <div className="space-y-4 mt-2.5">
        {(() => {
          const deletedItems = filteredTrash;
          
          if (deletedItems.length === 0) {
            return (
              <div className="flex flex-col items-center justify-center py-20 text-subtext space-y-4">
                <div className="w-16 h-16 rounded-full bg-rose-50 dark:bg-rose-950/20 flex items-center justify-center text-rose-500/60">
                  <Trash2 className="w-8 h-8 opacity-60" />
                </div>
                <p className="font-bold">
                  {appLanguage === 'ms' ? 'Tong sampah kosong' : 'Trash bin is empty'}
                </p>
                <p className="text-[10px] text-gray-400 text-center max-w-[220px]">
                  {appLanguage === 'ms' 
                    ? 'Rekod yang dipadamkan dari Sejarah akan dipaparkan di sini.' 
                    : 'Deleted records from History will appear here.'}
                </p>
              </div>
            );
          }

          return (
            <div className="space-y-4">
              <div className="flex items-center justify-between bg-rose-50/50 border border-rose-200/50 rounded-2xl p-4">
                <div className="space-y-0.5">
                  <p className="text-xs font-extrabold text-rose-900">
                    {appLanguage === 'ms' ? 'Tong Sampah' : 'Trash Bin'}
                  </p>
                  <p className="text-[10px] text-rose-700/80">
                    {appLanguage === 'ms' 
                      ? `${deletedItems.length} rekod dipadamkan dikesan.` 
                      : `${deletedItems.length} deleted records detected.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmAction({
                      title: appLanguage === 'ms' ? 'Kosongkan Tong Sampah?' : 'Empty Trash Bin?',
                      message: appLanguage === 'ms'
                        ? 'Adakah anda benar-benar ingin memadamkan semua rekod ini secara kekal dari peranti ini?'
                        : 'Are you sure you want to permanently delete all these records from this device?',
                      onConfirm: () => {
                        deletedItems.forEach(item => {
                          permanentlyDeleteOrderFromHistory(item.id);
                        });
                        setConfirmAction(null);
                        setAlertMsg({
                          type: 'success',
                          message: appLanguage === 'ms' 
                            ? 'Tong sampah telah dibersihkan!' 
                            : 'Trash bin emptied successfully!'
                        });
                      }
                    });
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] sm:text-xs font-black transition-all duration-150 active:scale-95 shadow-sm"
                >
                  {appLanguage === 'ms' ? 'Kosongkan' : 'Empty Trash'}
                </button>
              </div>

              <div className="space-y-3">
                {deletedItems.map((item, idx) => {
                  const customerName = item.state?.customerName || item.state?.name || 'Unknown';
                  const dateStr = item.timestamp ? new Date(item.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '';
                  const orderIdHex = String(item.state?.orderId || item.id || '');
                  
                  return (
                    <div
                      key={`${String(item.id || orderIdHex || 'trash').trim() || 'trash'}-${idx}`}
                      className="bg-surface border border-gray-100 dark:border-gray-800/40 rounded-2xl p-4 shadow-sm flex flex-col space-y-3.5 hover:border-gray-200 transition-all duration-150 animate-fade-in"
                    >
                      <div className="flex items-start justify-between">
                        <div className="space-y-1">
                          <div className="flex items-center space-x-2">
                            <span className="text-xs font-black text-text">{formatCustomerName(customerName)}</span>
                            {item.state?.customerJenis && (
                              <span className="px-1.5 py-0.5 text-[8px] bg-gray-100 text-subtext font-bold rounded-md">
                                {item.state.customerJenis}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center text-[9px] text-subtext space-x-2 font-semibold">
                            <span>ID: {orderIdHex.substring(0, 10)}</span>
                            <span>•</span>
                            <span>{dateStr}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex gap-2.5 pt-1.5 border-t border-dashed border-gray-100/60">
                        <button
                          type="button"
                          onClick={() => {
                            restoreOrderFromHistory(item.id);
                            syncOfflineQueue();
                            setAlertMsg({
                              type: 'success',
                              message: appLanguage === 'ms' 
                                ? 'Rekod berjaya dipulihkan!' 
                                : 'Record restored successfully!'
                            });
                          }}
                          className="flex-1 h-9 bg-primary/10 hover:bg-primary/20 text-primary rounded-xl text-[10px] sm:text-xs font-bold transition-all duration-150 active:scale-[0.97] flex items-center justify-center space-x-1"
                        >
                          <RefreshCcw className="w-3 h-3 rotate-180" />
                          <span>{appLanguage === 'ms' ? 'Pulihkan' : 'Restore'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmAction({
                              title: appLanguage === 'ms' ? 'Padam Kekal?' : 'Delete Permanently?',
                              message: appLanguage === 'ms'
                                ? 'Adakah anda mahu memadam rekod ini selamanya dari peranti ini? Tindakan ini tidak boleh diundur.'
                                : 'Do you want to permanently delete this record from this device? This action cannot be undone.',
                              onConfirm: () => {
                                permanentlyDeleteOrderFromHistory(item.id);
                                setConfirmAction(null);
                                setAlertMsg({
                                  type: 'success',
                                  message: appLanguage === 'ms' 
                                    ? 'Rekod dipadam kekal!' 
                                    : 'Record permanently deleted!'
                                });
                              }
                            });
                          }}
                          className="flex-1 h-9 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-[10px] sm:text-xs font-bold transition-all duration-150 active:scale-[0.97] flex items-center justify-center space-x-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{appLanguage === 'ms' ? 'Padam Kekal' : 'Delete Permanently'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>
    )}
  </div>

  {confirmAction && createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={() => setConfirmAction(null)}
      />

      <div className="relative bg-white rounded-3xl p-6 w-full max-w-[320px] shadow-2xl animate-fade-in-up">
        <div className="flex flex-col items-center text-center space-y-4">
          <div className={cn(
            "w-12 h-12 rounded-full flex items-center justify-center mb-2",
            confirmAction.isDestructive !== false 
              ? "bg-red-50 text-red-500 dark:bg-red-950/40 dark:text-red-400" 
              : "bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400"
          )}>
            {confirmAction.isDestructive !== false ? (
              <AlertCircle className="w-6 h-6" />
            ) : (
              <Check className="w-6 h-6" />
            )}
          </div>

          <h3 className="text-lg font-bold text-text">
            {confirmAction.title || (appLanguage === 'ms' ? 'Pasti?' : 'Are you sure?')}
          </h3>

          <p className="text-sm text-subtext pb-4">
            {confirmAction.message}
          </p>

          <div className="flex w-full space-x-3">
            <button
              type="button"
              disabled={isConfirmLoading}
              onClick={() => {
                if (isConfirmLoading) return;
                setConfirmAction(null);
              }}
              className="flex-1 py-3 px-4 rounded-full font-bold text-sm text-text bg-gray-100 hover:bg-gray-200 active:scale-95 transition-all disabled:opacity-50"
            >
              {confirmAction.cancelText || (appLanguage === 'ms' ? 'Batal' : 'Cancel')}
            </button>

            <button
              type="button"
              disabled={isConfirmLoading}
              onClick={async () => {
                if (isConfirmLoading) return;
                try {
                  const result = confirmAction.onConfirm();
                  if (result instanceof Promise) {
                    setIsConfirmLoading(true);
                    await result;
                  }
                } finally {
                  setIsConfirmLoading(false);
                }
              }}
              className={cn(
                "flex-1 py-3 px-4 rounded-full font-bold text-sm text-white transition-all active:scale-95 disabled:opacity-70 flex items-center justify-center shadow-sm",
                confirmAction.isDestructive !== false ? "bg-red-500 hover:bg-red-600" : "bg-blue-600 hover:bg-blue-700"
              )}
            >
              {isConfirmLoading ? (
                <RefreshCcw className="w-4 h-4 animate-spin" />
              ) : (
                confirmAction.confirmText || (appLanguage === 'ms' ? 'Padam' : 'Delete')
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )}

  {alertMsg && createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={() => setAlertMsg(null)}
      />
      <div className="relative bg-white rounded-3xl p-6 w-full max-w-[320px] shadow-2xl animate-fade-in-up">
        <div className="flex flex-col items-center text-center space-y-4">
          <div className={`w-12 h-12 rounded-full flex items-center justify-center mb-2 ${
            alertMsg.type === 'error' ? 'bg-red-100 text-red-500' :
            alertMsg.type === 'success' ? 'bg-green-100 text-green-500' :
            'bg-blue-100 text-blue-500'
          }`}>
            {alertMsg.type === 'success' ? <Check className="w-6 h-6" /> : <AlertCircle className="w-6 h-6" />}
          </div>
          {alertMsg.title && (
            <h3 className="text-lg font-bold text-text">
              {alertMsg.title}
            </h3>
          )}
          <p className="text-sm text-subtext pb-4">
            {alertMsg.message}
          </p>
          <button
            type="button"
            onClick={() => setAlertMsg(null)}
            className="w-full py-3 px-4 rounded-full font-bold text-sm text-white bg-blue-600 hover:bg-blue-700 active:scale-95 transition-all"
          >
            OK
          </button>
        </div>
      </div>
    </div>,
    document.body
  )}

  {syncErrorToast && syncErrorToast.visible && createPortal(
    <div className="fixed left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] sm:bottom-[calc(env(safe-area-inset-bottom)+8.5rem)] z-[100] w-full max-w-sm px-4">
      <div className="bg-red-50 text-red-900 border border-red-200 rounded-2xl p-4 shadow-xl flex gap-3 items-start animate-fade-in-up">
        <AlertCircle className="w-5 h-5 text-red-600 mt-0.5 shrink-0" />
        <div className="flex-1 space-y-1">
          <p className="text-xs font-bold leading-tight">
            {appLanguage === 'ms' ? 'Penyelarasan Gagal' : 'Sync Failed'}
          </p>
          <p className="text-[11px] text-red-700/90 leading-normal line-clamp-2">
            {syncErrorToast.message}
          </p>
          <div className="flex gap-2 pt-1.5 justify-start">
            <button
              type="button"
              onClick={() => {
                setSyncErrorToast(null);
                handleGlobalSync(false);
              }}
              className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-[10px] sm:text-xs active:scale-95 transition-all flex items-center gap-1 shadow-sm"
            >
              <RefreshCcw className="w-3 h-3" />
              {appLanguage === 'ms' ? 'Cuba Lagi' : 'Retry'}
            </button>
            <button
              type="button"
              onClick={() => setSyncErrorToast(null)}
              className="px-3 py-1.5 rounded-lg bg-transparent hover:bg-red-100/50 text-red-700 font-bold text-[10px] sm:text-xs transition-colors"
            >
              {appLanguage === 'ms' ? 'Tutup' : 'Dismiss'}
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSyncErrorToast(null)}
          className="text-red-500 hover:text-red-700 transition-colors p-0.5 rounded-lg hover:bg-red-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>,
    document.body
  )}
  {showSetupHelper && (
    <SetupHelper onClose={() => setShowSetupHelper(false)} appLanguage={appLanguage} />
  )}
</div>
  );
}
