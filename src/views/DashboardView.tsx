import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { useAppContext } from '../AppContext';
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LabelList, CartesianGrid } from 'recharts';
import { RefreshCcw, AlertCircle, Clock, X, ChevronDown } from 'lucide-react';
import { calculateDeadline, generateMessages, parseDateStringToTimestamp, extractPendapatanValue, smartFetchGoogleScript, isWhatsAppUsername, formatPhoneUniversal, parsePhoneAndUsername } from '../utils';
import { getAnnualSheets, getGlobalScriptUrl, isValidAppsScriptUrl } from '../utils/cloudConfig';
import { AppState } from '../types';

const extractId = (input: string) => {
  if (input.includes('docs.google.com/spreadsheets/d/')) {
    const match = input.match(/\/d\/([a-zA-Z0-9-_]+)/);
    return match ? match[1] : input;
  }
  return input.trim();
};

/**
 * Match the lead times in UrgencyGrid. Analysis assigns an order to the
 * calendar date on which work began: due date minus the selected urgency.
 */
const getUrgencyLeadHours = (order: any): number => {
  const urgency = String(order.jenis || order.urgency || order.customerJenis || order.pakej || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  const orderType = String(order.order || order.mainType || order.jenisTempahan || '')
    .trim()
    .toLowerCase();

  if (urgency.includes('noturgent') || urgency.includes('takurgent') ||
      urgency.includes('tidakurgent') || urgency.includes('normal') ||
      urgency.includes('standard')) return 72;
  if (urgency.includes('semi')) return 48;
  if (urgency.includes('super')) {
    // UrgencyGrid uses 1 hour for edits/other orders, 2 hours for new resumes.
    return orderType.includes('resume') && !orderType.includes('edit') ? 2 : 1;
  }
  if (urgency.includes('urgent')) return 24;
  return 72;
};

function contactIssue(value: unknown): 'missing' | 'number' | null {
  const contact = parsePhoneAndUsername(value);
  if (!contact.phone) return contact.username ? null : 'missing';

  const digits = contact.phone.replace(/\D/g, '');
  if (!/^[+\d\s().-]+$/.test(contact.phone) || digits.length < 8 ||
      digits.length > 15 || /^(\d)\1+$/.test(digits)) return 'number';

  const mobile = digits.match(/^(?:60|0)(1\d+)$/)?.[1];
  if (mobile && (mobile.length < 9 || mobile.length > 10)) return 'number';
  return null;
}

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

export function DashboardView() {
  const { appLanguage, pushView, history } = useAppContext();
  
  const [filterYear, setFilterYear] = useState<string>(new Date().getFullYear().toString());
  const [filterMonth, setFilterMonth] = useState<string>(String(new Date().getMonth() + 1).padStart(2, '0'));
  
  const [remoteOrders, setRemoteOrders] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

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
      // The dashboard endpoint returns all tabs in the workbook.
      if (!sources.has(url.href)) sources.set(url.href, { spreadsheetId, year: sheet.year });
    }

    const publish = () => {
      if (version !== refreshVersion.current) return;
      const seen = new Set<string>();
      const rows = Array.from(sources.keys()).flatMap(key => sheetCache.current.get(key)?.orders || []);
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
    const results = await Promise.all(refresh.map(async ([key, source]) => {
      let request = inFlight.current.get(key);
      if (!request) {
        request = (async () => {
          try {
            const data = await smartFetchGoogleScript(new URL(key));
            if (data?.status !== 'success' || !Array.isArray(data.orders)) return false;
            sheetCache.current.set(key, {
              orders: data.orders.map((order: any) => ({
                ...order,
                spreadsheetId: source.spreadsheetId,
                sourceSheetYear: source.year,
              })),
              fetchedAt: Date.now(),
            });
            return true;
          } catch {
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
    else setError(appLanguage === 'ms'
      ? 'Sebahagian data Google Sheet gagal dimuat semula.'
      : 'Some Google Sheet data could not be refreshed.');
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
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [fetchDashboardOrders]);

  const stats = useMemo(() => {
    const localOrders = history
      .filter((item) => !item.state?.isDeleted)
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
      const phone = String(order.phone || '').replace(/\D/g, '');
      const type = String(order.order || order.jenisTempahan || '').trim().toLowerCase();
      const due = String(order.due || '').trim().toLowerCase();
      if (!name && !phone) return '';
      return [phone, name, type, due].join('|');
    };
    const addOrMergeOrder = (incoming: any, isLocal: boolean) => {
      const id = String(incoming.orderId || '').trim();
      const signature = signatureFor(incoming);
      const existingKey = (id && orderKeysById.get(id)) ||
        (signature && orderKeysBySignature.get(signature));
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

    remoteOrders.forEach((order) => addOrMergeOrder(order, false));
    localOrders.forEach((order) => addOrMergeOrder(order, true));
    const orders = Array.from(ordersByIdentity.values());
    
    const availableYearsSet = new Set<string>(annualSheets.filter((s:any) => s.year).map((s:any) => s.year));
    if (filterYear !== 'all' && !availableYearsSet.has(filterYear)) {
      availableYearsSet.add(filterYear);
    }

    const yearCounts = new Map<string, number>();
    availableYearsSet.forEach(yr => {
      yearCounts.set(yr, 0);
    });
    
    const monthCounts = new Map<string, number>();
    const ordersByDay = new Map<string, any[]>();
    for (let i = 1; i <= 12; i++) {
      monthCounts.set(String(i).padStart(2, '0'), 0);
    }

    const dayCounts = new Map<string, number>();
    const incomeByDayCounts = new Map<string, number>();
    if (filterYear !== 'all' && filterMonth !== 'all') {
      const d = parseInt(filterYear);
      const m = parseInt(filterMonth);
      const numDays = new Date(d, m, 0).getDate();
      for (let i = 1; i <= numDays; i++) {
        const day = String(i).padStart(2, '0');
        dayCounts.set(day, 0);
        incomeByDayCounts.set(day, 0);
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
      const parsedDue = parseDateStringToTimestamp(String(order.due || ''), 0).timestamp;
      const parsedLocalDue = parseDateStringToTimestamp(String(localState?.customerDue || ''), 0).timestamp;
      const remoteDue = Number(order.dueTimestamp);
      const localDue = Number(localState?.dueTimestamp);
      const dueTimestamp = parsedDue > 0
        ? parsedDue
        : remoteDue > 0
          ? remoteDue
          : localDue > 0
            ? localDue
            : parsedLocalDue;
      if (!Number.isFinite(dueTimestamp) || dueTimestamp <= 0) return null;

      const leadHours = getUrgencyLeadHours({
        ...order,
        jenis: order.jenis || localState?.customerJenis || localState?.urgency,
      });
      const analysisTimestamp = dueTimestamp - leadHours * 60 * 60 * 1000;
      return analysisTimestamp > 0 ? analysisTimestamp : null;
    };
    const invalidOrdersList = orders.filter(order => getAnalysisTimestamp(order) === null);
    const invalidDatesCount = invalidOrdersList.length;

    const filteredOrders = orders.filter(order => {
      if (filterYear === 'all') return true;

      const timestamp = getAnalysisTimestamp(order);
      if (timestamp === null) return false;

      const date = new Date(timestamp);
      if (String(date.getFullYear()) !== filterYear) return false;
      if (filterMonth !== 'all' && String(date.getMonth() + 1).padStart(2, '0') !== filterMonth) return false;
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

    filteredOrders.forEach(order => {
      // Order ID deduplication
      if (String(order.name || '').trim() !== '') {
        totalOrders++;
        
        // Income calculation via extractPendapatanValue with local history fallback
        const orderId = order.orderId;
        const localPrice = orderId ? (historyPrices.get(orderId) || 0) : 0;
        const remotePrice = extractPendapatanValue(order);
        
        totalIncome += (remotePrice > 0 ? remotePrice : localPrice);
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

      // Analytics charts use the order creation date, not its due date.
      const orderTimestamp = getAnalysisTimestamp(order);
      if (orderTimestamp !== null) {
        const date = new Date(orderTimestamp);
        const mStr = String(date.getMonth() + 1).padStart(2, '0');
        const yStr = String(date.getFullYear());
        const dStr = String(date.getDate()).padStart(2, '0');
        monthCounts.set(mStr, (monthCounts.get(mStr) || 0) + 1);
        yearCounts.set(yStr, (yearCounts.get(yStr) || 0) + 1);
        const dayKey = `${yStr}-${mStr}-${dStr}`;
        const orderId = String(order.orderId || '').trim();
        const localPrice = orderId ? (historyPrices.get(orderId) || 0) : 0;
        const remotePrice = extractPendapatanValue(order);
        const orderIncome = String(order.name || '').trim()
          ? (remotePrice > 0 ? remotePrice : localPrice)
          : 0;
        ordersByDay.set(dayKey, [
          ...(ordersByDay.get(dayKey) || []),
          { ...order, analysisIncome: orderIncome }
        ]);
        if (dayCounts.has(dStr)) {
          dayCounts.set(dStr, (dayCounts.get(dStr) || 0) + 1);
          incomeByDayCounts.set(dStr, (incomeByDayCounts.get(dStr) || 0) + orderIncome);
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
            value 
          }))
      : filterMonth === 'all'
        ? Array.from(monthCounts.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([mStr, value]) => ({ 
              name: months[parseInt(mStr, 10) - 1], 
              value 
            }))
        : Array.from(dayCounts.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([dStr, value]) => ({ 
              name: dStr, 
              value 
            }));

    const incomeByDayChartData = Array.from(incomeByDayCounts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, value]) => ({ name: day, value }));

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
      totalUniqueOrders: totalOrders,
      totalIncome,
      totalUniqueCustomers,
      repeatCustomers,
      repeatCustomerRate,
      ordersByMonth: ordersChartData,
      ordersByDay: Object.fromEntries(ordersByDay.entries()),
      incomeByDay: incomeByDayChartData,
      customerTypes,
      typesChart,
      urgencyChart,
      years,
      months,
      invalidDatesCount,
      invalidOrdersList,
      contactIssues: orders.flatMap(order => {
        const issue = contactIssue(order.phone);
        return issue ? [{ order, issue }] : [];
      }),
    };
  }, [remoteOrders, appLanguage, filterYear, filterMonth, annualSheets, history]);

  const [showContactIssues, setShowContactIssues] = useState(false);
  const [showInvalidModal, setShowInvalidModal] = useState(false);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [dailyGraphMode, setDailyGraphMode] = useState<'orders' | 'income'>('orders');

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
    setShowContactIssues(false);
    setSelectedDayKey(null);
  };
  const handleDayChartClick = (dayLabel: string) => {
    if (filterYear === 'all' || filterMonth === 'all') return;
    const day = String(dayLabel).padStart(2, '0');
    const key = `${filterYear}-${filterMonth.padStart(2, '0')}-${day}`;
    if (stats.ordersByDay[key]?.length) setSelectedDayKey(key);
  };

  const COLORS = ['#0A84FF', '#34C759', '#FF9F0A', '#FF453A', '#BF5AF2', '#64D2FF'];

  return (
    <>
      {showContactIssues && (
        <div className="fixed inset-0 z-[1000] flex items-start justify-center p-4 pt-10">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowContactIssues(false)} />
          <section role="dialog" aria-modal="true" aria-labelledby="contact-review-title"
            className="relative flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl border border-border bg-surface p-4 shadow-xl">
            <h3 id="contact-review-title" className="mb-2 font-bold text-text">
              {appLanguage === 'ms' ? 'Semak Nombor Telefon' : 'Review Phone Numbers'} ({stats.contactIssues.length})
            </h3>
            <div className="overflow-y-auto divide-y divide-gray-200">
              {stats.contactIssues.length === 0 && (
                <p className="py-3 text-sm text-subtext">
                  {appLanguage === 'ms' ? 'Tiada maklumat hubungan yang perlu disemak.' : 'No contact details flagged for review.'}
                </p>
              )}
              {stats.contactIssues.map(({ order, issue }, index) => (
                <button type="button" key={order.orderId || index} onClick={() => handleOrderClick(order)}
                  className="block w-full rounded-lg p-3 text-left hover:bg-primary/10">
                  <span className="block text-sm font-bold text-text">{order.name || order.orderId || '—'}</span>
                  <span className="block text-xs text-text">{String(order.phone || '—')} · {order.due || '—'}</span>
                  <span className="block text-xs text-subtext">
                    {issue === 'missing'
                      ? (appLanguage === 'ms' ? 'Maklumat hubungan kosong' : 'Missing contact details')
                      : (appLanguage === 'ms' ? 'Nombor telefon perlu disemak' : 'Check phone number format')}
                  </span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setShowContactIssues(false)}
              className="mt-3 rounded-xl border border-border px-4 py-2 text-sm font-bold text-text">
              {appLanguage === 'ms' ? 'Tutup' : 'Close'}
            </button>
          </section>
        </div>
      )}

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
              <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden bg-white shadow-sm">
                {stats.invalidOrdersList.map((order, idx) => (
                  <button 
                    key={idx} 
                    onClick={() => handleOrderClick(order)}
                    className="w-full text-left p-4 hover:bg-primary/5 transition-all group border-none outline-none"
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
                ))}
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

      {selectedDayKey && (
        <div className="fixed inset-0 z-[1000] flex items-start justify-center p-4 pt-10 sm:pt-20">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setSelectedDayKey(null)} />
          <div className="bg-surface w-full max-w-lg rounded-2xl shadow-2xl relative flex flex-col max-h-[85vh] overflow-hidden border border-gray-200">
            <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-white shrink-0">
              <h3 className="font-black text-text text-sm">
                {appLanguage === 'ms' ? 'Order pada ' : 'Orders on '}{selectedDayKey}
                <span className="ml-2 text-subtext font-semibold">({stats.ordersByDay[selectedDayKey]?.length || 0})</span>
              </h3>
              <button type="button" onClick={() => setSelectedDayKey(null)} aria-label={appLanguage === 'ms' ? 'Tutup' : 'Close'} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 overflow-y-auto divide-y divide-gray-100">
              {(stats.ordersByDay[selectedDayKey] || []).map((order: any, idx: number) => (
                <button type="button" key={order.orderId || idx} onClick={() => handleOrderClick(order)} className="w-full text-left py-3 px-2 hover:bg-primary/5 rounded-lg transition-colors">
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
                  {order.phone && <div className="mt-0.5 text-[11px] text-subtext">{formatPhoneUniversal(order.phone)}</div>}
                </button>
              ))}
            </div>
            <div className="p-3 border-t border-gray-100 bg-white shrink-0">
              <button type="button" onClick={() => setSelectedDayKey(null)} className="w-full h-10 bg-surface border border-gray-200 text-text font-bold rounded-xl text-sm">
                {appLanguage === 'ms' ? 'Tutup' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col p-4 sm:p-6 space-y-6 pb-[calc(env(safe-area-inset-bottom)+6.5rem)] max-w-7xl mx-auto w-full">
        <button type="button" onClick={() => setShowContactIssues(true)}
          className="self-start rounded-xl border border-border bg-surface px-3 py-2 text-sm font-bold text-text">
          {appLanguage === 'ms' ? 'Semak Nombor Telefon' : 'Review Phone Numbers'} ({stats.contactIssues.length})
        </button>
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

      {error ? (
        <div className="bg-red-50 text-red-600 p-4 rounded-xl flex border border-red-100 shadow-sm leading-relaxed text-sm">
          <AlertCircle className="w-5 h-5 mr-3 shrink-0 mt-0.5" />
          <p>{error}</p>
        </div>
      ) : isLoading && remoteOrders.length === 0 ? (
        <div className="bg-surface rounded-xl p-8 flex flex-col items-center justify-center border border-gray-100 shadow-sm mt-8">
          <RefreshCcw className="w-8 h-8 text-primary animate-spin mb-4" />
          <p className="text-gray-500 font-medium">
            {appLanguage === 'ms' ? 'Memuatkan data dari Google Sheets...' : 'Loading data from Google Sheets...'}
          </p>
        </div>
      ) : (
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
                  ? `${stats.invalidDatesCount} order mempunyai tarikh yang tidak sah (tidak ditunjukkan dalam carta bulanan). Klik untuk lihat.`
                  : `${stats.invalidDatesCount} orders have invalid dates (excluded from monthly chart). Click to view.`}
              </p>
            </button>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pb-8">
            <div className="bg-surface border border-gray-100 rounded-[20px] p-4 shadow-sm space-y-6">
              <div>
                <h3 className="text-sm font-bold text-text mb-4">
                  {filterYear === 'all'
                    ? (appLanguage === 'ms' ? 'Order Mengikut Tahun' : 'Orders By Year')
                    : filterMonth === 'all'
                      ? (appLanguage === 'ms' ? `Order Mengikut Bulan (${filterYear})` : `Orders By Month (${filterYear})`)
                      : (appLanguage === 'ms'
                        ? dailyGraphMode === 'income'
                          ? `Pendapatan Mengikut Hari (${stats.months[parseInt(filterMonth) - 1]} ${filterYear})`
                          : `Order Mengikut Hari (${stats.months[parseInt(filterMonth) - 1]} ${filterYear})`
                        : dailyGraphMode === 'income'
                          ? `Income By Day (${stats.months[parseInt(filterMonth) - 1]} ${filterYear})`
                          : `Orders By Day (${stats.months[parseInt(filterMonth) - 1]} ${filterYear})`)}
                </h3>
                {filterYear !== 'all' && filterMonth !== 'all' && (
                  <>
                    <p className="text-[10px] text-subtext -mt-3 mb-2">
                      {appLanguage === 'ms' ? 'Klik pada hari untuk lihat senarai order.' : 'Click a day to view its orders.'}
                    </p>
                    <div className="flex justify-end -mt-2 mb-2">
                      <div className="inline-flex p-0.5 rounded-lg bg-gray-100 dark:bg-zinc-800" role="group" aria-label={appLanguage === 'ms' ? 'Paparan carta harian' : 'Daily chart display'}>
                        <button type="button" onClick={() => setDailyGraphMode('orders')} className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition-colors ${dailyGraphMode === 'orders' ? 'bg-white dark:bg-zinc-700 text-primary shadow-sm' : 'text-subtext'}`}>
                          {appLanguage === 'ms' ? 'Bilangan Order' : 'Orders'}
                        </button>
                        <button type="button" onClick={() => setDailyGraphMode('income')} className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition-colors ${dailyGraphMode === 'income' ? 'bg-white dark:bg-zinc-700 text-primary shadow-sm' : 'text-subtext'}`}>
                          {appLanguage === 'ms' ? 'Pendapatan' : 'Income'}
                        </button>
                      </div>
                    </div>
                  </>
                )}
                <div className="h-[200px] w-full">
                  <SafeResponsiveContainer>
                    <LineChart
                      data={filterYear !== 'all' && filterMonth !== 'all' && dailyGraphMode === 'income' ? stats.incomeByDay : stats.ordersByMonth}
                      margin={{ top: 20, right: 10, left: -20, bottom: 0 }}
                      onClick={(chartState: any) => {
                        if (chartState?.activeLabel !== undefined) {
                          handleDayChartClick(String(chartState.activeLabel));
                        }
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                      <XAxis dataKey="name" tick={{fontSize: 10}} tickLine={false} axisLine={false} />
                      <YAxis
                        tick={{fontSize: 10}}
                        tickLine={false}
                        axisLine={false}
                        allowDecimals={filterYear !== 'all' && filterMonth !== 'all' && dailyGraphMode === 'income'}
                        tickFormatter={(value: number) => filterYear !== 'all' && filterMonth !== 'all' && dailyGraphMode === 'income' ? `RM${value}` : value}
                      />
                      <Tooltip
                        cursor={{fill: 'rgba(0,0,0,0.05)'}}
                        formatter={(value: any) => filterYear !== 'all' && filterMonth !== 'all' && dailyGraphMode === 'income'
                          ? [`RM ${Number(value).toFixed(2)}`, appLanguage === 'ms' ? 'Pendapatan' : 'Income']
                          : [value, appLanguage === 'ms' ? 'Order' : 'Orders']}
                        contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)'}}
                      />
                      <Line type="monotone" dataKey="value" stroke="#0A84FF" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} >
                        {(filterYear === 'all' || filterMonth === 'all' || dailyGraphMode === 'orders') && (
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
                      <div key={entry.name} className="flex items-center text-xs">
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
                    <div key={entry.name} className="flex items-center text-[10px]">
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
      )}

    </div>
    </>
  );
}
