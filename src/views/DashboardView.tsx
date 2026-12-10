import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { useAppContext } from '../AppContext';
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LabelList, CartesianGrid } from 'recharts';
import { RefreshCcw, AlertCircle, Clock, X, ChevronDown, Trash2 } from 'lucide-react';
import { calculateDeadline, generateMessages, parseDateStringToTimestamp, extractPendapatanValue, smartFetchGoogleScript, normalizePhoneDigits, preserveContactUsername, formatPhoneUniversal, parsePhoneAndUsername, isTemporaryOrderId } from '../utils';
import { deleteSavedOrderFromCloud, getAnnualSheets, getGlobalScriptUrl, isValidAppsScriptUrl } from '../utils/cloudConfig';
import { AppState } from '../types';
import { getAnalysisTimestamp as resolveAnalysisTimestamp, malaysiaOrderDay, type AnalysisIncomeByDay } from '../utils/orderRevenue';

const extractId = (input: string) => {
  if (input.includes('docs.google.com/spreadsheets/d/')) {
    const match = input.match(/\/d\/([a-zA-Z0-9-_]+)/);
    return match ? match[1] : input;
  }
  return input.trim();
};

interface SafeResponsiveContainerProps {
  children: React.ReactElement;
}

function SafeResponsiveContainer({ children }: SafeResponsiveContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (!containerRef.current) return;

    const resizeObserver = new ResizeObserver((entries) => {
      if (!entries || entries.length === 0) return;
      
      const { width, height } = entries[0].contentRect;
      
      setDimensions({
        width: Math.max(1, Math.floor(width)),
        height: Math.max(1, Math.floor(height || containerRef.current?.clientHeight || 200)),
      });
    });

    resizeObserver.observe(containerRef.current);

    const initialWidth = containerRef.current.clientWidth;
    const initialHeight = containerRef.current.clientHeight;
    if (initialWidth > 0 && initialHeight > 0) {
      setDimensions({
        width: initialWidth,
        height: initialHeight,
      });
    }

    return () => {
      resizeObserver.disconnect();
    };
  }, []);

  return (
    <div ref={containerRef} className="w-full h-full min-h-[50px] relative" style={{ minWidth: 1, minHeight: 1 }}>
      {dimensions.width > 0 && dimensions.height > 0 ? (
        <ResponsiveContainer width={dimensions.width} height={dimensions.height}>
          {children}
        </ResponsiveContainer>
      ) : (
        <div className="w-full h-full flex items-center justify-center text-xs text-gray-400">
          Loading...
        </div>
      )}
    </div>
  );
}

export function DashboardView({ onIncomeByDayChange }: { onIncomeByDayChange: (income: AnalysisIncomeByDay) => void }) {
  const { appLanguage, pushView, history, deletedOrderIds, state, deleteOrderFromHistory } = useAppContext();
  
  const [filterYear, setFilterYear] = useState<string>(new Date().getFullYear().toString());
  const [filterMonth, setFilterMonth] = useState<string>(String(new Date().getMonth() + 1).padStart(2, '0'));
  
  const [remoteOrders, setRemoteOrders] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [hasSheetData, setHasSheetData] = useState(false);

  const [annualSheets, setAnnualSheets] = useState(() => getAnnualSheets());
  const [globalScriptUrl, setGlobalScriptUrl] = useState(() => getGlobalScriptUrl());

  useEffect(() => {
    const refreshConfigs = () => {
      setAnnualSheets(getAnnualSheets());
      setGlobalScriptUrl(getGlobalScriptUrl());
    };
    window.addEventListener('sheet-configs-updated', refreshConfigs);
    return () => window.removeEventListener('sheet-configs-updated', refreshConfigs);
  }, []);

  const sheetCache = useRef(new Map<string, { orders: any[]; fetchedAt: number }>());
  const inFlight = useRef(new Map<string, Promise<boolean>>());
  const refreshVersion = useRef(0);

  const fetchDashboardOrders = useCallback(async (force = false) => {
    const version = ++refreshVersion.current;
    const sources = new Map<string, { spreadsheetId: string; year: string }>();
    for (const sheet of annualSheets) {
      const spreadsheetId = extractId(sheet.spreadsheetId);
      const scriptUrl = sheet.scriptUrl?.trim() || globalScriptUrl;
      if (!sheet.year || !spreadsheetId || !isValidAppsScriptUrl(scriptUrl)) continue;
      const url = new URL(scriptUrl);
      url.searchParams.set('action', 'get_dashboard_orders');
      url.searchParams.set('spreadsheetId', spreadsheetId);
      // Existing Apps Script deployments can use the requested year to select tabs.
      url.searchParams.set('year', sheet.year);
      if (!sources.has(url.href)) sources.set(url.href, { spreadsheetId, year: sheet.year });
    }

    const publish = () => {
      if (version !== refreshVersion.current) return;
      const seen = new Set<string>();
      const rows = Array.from(sources.keys()).flatMap(key => sheetCache.current.get(key)?.orders || []);
      setHasSheetData(Array.from(sources.keys()).some(key => sheetCache.current.has(key)));
      setRemoteOrders(rows.filter(order => {
        const id = String(order.orderId || '').trim();
        if (!id) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }));
    };

    publish();
    if (!sources.size) {
      setLastUpdated(null);
      setIsLoading(false);
      setError(appLanguage === 'ms'
        ? 'Tiada pautan Google Sheet dikonfigurasikan.'
        : 'No Google Sheet connection is configured.');
      return;
    }

    const refresh = Array.from(sources).filter(([key]) => {
      const cached = sheetCache.current.get(key);
      return force || !cached || Date.now() - cached.fetchedAt >= 60_000;
    });
    if (!refresh.length) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    let lastErrorDetail = '';
    const results = await Promise.all(refresh.map(async ([key, source]) => {
      let request = inFlight.current.get(key);
      if (!request) {
        request = (async () => {
          try {
            const data = await smartFetchGoogleScript(new URL(key));
            if (data?.status !== 'success' || !Array.isArray(data.orders)) {
              if (data?.message) lastErrorDetail = String(data.message);
              return false;
            }
            const seenIds = new Set<string>();
            const repeatedIds = new Set<string>();
            for (const order of data.orders) {
              const id = String(order.orderId || '').trim();
              if (!id) continue;
              if (seenIds.has(id)) repeatedIds.add(id);
              seenIds.add(id);
            }
            sheetCache.current.set(key, {
              orders: data.orders.map((order: any) => ({
                ...order,
                duplicateOrderId: repeatedIds.has(String(order.orderId || '').trim()),
                sheetAmount: order.bayaran ?? order.price,
                spreadsheetId: source.spreadsheetId,
                sourceSheetYear: source.year,
              })),
              fetchedAt: Date.now(),
            });
            return true;
          } catch (err: any) {
            if (err?.message) lastErrorDetail = String(err.message);
            return false;
          } finally {
            inFlight.current.delete(key);
          }
        })();
        inFlight.current.set(key, request);
      }
      const success = await request;
      if (success) publish();
      return success;
    }));

    if (version !== refreshVersion.current) return;
    if (results.every(Boolean)) setLastUpdated(Date.now());
    else {
      const failedYears = [...new Set(refresh.filter((_, index) => !results[index]).map(([, source]) => source.year))].join(', ');
      const isAuthErr = /unauthorized|invalid or missing credentials|401/i.test(lastErrorDetail);
      setError(
        isAuthErr
          ? (appLanguage === 'ms'
              ? `Pengesahan Apps Script gagal (${failedYears}): Masukkan APPS_SCRIPT_SECRET di Sejarah > Tetapan Database.`
              : `Apps Script authentication failed (${failedYears}): Enter APPS_SCRIPT_SECRET in History > Database Settings.`)
          : lastErrorDetail
            ? (appLanguage === 'ms'
                ? `Data Google Sheet gagal dimuat semula untuk tahun ${failedYears}: ${lastErrorDetail}`
                : `Google Sheet data could not be refreshed for ${failedYears}: ${lastErrorDetail}`)
            : (appLanguage === 'ms'
                ? `Data Google Sheet gagal dimuat semula untuk tahun ${failedYears}. Jumlah mungkin tidak lengkap.`
                : `Google Sheet data could not be refreshed for ${failedYears}. Totals may be incomplete.`)
      );
    }
    setIsLoading(false);
  }, [annualSheets, appLanguage, globalScriptUrl]);

  const historyRefreshKey = useMemo(
    () => history.map((item) => [
      item.id,
      item.state?.orderId,
      item.state?.customerName,
      item.state?.customerPhone,
      item.state?.customerOrder,
      item.state?.customerTemplate,
      item.state?.customerJenis,
      item.state?.customerDue,
      item.state?.dueTimestamp,
      item.state?.isDeleted,
    ].map((value) => String(value ?? '')).join(':')).join('|'),
    [history]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => fetchDashboardOrders(), 900);
    return () => window.clearTimeout(timer);
  }, [fetchDashboardOrders, historyRefreshKey]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') fetchDashboardOrders();
    };
    const refreshTimer = window.setInterval(refreshWhenVisible, 60_000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(refreshTimer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [fetchDashboardOrders]);

  const stats = useMemo(() => {
    const deletedIds = new Set(deletedOrderIds);
    const localOrders = history
      .filter(item => !item.state?.isDeleted && ![item.id, item.state?.orderId, ...(item.state?.previousOrderIds || [])]
        .some(id => id && deletedIds.has(id)))
      .map((item) => ({
        ...item.state,
        name: item.state?.customerName || item.state?.name || '',
        phone: item.state?.customerPhone || item.state?.phone || '',
        order: item.state?.customerOrder || item.state?.mainType || '',
        template: item.state?.customerTemplate || item.state?.template || '',
        bahasa: item.state?.customerBahasa || '',
        addon: item.state?.customerAddOn || '',
        jenis: item.state?.customerJenis || item.state?.urgency || '',
        due: item.state?.customerDue || '',
        link: item.state?.orderLink || item.state?.googleSheetLink || '',
        orderId: item.state?.orderId || item.id,
        // item.timestamp is the local creation time, not the due date.
        dueTimestamp: item.state?.dueTimestamp || 0,
        orderTimestamp: item.timestamp,
        price: extractPendapatanValue(item),
      }));

    const ordersByIdentity = new Map<string, any>();
    const orderKeysById = new Map<string, string>();
    const orderKeysBySignature = new Map<string, string>();
    const signatureFor = (order: any) => {
      const name = String(order.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const contact = parsePhoneAndUsername(order.phone);
      const phone = contact.phone ? normalizePhoneDigits(contact.phone) : contact.username.toLowerCase();
      const type = String(order.order || order.jenisTempahan || '').trim().toLowerCase();
      const due = String(order.due || '').trim().toLowerCase();
      if (!name && !phone) return '';
      return [phone, name, type, due].join('|');
    };
    const addOrMergeOrder = (incoming: any, isLocal: boolean) => {
      const id = String(incoming.orderId || '').trim();
      const signature = signatureFor(incoming);
      const signatureKey = signature ? orderKeysBySignature.get(signature) : undefined;
      const signatureId = signatureKey ? ordersByIdentity.get(signatureKey)?.orderId : undefined;
      const sameOrder = id === signatureId || isTemporaryOrderId(id) || isTemporaryOrderId(signatureId);
      const existingKey = (id && orderKeysById.get(id)) || (sameOrder && signatureKey);
      const key = existingKey || (id ? 'id:' + id : signature ? 'sig:' + signature : '');
      if (!key) return;

      const existing = ordersByIdentity.get(key);
      let order = incoming;
      if (existing) {
        const remote = isLocal ? existing : incoming;
        const local = isLocal ? incoming : existing;
        order = { ...local, ...remote };
        ['name', 'phone', 'order', 'template', 'bahasa', 'addon', 'jenis', 'due', 'link', 'orderId', 'price', 'bayaran'].forEach((field) => {
          if ((order[field] === undefined || order[field] === null || String(order[field]).trim() === '') &&
              local[field] !== undefined && local[field] !== null && String(local[field]).trim() !== '') {
            order[field] = local[field];
          }
        });
        order.phone = preserveContactUsername(remote.phone, local.phone) || order.phone;
        if (!(Number(order.dueTimestamp) > 0) && Number(local.dueTimestamp) > 0) {
          order.dueTimestamp = local.dueTimestamp;
        }
      }

      ordersByIdentity.set(key, order);
      if (id) orderKeysById.set(id, key);
      if (signature) orderKeysBySignature.set(signature, key);
      const mergedId = String(order.orderId || '').trim();
      if (mergedId) orderKeysById.set(mergedId, key);
      const mergedSignature = signatureFor(order);
      if (mergedSignature) orderKeysBySignature.set(mergedSignature, key);
    };

    const deletedSignatures = new Set(
      history
        .filter(item => item.state?.isDeleted)
        .map(item => signatureFor({
          name: item.state?.customerName || item.state?.name || '',
          phone: item.state?.customerPhone || item.state?.phone || '',
          order: item.state?.customerOrder || item.state?.mainType || '',
          due: item.state?.customerDue || '',
        }))
        .filter(Boolean)
    );

    remoteOrders.forEach(order => {
      const remoteOrderId = String(order.orderId || '').trim();
      const remoteSignature = signatureFor(order);
      const remoteSyncId = `SYNC-${order.name || 'UNKNOWN'}-${order.phone || ''}-${order.due || ''}`
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9-]/g, '');
      const isDeletedRemote =
        (remoteOrderId && deletedIds.has(remoteOrderId)) ||
        (remoteSyncId && deletedIds.has(remoteSyncId)) ||
        (remoteSignature && (deletedIds.has(`sig:${remoteSignature}`) || deletedSignatures.has(remoteSignature)));
      if (!isDeletedRemote) addOrMergeOrder(order, false);
    });
    localOrders.forEach((order) => addOrMergeOrder(order, true));
    const orders = Array.from(ordersByIdentity.values());
    
    const configuredYears = new Set<string>(annualSheets.map(sheet => String(sheet.year ?? '')).filter(year => /^\d{4}$/.test(year)));
    const availableYearsSet = new Set(configuredYears);
    if (filterYear !== 'all' && !availableYearsSet.has(filterYear)) {
      availableYearsSet.add(filterYear);
    }

    const yearCounts = new Map<string, number>();
    availableYearsSet.forEach(yr => {
      yearCounts.set(yr, 0);
    });
    
    const monthCounts = new Map<string, number>();
    const ordersByPeriod = new Map<string, any[]>();
    for (let i = 1; i <= 12; i++) {
      monthCounts.set(String(i).padStart(2, '0'), 0);
    }

    const dayCounts = new Map<string, number>();
    if (filterYear !== 'all' && filterMonth !== 'all') {
      const d = parseInt(filterYear);
      const m = parseInt(filterMonth);
      const numDays = new Date(d, m, 0).getDate();
      for (let i = 1; i <= numDays; i++) {
        const day = String(i).padStart(2, '0');
        dayCounts.set(day, 0);
      }
    }

    const historyOrderStates = new Map<string, any>();
    history.forEach(item => {
      const orderId = String(item.state?.orderId || item.id || '').trim();
      if (orderId && item.state) {
        historyOrderStates.set(orderId, item.state);
      }
    });

    // Analysis date is the estimated work start: due date minus urgency lead time.
    const getAnalysisTimestamp = (order: any): number | null => {
      const orderId = String(order.orderId || '').trim();
      const localState = historyOrderStates.get(orderId);
      return resolveAnalysisTimestamp(order, localState, configuredYears);
    };
    const invalidOrdersList = orders.filter(order => getAnalysisTimestamp(order) === null);
    const invalidDatesCount = invalidOrdersList.length;

    const filteredOrders = orders.filter(order => {
      const timestamp = getAnalysisTimestamp(order);
      if (timestamp === null) return false;
      if (filterYear === 'all') return true;

      const [year, month] = malaysiaOrderDay.format(timestamp).split('-');
      if (year !== filterYear) return false;
      if (filterMonth !== 'all' && month !== filterMonth) return false;
      return true;
    });

    let totalOrders = 0;
    let totalIncome = 0;
    const customers = new Map<string, number>(); 
    const typeCounts = new Map<string, number>();
    const urgencyCounts = new Map<string, number>();
    
    // Create a lookup map for local history prices
    const historyPrices = new Map<string, number>();
    history.forEach(item => {
      const orderId = item.state?.orderId || item.id;
      const price = extractPendapatanValue(item);
      if (orderId && price > 0) {
        historyPrices.set(orderId, price);
      }
    });

    const getOrderIncome = (order: any) => {
      if (/\d/.test(String(order.sheetAmount ?? ''))) return extractPendapatanValue(order.sheetAmount);
      return extractPendapatanValue(order) || historyPrices.get(order.orderId) || 0;
    };

    const incomeByDay = new Map<string, { count: number; value: number }>();
    for (const order of orders) {
      if (!String(order.name || '').trim()) continue;
      const timestamp = getAnalysisTimestamp(order);
      if (timestamp === null) continue;
      const day = malaysiaOrderDay.format(timestamp);
      const total = incomeByDay.get(day) ?? { count: 0, value: 0 };
      incomeByDay.set(day, { count: total.count + 1, value: total.value + getOrderIncome(order) });
    }

    filteredOrders.forEach(order => {
      // Order ID deduplication
      if (String(order.name || '').trim() !== '') {
        totalOrders++;
        
        totalIncome += getOrderIncome(order);
      }

      // Customer Phone / Username normalization
      const parsedCust = parsePhoneAndUsername(order.phone);
      if (parsedCust.phone) {
        let phoneDigits = parsedCust.phone.replace(/\D/g, '');
        if (phoneDigits.startsWith('60')) phoneDigits = '0' + phoneDigits.substring(2);
        if (phoneDigits) customers.set(phoneDigits, (customers.get(phoneDigits) || 0) + 1);
      } else if (parsedCust.username) {
        const cleanUser = parsedCust.username.replace(/^@+/, '').toLowerCase().trim();
        if (cleanUser) customers.set('@' + cleanUser, (customers.get('@' + cleanUser) || 0) + 1);
      }

      // Main Type
      const type = order.order || order.jenisTempahan || 'Unknown';
      typeCounts.set(type, (typeCounts.get(type) || 0) + 1);

      // Urgency
      // Urgency
      const urgencyRaw = String(order.jenis || order.urgency || '')
        .trim()
        .toLowerCase();

      let urgency = appLanguage === 'ms' ? 'Tak Urgent' : 'Not Urgent';

      if (urgencyRaw === 'urgent') {
        urgency = 'Urgent';
      } else if (
        urgencyRaw === 'semi urgent' ||
        urgencyRaw === 'semi-urgent' ||
        urgencyRaw === 'semu urgent'
      ) {
        urgency = 'Semi Urgent';
      } else if (
        urgencyRaw === 'super urgent' ||
        urgencyRaw === 'super-urgent'
      ) {
        urgency = 'Super Urgent';
      }

      urgencyCounts.set(urgency, (urgencyCounts.get(urgency) || 0) + 1);

      // Use the same estimated start date for the graph and the order list.
      const orderTimestamp = getAnalysisTimestamp(order);
      if (orderTimestamp !== null) {
        const dayKey = malaysiaOrderDay.format(orderTimestamp);
        const [yStr, mStr, dStr] = dayKey.split('-');
        monthCounts.set(mStr, (monthCounts.get(mStr) || 0) + 1);
        yearCounts.set(yStr, (yearCounts.get(yStr) || 0) + 1);

        const orderIncome = String(order.name || '').trim() ? getOrderIncome(order) : 0;
        const periodKey = filterYear === 'all' ? yStr : filterMonth === 'all' ? dayKey.slice(0, 7) : dayKey;
        const listedOrder = { ...order, analysisIncome: orderIncome, analysisDate: dayKey };
        const periodOrders = ordersByPeriod.get(periodKey);
        if (periodOrders) periodOrders.push(listedOrder);
        else ordersByPeriod.set(periodKey, [listedOrder]);
        if (dayCounts.has(dStr)) {
          dayCounts.set(dStr, (dayCounts.get(dStr) || 0) + 1);
        }
      }
    });

    let repeatCustomers = 0;
    customers.forEach(count => {
      if (count > 1) repeatCustomers++;
    });

    const totalUniqueCustomers = customers.size;
    const repeatCustomerRate = totalUniqueCustomers > 0 
      ? ((repeatCustomers / totalUniqueCustomers) * 100).toFixed(1) 
      : '0.0';

    const monthNamesMs = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
    const monthNamesEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const months = appLanguage === 'ms' ? monthNamesMs : monthNamesEn;

    const ordersChartData = filterYear === 'all'
      ? Array.from(yearCounts.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([yStr, value]) => ({ 
            name: yStr,
            periodKey: yStr,
            value 
          }))
      : filterMonth === 'all'
        ? Array.from(monthCounts.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([mStr, value]) => ({ 
              name: months[parseInt(mStr, 10) - 1],
              periodKey: filterYear + '-' + mStr,
              value 
            }))
        : Array.from(dayCounts.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([dStr, value]) => ({ 
              name: dStr,
              periodKey: filterYear + '-' + filterMonth.padStart(2, '0') + '-' + dStr,
              value 
            }));

    const customerTypes = [
      { name: appLanguage === 'ms' ? 'Baru' : 'New', value: totalUniqueCustomers - repeatCustomers },
      { name: appLanguage === 'ms' ? 'Berulang' : 'Repeat', value: repeatCustomers }
    ];

    const typesChart = Array.from(typeCounts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value).slice(0, 5);
      
    const urgencyChart = Array.from(urgencyCounts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value).slice(0, 5);

    const years = Array.from(availableYearsSet).sort().reverse();

    return {
      incomeByDay,
      totalUniqueOrders: totalOrders,
      totalIncome,
      totalUniqueCustomers,
      repeatCustomers,
      repeatCustomerRate,
      ordersChartData: ordersChartData.map(point => ({
        ...point,
        income: (ordersByPeriod.get(point.periodKey) ?? []).reduce((sum, order) => sum + order.analysisIncome, 0),
      })),
      ordersByPeriod,
      customerTypes,
      typesChart,
      urgencyChart,
      years,
      months,
      invalidDatesCount,
      invalidOrdersList,
    };
  }, [remoteOrders, appLanguage, filterYear, filterMonth, annualSheets, history, deletedOrderIds]);

  useEffect(() => {
    onIncomeByDayChange(stats.incomeByDay);
  }, [onIncomeByDayChange, stats.incomeByDay]);

  const [showInvalidModal, setShowInvalidModal] = useState(false);
  const [deletingOrderId, setDeletingOrderId] = useState('');
  const [confirmInvalidDeleteId, setConfirmInvalidDeleteId] = useState('');
  const [deleteError, setDeleteError] = useState('');

  const handleInvalidOrderDelete = async (order: {
    orderId?: string;
    name?: string;
    phone?: string;
    due?: string;
    order?: string;
    jenisTempahan?: string;
    spreadsheetId?: string;
    duplicateOrderId?: boolean;
  }) => {
    const id = String(order.orderId || '').trim();
    if (!id || order.duplicateOrderId || deletingOrderId) return;
    if (confirmInvalidDeleteId !== id) {
      setConfirmInvalidDeleteId(id);
      setDeleteError('');
      return;
    }
    setConfirmInvalidDeleteId('');
    setDeletingOrderId(id);
    setDeleteError('');
    try {
      await deleteSavedOrderFromCloud({
        id,
        state: {
          orderId: id,
          spreadsheetId: order.spreadsheetId || state.spreadsheetId,
          customerName: order.name || '',
          customerPhone: order.phone || '',
          customerDue: order.due || '',
          customerOrder: order.order || order.jenisTempahan || '',
        },
      }, state.spreadsheetId);
      deleteOrderFromHistory(id);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : (appLanguage === 'ms' ? 'Tempahan tidak dapat dipadamkan.' : 'The order could not be deleted.'));
    } finally {
      setDeletingOrderId('');
    }
  };
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string | null>(null);
  const selectedOrders = selectedPeriodKey ? stats.ordersByPeriod.get(selectedPeriodKey) ?? [] : [];
  const [graphMode, setGraphMode] = useState<'orders' | 'income'>('orders');
  const showGraphIncome = graphMode === 'income';
  const graphMetric = showGraphIncome
    ? (appLanguage === 'ms' ? 'Pendapatan' : 'Income')
    : (appLanguage === 'ms' ? 'Order' : 'Orders');
  const graphPeriod = filterYear === 'all'
    ? (appLanguage === 'ms' ? 'Mengikut Tahun' : 'By Year')
    : filterMonth === 'all'
      ? (appLanguage === 'ms' ? 'Mengikut Bulan' : 'By Month')
      : (appLanguage === 'ms' ? 'Mengikut Hari' : 'By Day');
  const graphRange = filterYear === 'all' ? '' : filterMonth === 'all'
    ? ' (' + filterYear + ')'
    : ' (' + stats.months[Number(filterMonth) - 1] + ' ' + filterYear + ')';
  const graphTitle = graphMetric + ' ' + graphPeriod + graphRange;

  const handleOrderClick = (order: any) => {
    const urgencyVal = String(order.jenis || order.urgency || order.customerJenis || order.pakej || '')
      .trim()
      .toLowerCase();
    let urgency: AppState['urgency'] = 'normal';
    if (urgencyVal.includes('super')) urgency = 'super';
    else if (urgencyVal.includes('semi')) urgency = 'semi';
    else if (
      urgencyVal.includes('not urgent') ||
      urgencyVal.includes('noturgent') ||
      urgencyVal.includes('tak urgent') ||
      urgencyVal.includes('takurgent') ||
      urgencyVal.includes('tidak urgent') ||
      urgencyVal.includes('tidakurgent') ||
      urgencyVal.includes('normal') ||
      urgencyVal.includes('standard')
    ) urgency = 'normal';
    else if (urgencyVal.includes('urgent')) urgency = 'urgent';

    const orderType = String(order.order || order.jenisTempahan || order.mainType || 'Resume').trim();
    const { timestamp: parsedDueTs } = parseDateStringToTimestamp(order.due || order.customerDue || '', 0);
    const fallbackDueTs = Number(order.dueTimestamp) || 0;
    const dueTs = parsedDueTs > 0 ? parsedDueTs : fallbackDueTs;
    const isDueInvalid = dueTs <= 0;
    const price = Number(order.analysisIncome) > 0
      ? Number(order.analysisIncome)
      : extractPendapatanValue(order);
    const template = String(order.template || order.customerTemplate || '').trim();
    const bahasa = String(order.bahasa || order.customerBahasa || '').trim();
    const addon = String(order.addon || order.customerAddOn || '').trim();

    const updates: Partial<AppState> = {
      customerName: order.name || order.customerName || '',
      customerPhone: order.phone || order.customerPhone || '',
      customerOrder: order.order || order.jenisTempahan || order.customerOrder || '',
      customerTemplate: template,
      template,
      customerBahasa: bahasa,
      customerAddOn: addon,
      customerJenis: order.jenis || order.urgency || order.customerJenis || '',
      customerDue: order.due || order.customerDue || '',
      mainType: orderType,
      subType: order.pakej || order.subType || '',
      urgency,
      dueTimestamp: dueTs,
      spreadsheetId: order.spreadsheetId || '',
      orderId: order.orderId || '',
      googleSheetLink: order.googleSheetLink || order.link || '',
      price,
      itemPrice: price,
      harga: price,
      bayaran: price,
      isEditMode: true,
      isDueInvalid,
      dashboardFilterMonth: filterMonth,
      dashboardFilterYear: filterYear,
    };

    pushView('customer-info', updates);
    setShowInvalidModal(false);
    setSelectedPeriodKey(null);
  };
  const handleOrderChartClick = (label: string) => {
    const point = stats.ordersChartData.find(item => item.name === label);
    if (point) setSelectedPeriodKey(point.periodKey);
  };

  const COLORS = ['#0A84FF', '#34C759', '#FF9F0A', '#FF453A', '#BF5AF2', '#64D2FF'];

  return (
    <>
      {/* Invalid Dates Modal - Placed at the top level to ensure correct fixed positioning */}
      {showInvalidModal && (
        <div className="fixed inset-0 z-[999] flex items-start justify-center p-4 pt-10 sm:pt-20">
          <div 
            className="absolute inset-0 bg-black/60 backdrop-blur-sm" 
            onClick={() => setShowInvalidModal(false)}
          />
          <div className="bg-surface w-full max-w-lg rounded-2xl shadow-2xl relative flex flex-col max-h-[85vh] overflow-hidden border border-gray-200 animate-in fade-in zoom-in duration-200">
            <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-white shrink-0">
              <h3 className="font-black text-text uppercase tracking-wider text-sm">
                {appLanguage === 'ms' ? 'Order Dengan Tarikh Tidak Sah' : 'Orders with Invalid Dates'}
              </h3>
              <button 
                onClick={() => setShowInvalidModal(false)}
                className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3 bg-gray-50/30">
              <p className="text-xs text-gray-500 leading-relaxed mb-4">
                {appLanguage === 'ms' 
                  ? 'Berikut adalah order dengan format tarikh yang tidak dapat diproses. Klik pada order untuk melihat Format Maklumat Pelanggan.'
                  : 'Below are orders with date formats that cannot be processed. Click on an order to view its Customer Info Format.'}
              </p>
              {deleteError && <p role="alert" className="text-xs font-medium text-red-600">{deleteError}</p>}
              <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden bg-white shadow-sm">
                {stats.invalidOrdersList.map((order, idx) => (
                  <div key={order.orderId || idx} className="flex items-center">
                    <button
                      type="button"
                      onClick={() => handleOrderClick(order)}
                      className="min-w-0 flex-1 text-left p-4 hover:bg-primary/5 transition-all group"
                    >
                      <div className="flex justify-between items-start mb-1.5">
                        <span className="font-bold text-sm text-text group-hover:text-primary transition-colors">{order.name || 'Anonymous'}</span>
                        <span className="text-[10px] font-black text-primary bg-primary/10 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                          {order.order || order.jenisTempahan || '-'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-xs text-subtext">
                        <span className="font-medium">{formatPhoneUniversal(order.phone) || '-'}</span>
                        <div className="flex items-center text-amber-600 font-bold uppercase tracking-tighter text-[10px]">
                          <AlertCircle className="w-3 h-3 mr-1" />
                          {appLanguage === 'ms' ? 'Format Tarikh Salah' : 'Wrong Date Format'}
                        </div>
                      </div>
                    </button>
                    {order.orderId && !order.duplicateOrderId ? (
                      confirmInvalidDeleteId === order.orderId ? (
                        <div className="mr-3 flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleInvalidOrderDelete(order)}
                            disabled={Boolean(deletingOrderId)}
                            className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-[10px] font-black hover:bg-red-700 disabled:opacity-50"
                          >
                            {appLanguage === 'ms' ? 'Padam' : 'Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmInvalidDeleteId('')}
                            disabled={Boolean(deletingOrderId)}
                            className="px-2 py-1.5 rounded-lg bg-gray-100 text-text text-[10px] font-bold hover:bg-gray-200 disabled:opacity-50"
                          >
                            {appLanguage === 'ms' ? 'Batal' : 'Cancel'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleInvalidOrderDelete(order)}
                          disabled={Boolean(deletingOrderId)}
                          aria-label={appLanguage === 'ms' ? `Padam tempahan ${order.name || order.orderId}` : `Delete order for ${order.name || order.orderId}`}
                          className="mr-3 grid h-9 w-9 shrink-0 place-items-center rounded-full text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          {deletingOrderId === order.orderId
                            ? <RefreshCcw className="h-4 w-4 animate-spin" />
                            : <Trash2 className="h-4 w-4" />}
                        </button>
                      )
                    ) : (
                      <span className="mr-3 max-w-16 shrink-0 text-right text-[10px] text-subtext">
                        {order.duplicateOrderId
                          ? (appLanguage === 'ms' ? 'ID tempahan berulang' : 'Duplicate order ID')
                          : (appLanguage === 'ms' ? 'Tiada ID tempahan' : 'No order ID')}
                      </span>
                    )}
                  </div>
                ))}
                {stats.invalidOrdersList.length === 0 && (
                  <p className="p-4 text-sm text-subtext">
                    {appLanguage === 'ms' ? 'Tiada tempahan dengan tarikh tidak sah.' : 'No orders with invalid dates.'}
                  </p>
                )}
              </div>
            </div>
            <div className="p-4 border-t border-gray-100 bg-white shrink-0">
              <button 
                onClick={() => setShowInvalidModal(false)}
                className="w-full h-11 bg-surface border border-gray-200 text-text font-bold rounded-xl active:scale-95 transition-all text-sm shadow-sm"
              >
                {appLanguage === 'ms' ? 'Tutup' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedPeriodKey && (
        <div className="fixed inset-0 z-[1000] flex items-start justify-center p-4 pt-10 sm:pt-20">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setSelectedPeriodKey(null)} />
          <div className="bg-surface w-full max-w-lg rounded-2xl shadow-2xl relative flex flex-col max-h-[85vh] overflow-hidden border border-gray-200">
            <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-white shrink-0">
              <h3 className="font-black text-text text-sm">
                {appLanguage === 'ms' ? 'Order · ' : 'Orders · '}{selectedPeriodKey}
                <span className="ml-2 text-subtext font-semibold">({selectedOrders.length})</span>
              </h3>
              <button type="button" onClick={() => setSelectedPeriodKey(null)} aria-label={appLanguage === 'ms' ? 'Tutup' : 'Close'} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 overflow-y-auto divide-y divide-gray-100">
              {selectedOrders.length === 0 && (
                <p className="p-3 text-sm text-subtext">{appLanguage === 'ms' ? 'Tiada order untuk tempoh ini.' : 'No orders in this period.'}</p>
              )}
              {selectedOrders.map((order, idx) => (
                <button type="button" key={`${String(order.orderId ?? 'order').trim() || 'order'}-${idx}`} onClick={() => handleOrderClick(order)} className="w-full text-left py-3 px-2 hover:bg-primary/5 rounded-lg transition-colors">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-text truncate">{order.name || (appLanguage === 'ms' ? 'Tanpa nama' : 'Unnamed order')}</span>
                    <span className="text-[10px] font-bold text-primary bg-primary/10 px-2 py-1 rounded-full shrink-0">{order.jenis || order.urgency || '—'}</span>
                  </div>
                  <div className="mt-1 text-xs text-subtext">
                    {order.order || order.jenisTempahan || '—'}
                    {order.template ? ` · ${order.template}` : ''}
                    {' · '}{order.due || '—'}
                  </div>
                  <div className="mt-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    {appLanguage === 'ms' ? 'Harga: ' : 'Price: '}
                    {Number(order.analysisIncome) > 0 ? `RM ${Number(order.analysisIncome).toFixed(2)}` : '—'}
                  </div>
                  {selectedPeriodKey.length < 10 && (
                    <div className="mt-1 text-xs text-subtext">
                      {appLanguage === 'ms' ? 'Anggaran tarikh mula: ' : 'Estimated start date: '}{order.analysisDate}
                    </div>
                  )}
                  {order.phone && <div className="mt-0.5 text-[11px] text-subtext">{formatPhoneUniversal(order.phone)}</div>}
                </button>
              ))}
            </div>
            <div className="p-3 border-t border-gray-100 bg-white shrink-0">
              <button type="button" onClick={() => setSelectedPeriodKey(null)} className="w-full h-10 bg-surface border border-gray-200 text-text font-bold rounded-xl text-sm">
                {appLanguage === 'ms' ? 'Tutup' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col p-4 sm:p-6 space-y-6 pb-5 md:pb-[6.5rem] max-w-7xl mx-auto w-full">

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-2">
        <div>
          <h2 className="text-2xl font-black text-text tracking-tighter">
            {appLanguage === 'ms' ? 'Tinjauan Perniagaan' : 'Business Overview'}
          </h2>
          {lastUpdated && (
            <p className="text-xs text-gray-500 flex items-center mt-1">
              <Clock className="w-3 h-3 mr-1" />
              {appLanguage === 'ms' ? 'Dikemas kini: ' : 'Updated: '} {new Date(lastUpdated).toLocaleTimeString()}
            </p>
          )}
        </div>
        
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full lg:w-auto">
          <button
            onClick={() => fetchDashboardOrders(true)}
            disabled={isLoading}
            className={`h-10 w-10 shrink-0 rounded-xl font-bold border border-gray-200 flex items-center justify-center transition-all ${
              isLoading ? 'opacity-50 cursor-not-allowed bg-gray-50' : 'bg-surface hover:bg-gray-50 active:scale-95 text-text'
            }`}
            title={appLanguage === 'ms' ? 'Muat Semula' : 'Refresh'}
          >
            <RefreshCcw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          
          <div className="relative flex-1 sm:flex-none">
            <select 
              value={filterYear}
              onChange={(e) => setFilterYear(e.target.value)}
              className="w-full h-10 bg-surface border border-gray-100/50 text-text text-sm font-bold rounded-xl pl-3 pr-8 outline-none focus:border-primary/50 focus:ring-2 ring-primary/20 cursor-pointer shadow-sm appearance-none transition-all"
            >
              <option value="all">{appLanguage === 'ms' ? 'Semua Masa' : 'All Time'}</option>
              {stats.years.map(year => (
                <option key={year} value={year}>{year}</option>
              ))}
            </select>
            <div className="absolute top-0 right-2.5 h-full flex items-center pointer-events-none">
              <ChevronDown className="w-4 h-4 text-subtext" />
            </div>
          </div>
          
          {filterYear !== 'all' && (
            <div className="relative w-full sm:w-auto sm:flex-none">
              <select 
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="w-full h-10 bg-surface border border-gray-100/50 text-text text-sm font-bold rounded-xl pl-3 pr-8 outline-none focus:border-primary/50 focus:ring-2 ring-primary/20 cursor-pointer shadow-sm appearance-none transition-all"
              >
                <option value="all">{appLanguage === 'ms' ? 'Sepanjang Tahun' : 'Whole Year'}</option>
                {stats.months.map((month, idx) => {
                  const mVal = String(idx + 1).padStart(2, '0');
                  return <option key={mVal} value={mVal}>{month}</option>;
                })}
              </select>
              <div className="absolute top-0 right-2.5 h-full flex items-center pointer-events-none">
                <ChevronDown className="w-4 h-4 text-subtext" />
              </div>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div role="status" className="bg-amber-50 text-amber-900 p-4 rounded-xl flex border border-amber-100 shadow-sm leading-relaxed text-sm">
          <AlertCircle className="w-5 h-5 mr-3 shrink-0 mt-0.5" />
          <p>{error} {appLanguage === 'ms' ? 'Angka daripada data yang tersedia mungkin tidak lengkap.' : 'Figures from available data may be incomplete.'}</p>
        </div>
      )}
      {isLoading && !hasSheetData ? (
        <div className="bg-surface rounded-xl p-8 flex flex-col items-center justify-center border border-gray-100 shadow-sm mt-8">
          <RefreshCcw className="w-8 h-8 text-primary animate-spin mb-4" />
          <p className="text-gray-500 font-medium">
            {appLanguage === 'ms' ? 'Memuatkan data dari Google Sheets...' : 'Loading data from Google Sheets...'}
          </p>
        </div>
      ) : (!error || hasSheetData || history.some(item => !item.state?.isDeleted && item.state?.customerOrder)) ? (
        <>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div className="bg-surface border border-gray-100 rounded-xl p-3 shadow-sm flex flex-col justify-center">
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5 truncate">{appLanguage === 'ms' ? 'Pendapatan (RM)' : 'Total Income (RM)'}</p>
              <p className="text-2xl font-black text-emerald-600">{stats.totalIncome.toFixed(2)}</p>
            </div>
            
            <div className="bg-surface border border-gray-100 rounded-xl p-3 shadow-sm flex flex-col justify-center">
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5 truncate">{appLanguage === 'ms' ? 'Jumlah Order' : 'Total Orders'}</p>
              <p className="text-2xl font-black text-text">{stats.totalUniqueOrders}</p>
            </div>
          </div>
            
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div className="bg-surface border border-gray-100 rounded-xl p-3 shadow-sm flex flex-col justify-center">
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5 truncate">{appLanguage === 'ms' ? 'Pelanggan Unik' : 'Unique Customers'}</p>
              <p className="text-2xl font-black text-text">{stats.totalUniqueCustomers}</p>
            </div>

            <div className="bg-surface border border-gray-100 rounded-xl p-3 shadow-sm flex flex-col justify-center">
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5 truncate">{appLanguage === 'ms' ? 'Berulang' : 'Repeat Customers'}</p>
              <p className="text-2xl font-black text-text">{stats.repeatCustomers}</p>
            </div>

            <div className="bg-surface border border-gray-100 rounded-xl p-3 shadow-sm flex flex-col justify-center relative overflow-hidden">
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-0.5 truncate">{appLanguage === 'ms' ? 'Kadar Ulangan' : 'Repeat Rate'}</p>
              <p className="text-2xl font-black text-primary">{stats.repeatCustomerRate}%</p>
            </div>
          </div>

          {stats.invalidDatesCount > 0 && (
            <button 
              onClick={() => setShowInvalidModal(true)}
              className="w-full text-left bg-amber-50 text-amber-700 p-3 rounded-xl flex items-center border border-amber-100 shadow-sm text-xs font-medium cursor-pointer hover:bg-amber-100/50 transition-colors"
            >
              <AlertCircle className="w-4 h-4 mr-2 shrink-0" />
              <p className="flex-1">
                {appLanguage === 'ms' 
                  ? `${stats.invalidDatesCount} order mempunyai tarikh yang tidak sah (tidak ditunjukkan dalam carta mengikut tarikh). Klik untuk lihat.`
                  : `${stats.invalidDatesCount} orders have invalid dates (excluded from date charts). Click to view.`}
              </p>
            </button>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pb-8">
            <div className="bg-surface border border-gray-100 rounded-[20px] p-4 shadow-sm space-y-6">
              <div>
                <h3 className="text-sm font-bold text-text mb-2">{graphTitle}</h3>
                <div className="flex justify-end mb-2">
                  <div className="inline-flex p-0.5 rounded-lg bg-gray-100 dark:bg-zinc-800" role="group" aria-label={appLanguage === 'ms' ? 'Paparan carta' : 'Chart display'}>
                    <button type="button" aria-pressed={!showGraphIncome} onClick={() => setGraphMode('orders')} className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition-colors ${graphMode === 'orders' ? 'bg-white dark:bg-zinc-700 text-primary shadow-sm' : 'text-subtext'}`}>
                      {appLanguage === 'ms' ? 'Bilangan Order' : 'Orders'}
                    </button>
                    <button type="button" aria-pressed={showGraphIncome} onClick={() => setGraphMode('income')} className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition-colors ${graphMode === 'income' ? 'bg-white dark:bg-zinc-700 text-primary shadow-sm' : 'text-subtext'}`}>
                      {appLanguage === 'ms' ? 'Pendapatan' : 'Income'}
                    </button>
                  </div>
                </div>
                <div className="h-[200px] w-full">
                  <SafeResponsiveContainer>
                    <LineChart
                      data={stats.ordersChartData}
                      margin={{ top: 20, right: 10, left: -20, bottom: 0 }}
                      style={{ cursor: 'pointer' }}
                      onClick={(chartState: any) => {
                        if (chartState?.activeLabel !== undefined) {
                          handleOrderChartClick(String(chartState.activeLabel));
                        }
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                      <XAxis dataKey="name" tick={{fontSize: 10}} tickLine={false} axisLine={false} />
                      <YAxis
                        tick={{fontSize: 10}}
                        tickLine={false}
                        axisLine={false}
                        allowDecimals={showGraphIncome}
                        tickFormatter={(value: number) => showGraphIncome ? `RM${value}` : String(value)}
                      />
                      <Tooltip
                        cursor={{fill: 'rgba(0,0,0,0.05)'}}
                        formatter={(value: any) => showGraphIncome
                          ? [`RM ${Number(value).toFixed(2)}`, appLanguage === 'ms' ? 'Pendapatan' : 'Income']
                          : [value, appLanguage === 'ms' ? 'Order' : 'Orders']}
                        contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)'}}
                      />
                      <Line type="monotone" dataKey={showGraphIncome ? 'income' : 'value'} stroke="#0A84FF" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} >
                        {!showGraphIncome && (
                          <LabelList dataKey="value" position="top" style={{ fontSize: '10px', fontWeight: 'bold', fill: '#636366' }} />
                        )}
                      </Line>
                    </LineChart>
                  </SafeResponsiveContainer>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold text-text mb-4">{appLanguage === 'ms' ? 'Jenis Pelanggan' : 'Customer Types'}</h3>
                <div className="h-[180px] w-full flex items-center justify-center">
                  <div className="w-[180px] h-full relative">
                    <SafeResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={stats.customerTypes}
                          cx="50%"
                          cy="50%"
                          innerRadius={50}
                          outerRadius={70}
                          paddingAngle={5}
                          dataKey="value"
                          label={{ fontSize: '10px', fill: '#636366', fontWeight: 'bold' }}
                        >
                          {stats.customerTypes.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)'}} />
                      </PieChart>
                    </SafeResponsiveContainer>
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none flex-col">
                      <span className="text-xl font-black text-text">{stats.totalUniqueCustomers}</span>
                      <span className="text-[10px] font-bold text-gray-400 uppercase">{appLanguage === 'ms' ? 'Jumlah' : 'Total'}</span>
                    </div>
                  </div>
                  <div className="flex flex-col justify-center space-y-2 ml-4">
                    {stats.customerTypes.map((entry, index) => (
                      <div key={`${String(entry.name || 'type')}-${index}`} className="flex items-center text-xs">
                        <div className="w-3 h-3 rounded-full mr-2" style={{ backgroundColor: COLORS[index % COLORS.length] }}></div>
                        <span className="text-gray-500 mr-2">{entry.name}</span>
                        <span className="font-bold text-text">{entry.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-surface border border-gray-100 rounded-[20px] p-4 shadow-sm space-y-6">
              <div>
                <h3 className="text-sm font-bold text-text mb-4">{appLanguage === 'ms' ? 'Kategori Tempahan' : 'Order Categories'}</h3>
                <div className="h-[200px] w-full">
                  <SafeResponsiveContainer>
                    <PieChart>
                      <Pie
                        data={stats.typesChart}
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={70}
                        paddingAngle={5}
                        dataKey="value"
                        label={{ fontSize: '10px', fill: '#636366', fontWeight: 'bold' }}
                      >
                        {stats.typesChart.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[(index + 2) % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)'}} />
                    </PieChart>
                  </SafeResponsiveContainer>
                </div>
                <div className="flex flex-wrap justify-center gap-3 mt-2">
                  {stats.typesChart.map((entry, index) => (
                    <div key={`${String(entry.name || 'category')}-${index}`} className="flex items-center text-[10px]">
                      <div className="w-2 h-2 rounded-full mr-1" style={{ backgroundColor: COLORS[(index + 2) % COLORS.length] }}></div>
                      <span className="text-gray-500 mr-1 truncate max-w-[80px]">{entry.name}</span>
                      <span className="font-bold text-text">{entry.value}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold text-text mb-4">{appLanguage === 'ms' ? 'Prioriti (Tahap Urgency)' : 'Priority (Urgency Level)'}</h3>
                <div className="h-[160px] w-full">
                  <SafeResponsiveContainer>
                    <BarChart data={stats.urgencyChart} layout="vertical" margin={{ top: 0, right: 30, left: 10, bottom: 0 }}>
                      <XAxis type="number" hide />
                      <YAxis dataKey="name" type="category" tick={{fontSize: 10}} tickLine={false} axisLine={false} width={80} />
                      <Tooltip cursor={{fill: 'rgba(0,0,0,0.05)'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)'}} />
                      <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                        {stats.urgencyChart.map((entry, index) => {
                          let color = '#059669'; // default Tak Urgent
                          if (entry.name === 'Super Urgent') color = '#E11D48';
                          else if (entry.name === 'Urgent') color = '#EA580C';
                          else if (entry.name === 'Semi Urgent') color = '#D97706';
                          return <Cell key={`cell-${index}`} fill={color} />;
                        })}
                        <LabelList dataKey="value" position="right" style={{ fontSize: '10px', fontWeight: 'bold', fill: '#636366' }} />
                      </Bar>
                    </BarChart>
                  </SafeResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : null}

    </div>
    </>
  );
}
