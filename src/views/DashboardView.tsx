import React, { useMemo, useState, useEffect, useRef } from 'react';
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
 * Cloud order IDs are generated as ORD-yyyyMMdd-HHmmss-... . Use that
 * creation date for analytics when a local history timestamp is unavailable.
 */
const getOrderCreatedTimestamp = (orderId: unknown): number | null => {
  const match = String(orderId || '').match(/^ORD-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/);
  if (!match) return null;

  const [, year, month, day, hour, minute, second] = match;
  const timestamp = new Date(
    Number(year), Number(month) - 1, Number(day),
    Number(hour), Number(minute), Number(second)
  ).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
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

  const fetchDashboardOrders = async (year: string) => {
    setIsLoading(true);
    setError(null);

    if (year === 'all') {
      const activeConfigs = annualSheets.filter(
        (s: any) =>
          s.year &&
          s.spreadsheetId?.trim() !== '' &&
          isValidAppsScriptUrl(s.scriptUrl?.trim() || globalScriptUrl)
      );
      if (activeConfigs.length === 0) {
        setRemoteOrders([]);
        setError(appLanguage === 'ms' 
          ? `Tiada Database Cloud / URL Apps Script dikonfigurasikan. Sila tetapkan di Sejarah > Tetapan.`
          : `No Cloud Database / Apps Script URL configured. Please configure in History > Settings.`
        );
        setIsLoading(false);
        return;
      }

      try {
        const fetchPromises = activeConfigs.map(async (sheetConfig: any) => {
          try {
            const sId = extractId(sheetConfig.spreadsheetId);
            const sUrl = sheetConfig.scriptUrl?.trim() || globalScriptUrl;
            const url = new URL(sUrl);

            url.searchParams.append('action', 'get_dashboard_orders');
            url.searchParams.append('spreadsheetId', sId);
            url.searchParams.append('year', sheetConfig.year);

            const data = await smartFetchGoogleScript(url);
            if (data && data.status === 'success' && Array.isArray(data.orders)) {
              return data.orders.map((o: any) => ({ ...o, spreadsheetId: sId }));
            }
          } catch (e) {
            console.warn(`Failed to fetch dashboard orders for ${sheetConfig.year}:`, e);
          }
          return [];
        });

        const results = await Promise.all(fetchPromises);
        setRemoteOrders(results.flat());
        setLastUpdated(Date.now());
      } catch (err: any) {
        console.warn('All-time fetch failed:', err);
        setError(appLanguage === 'ms' ? `Ralat mendapatkan data: ${err.message}` : `Failed to fetch data: ${err.message}`);
      } finally {
        setIsLoading(false);
      }
      return;
    }

    const sheetConfig = annualSheets.find((s: any) => s.year === year && s.spreadsheetId?.trim() !== '');
    if (!sheetConfig) {
      setRemoteOrders([]);
      setError(appLanguage === 'ms' 
        ? `Tiada Database Cloud dikonfigurasikan untuk tahun ${year}. Sila tetapkan di Sejarah > Tetapan.`
        : `No Cloud Database configured for year ${year}. Please configure in History > Settings.`
      );
      setIsLoading(false);
      return;
    }

    const sId = extractId(sheetConfig.spreadsheetId);
    const sUrl = sheetConfig.scriptUrl?.trim() || globalScriptUrl;

    if (!isValidAppsScriptUrl(sUrl)) {
      setRemoteOrders([]);
      setError(
        appLanguage === 'ms'
          ? `Pautan Web App Apps Script belum ditetapkan. Sila tetapkan di Sejarah > Tetapan.`
          : `Apps Script Web App URL not configured. Please configure in History > Settings.`
      );
      setIsLoading(false);
      return;
    }
    
    try {
      const url = new URL(sUrl);

      url.searchParams.append('action', 'get_dashboard_orders');
      url.searchParams.append('spreadsheetId', sId);
      url.searchParams.append('year', year);

      const data = await smartFetchGoogleScript(url);
      
      if (data && data.status === 'success' && Array.isArray(data.orders)) {
        setRemoteOrders(data.orders.map((o: any) => ({ ...o, spreadsheetId: sId })));
        setLastUpdated(Date.now());
      } else {
        throw new Error(data?.message || 'Invalid response format');
      }
    } catch (err: any) {
      console.warn('Dashboard fetch failed:', err);
      setError(appLanguage === 'ms' ? `Ralat mendapatkan data: ${err.message}` : `Failed to fetch data: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardOrders(filterYear);
  }, [filterYear, annualSheets, globalScriptUrl]);

  const stats = useMemo(() => {
    const orders = remoteOrders.length > 0 
      ? remoteOrders 
      : history
          .filter(item => !item.state?.isDeleted)
          .map(item => ({
            ...item.state,
            name: item.state?.customerName || item.state?.name || '',
            phone: item.state?.customerPhone || item.state?.phone || '',
            order: item.state?.customerOrder || item.state?.mainType || '',
            template: item.state?.customerTemplate || item.state?.template || '',
            bahasa: item.state?.customerBahasa || '',
            addon: item.state?.customerAddOn || '',
            jenis: item.state?.customerJenis || '',
            due: item.state?.customerDue || '',
            link: item.state?.orderLink || item.state?.googleSheetLink || '',
            orderId: item.state?.orderId || item.id,
            dueTimestamp: item.state?.dueTimestamp || item.timestamp,
            orderTimestamp: item.timestamp,
            price: extractPendapatanValue(item)
          }));
    
    const availableYearsSet = new Set<string>(annualSheets.filter((s:any) => s.year).map((s:any) => s.year));
    if (filterYear !== 'all' && !availableYearsSet.has(filterYear)) {
      availableYearsSet.add(filterYear);
    }

    const yearCounts = new Map<string, number>();
    availableYearsSet.forEach(yr => {
      yearCounts.set(yr, 0);
    });
    
    const monthCounts = new Map<string, number>();
    for (let i = 1; i <= 12; i++) {
      monthCounts.set(String(i).padStart(2, '0'), 0);
    }

    const dayCounts = new Map<string, number>();
    if (filterYear !== 'all' && filterMonth !== 'all') {
      const d = parseInt(filterYear);
      const m = parseInt(filterMonth);
      const numDays = new Date(d, m, 0).getDate();
      for (let i = 1; i <= numDays; i++) {
        dayCounts.set(String(i).padStart(2, '0'), 0);
      }
    }

    const historyOrderTimestamps = new Map<string, number>();
    history.forEach(item => {
      const orderId = item.state?.orderId || item.id;
      if (orderId && item.timestamp > 0) {
        historyOrderTimestamps.set(String(orderId), item.timestamp);
      }
    });

    const getAnalysisTimestamp = (order: any): number | null => {
      const timestamp = Number(order.orderTimestamp)
        || historyOrderTimestamps.get(String(order.orderId || ''))
        || getOrderCreatedTimestamp(order.orderId);
      return timestamp && timestamp > 0 ? timestamp : null;
    };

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
    
    let invalidDatesCount = 0;
    const invalidOrdersList: any[] = [];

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
        if (dayCounts.has(dStr)) {
          dayCounts.set(dStr, (dayCounts.get(dStr) || 0) + 1);
        }
      } else {
        invalidDatesCount++;
        invalidOrdersList.push(order);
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
      customerTypes,
      typesChart,
      urgencyChart,
      years,
      months,
      invalidDatesCount,
      invalidOrdersList
    };
  }, [remoteOrders, appLanguage, filterYear, filterMonth, annualSheets, history]);

  const [showInvalidModal, setShowInvalidModal] = useState(false);

  const handleOrderClick = (order: any) => {
    // Basic urgency mapping
    const urgencyVal = (order.urgency || order.pakej || '').toLowerCase();
    let urgency: AppState['urgency'] = 'normal';
    if (urgencyVal.includes('super')) urgency = 'super';
    else if (urgencyVal.includes('semi')) urgency = 'semi';
    else if (urgencyVal.includes('urgent')) urgency = 'urgent';

    const orderType = (order.order || order.jenisTempahan || 'Resume').trim();
    
    // Parse due date for state
    const { timestamp: dueTs } = parseDateStringToTimestamp(order.due || '', -1);
    const isDueInvalid = dueTs === -1 || !(order.due || '').trim();

    const updates: Partial<AppState> = {
      customerName: order.name || '',
      customerPhone: order.phone || '',
      customerOrder: order.order || order.jenisTempahan || '',
      customerJenis: order.jenis || order.urgency || '',
      customerDue: order.due || '',
      mainType: orderType,
      subType: order.pakej || '',
      urgency: urgency,
      dueTimestamp: dueTs === -1 ? Date.now() : dueTs,
      spreadsheetId: order.spreadsheetId || '',
      orderId: order.orderId || '',
      googleSheetLink: order.googleSheetLink || order.link || '',
      isEditMode: true,
      isDueInvalid: isDueInvalid,
      dashboardFilterMonth: filterMonth,
      dashboardFilterYear: filterYear
    };

    pushView('customer-info', updates);
    setShowInvalidModal(false);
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

      <div className="flex flex-col p-4 sm:p-6 space-y-6 pb-[calc(env(safe-area-inset-bottom)+6.5rem)] max-w-7xl mx-auto w-full">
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
            onClick={() => fetchDashboardOrders(filterYear)}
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
                      : (appLanguage === 'ms' ? `Order Mengikut Hari (${stats.months[parseInt(filterMonth) - 1]} ${filterYear})` : `Orders By Day (${stats.months[parseInt(filterMonth) - 1]} ${filterYear})`)}
                </h3>
                <div className="h-[200px] w-full">
                  <SafeResponsiveContainer>
                    <LineChart data={stats.ordersByMonth} margin={{ top: 20, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                      <XAxis dataKey="name" tick={{fontSize: 10}} tickLine={false} axisLine={false} />
                      <YAxis tick={{fontSize: 10}} tickLine={false} axisLine={false} allowDecimals={false} />
                      <Tooltip cursor={{fill: 'rgba(0,0,0,0.05)'}} contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)'}} />
                      <Line type="monotone" dataKey="value" stroke="#0A84FF" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} >
                        <LabelList dataKey="value" position="top" style={{ fontSize: '10px', fontWeight: 'bold', fill: '#636366' }} />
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
