import { RESUME_BUDGET_HOURS, RESUME_BUDGET_LABEL } from '../utils/resumePricing';
import React, { useState, useEffect } from 'react';
import { getOrderDueTimestamp, isActivePendingOrder } from '../utils/orderWindow';
import { 
  Calculator, 
  Clock, 
  Minus, 
  Plus, 
  Copy, 
  Check, 
  RefreshCcw, 
  AlertCircle,
  Calendar,
  Hourglass,
  Wallet,
  Pencil
} from 'lucide-react';
import { useAppContext } from '../AppContext';
import { cn } from '../cn';
import { parseDateStringToTimestamp, reconcileOrdersByUniqueId } from '../utils';
import {
  getAnalysisMonthValue,
  getAnalysisOrderValue,
  malaysiaOrderDay,
  sumAnalysisIncomeForMonth,
  type AnalysisIncomeByDay,
} from '../utils/orderRevenue';
import { safeGetLocalStorage, safeSetLocalStorage } from '../utils/storage';

export function HomeView({ analysisIncome }: { analysisIncome?: AnalysisIncomeByDay }) {
  const { 
    appLanguage, 
    history, 
    deletedOrderIds,
    changeTab, 
    setHistoryDeliveryFilter, 
    setHistoryPendingTimeFilter 
  } = useAppContext();
  const [calcUrgency, setCalcUrgency] = useState<string>('all');
  const [revenueDay, setRevenueDay] = useState(() => malaysiaOrderDay.format(Date.now()));
  const [monthlyGoal, setMonthlyGoal] = useState<number>(() => {
    const saved = Number(safeGetLocalStorage('monthly_income_goal'));
    return Number.isFinite(saved) && saved > 0 ? saved : 1000;
  });
  const [isEditingGoal, setIsEditingGoal] = useState(false);
  const [goalInput, setGoalInput] = useState('');
  const [superHours, setSuperHours] = useState<number>(2);
  const [eta, setEta] = useState<string>('');
  const [copied, setCopied] = useState(false);

  // Helper to parse due timestamp
  const parseDueTimestamp = (value: unknown): number => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }

    if (typeof value !== 'string' || !value.trim()) {
      return 0;
    }

    return parseDateStringToTimestamp(value, 0).timestamp;
  };

  // Update Estimated Delivery Times
  useEffect(() => {
    const updateEta = () => {
      const now = new Date();
      setRevenueDay(malaysiaOrderDay.format(now));
      const nextHour = new Date(now);
      nextHour.setHours(now.getHours() + 1, 0, 0, 0);

      const formatEta = (calcHours: number) => {
        const dl = new Date(nextHour.getTime() + calcHours * 3600000);
        const timeStr = dl.toLocaleTimeString('en-US', { hour: 'numeric', hour12: true }).toUpperCase();
        const diff = Math.round((new Date(dl.toDateString()).getTime() - new Date(nextHour.toDateString()).getTime()) / 86400000);
        const daysMs = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
        const daysEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        
        if (diff === 0) {
          return appLanguage === 'ms' ? `hari ini ${timeStr}` : `today at ${timeStr}`;
        } else if (diff === 1) {
          return appLanguage === 'ms' ? `esok ${timeStr}` : `tomorrow at ${timeStr}`;
        } else {
          return appLanguage === 'ms' 
            ? `hari ${daysMs[dl.getDay()]} (${String(dl.getDate()).padStart(2, '0')}/${String(dl.getMonth() + 1).padStart(2, '0')}) ${timeStr}`
            : `on ${daysEn[dl.getDay()]} (${String(dl.getDate()).padStart(2, '0')}/${String(dl.getMonth() + 1).padStart(2, '0')}) at ${timeStr}`;
        }
      };

      const paymentTimeStr = nextHour.toLocaleTimeString('en-US', { hour: 'numeric', hour12: true }).toUpperCase();

      const options = [
        { id: 'super', label: 'Super Urgent', hours: superHours },
        { id: 'urgent', label: 'Urgent', hours: 24 },
        { id: 'semi', label: 'Semi Urgent', hours: 48 },
        { id: 'normal', label: appLanguage === 'ms' ? 'Tak Urgent' : 'Not Urgent', hours: 72 },
        { id: 'bajet', label: RESUME_BUDGET_LABEL, hours: RESUME_BUDGET_HOURS },
      ];

      if (calcUrgency === 'all') {
        const lines = options.map(opt => `${opt.label}: ${appLanguage === 'ms' ? 'Kalau payment' : 'If payment at'} ${paymentTimeStr}, ${appLanguage === 'ms' ? 'siap' : 'ready'} ${formatEta(opt.hours)}`);
        setEta(lines.join('\n\n'));
      } else {
        const opt = options.find(o => o.id === calcUrgency);
        if (opt) {
          setEta(`${opt.label}: ${appLanguage === 'ms' ? 'Kalau payment' : 'If payment at'} ${paymentTimeStr}, ${appLanguage === 'ms' ? 'siap' : 'ready'} ${formatEta(opt.hours)}`);
        }
      }
    };

    updateEta();
    const interval = setInterval(updateEta, 60000);
    return () => clearInterval(interval);
  }, [calcUrgency, superHours, appLanguage]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(eta);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = eta;
      ta.style.position = "fixed";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const urgencyOptions = [
    { id: 'all', label: appLanguage === 'ms' ? 'Semua Pakej' : 'All Packages' },
    { id: 'bajet', label: RESUME_BUDGET_LABEL },
    { id: 'normal', label: appLanguage === 'ms' ? 'Tak Urgent' : 'Not Urgent' },
    { id: 'semi', label: 'Semi Urgent' },
    { id: 'urgent', label: 'Urgent' },
    { id: 'super', label: 'Super Urgent' },
  ];

  // Derive statistics from reconciled history to prevent duplicate counts
  const reconciledHistory = reconcileOrdersByUniqueId(history);
  const activeOrders = reconciledHistory.filter(order => isActivePendingOrder(order));
  const totalPendingCount = activeOrders.length;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  const tomorrowStart = new Date();
  tomorrowStart.setDate(tomorrowStart.getDate() + 1);
  tomorrowStart.setHours(0, 0, 0, 0);
  const tomorrowEnd = new Date();
  tomorrowEnd.setDate(tomorrowEnd.getDate() + 1);
  tomorrowEnd.setHours(23, 59, 59, 999);

  const todayPendingCount = activeOrders.filter(o => {
    const ts = getOrderDueTimestamp(o);
    if (!ts) return false;
    return ts <= todayEnd.getTime();
  }).length;

  const tomorrowPendingCount = activeOrders.filter(o => {
    const ts = getOrderDueTimestamp(o);
    if (!ts) return false;
    return ts >= tomorrowStart.getTime() && ts <= tomorrowEnd.getTime();
  }).length;

  const analysisToday = analysisIncome
    ? (analysisIncome.get(revenueDay) ?? { count: 0, value: 0 })
    : getAnalysisOrderValue(reconciledHistory, deletedOrderIds, revenueDay);

  const currentMonthPrefix = revenueDay.slice(0, 7);
  const analysisMonth = analysisIncome
    ? sumAnalysisIncomeForMonth(analysisIncome, currentMonthPrefix)
    : getAnalysisMonthValue(reconciledHistory, deletedOrderIds, currentMonthPrefix);

  const monthNamesMsShort = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
  const monthNamesEnShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [monthYearStr, monthNumStr] = currentMonthPrefix.split('-');
  const monthIdx = Math.max(0, Math.min(11, parseInt(monthNumStr || '1', 10) - 1));
  const monthLabel = `${(appLanguage === 'ms' ? monthNamesMsShort : monthNamesEnShort)[monthIdx]} ${monthYearStr}`;
  const monthlyProgressPct = monthlyGoal > 0 ? (analysisMonth.value / monthlyGoal) * 100 : 0;
  const clampedMonthlyPct = Math.min(100, Math.max(0, monthlyProgressPct));
  const isGoalReached = monthlyGoal > 0 && analysisMonth.value >= monthlyGoal;

  const handleSaveGoal = () => {
    const parsed = Number(goalInput);
    if (Number.isFinite(parsed) && parsed > 0) {
      const cleanGoal = Math.round(parsed * 100) / 100;
      setMonthlyGoal(cleanGoal);
      safeSetLocalStorage('monthly_income_goal', String(cleanGoal));
    }
    setIsEditingGoal(false);
  };

  return (
    <div className="flex flex-col p-2.5 sm:p-3.5 space-y-2 pb-[calc(env(safe-area-inset-bottom)+4.75rem)] animate-fade-in">
      
      {/* 1. Header & Welcome Area */}
      <div className="flex items-baseline justify-between px-0.5">
        <h2 className="text-base sm:text-lg font-black tracking-tight text-text leading-tight">
          {appLanguage === 'ms' ? 'Selamat Kembali!' : 'Welcome Back!'}
        </h2>
        <span className="text-[10px] text-subtext/80 font-medium">
          {appLanguage === 'ms' ? 'Ringkasan Tempahan' : 'Order Overview'}
        </span>
      </div>

      {/* 2. Order Statistics Overview - 3-Column Compact Card Grid */}
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
        {/* Card 1: All Pending */}
        <button
          onClick={() => {
            setHistoryDeliveryFilter('pending');
            setHistoryPendingTimeFilter('all');
            changeTab('history');
          }}
          className="w-full min-w-0 text-left bg-primary/10 dark:bg-primary/5 border border-primary/15 dark:border-primary/950 rounded-xl p-2 flex flex-col justify-between gap-1 min-h-[56px] relative overflow-hidden hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
        >
          <div className="flex items-center gap-1 min-w-0">
            <Hourglass className="w-3 h-3 text-primary shrink-0" />
            <span className="text-[9px] font-black uppercase tracking-wider text-primary truncate">
              {appLanguage === 'ms' ? 'Belum Siap' : 'Pending'}
            </span>
          </div>
          <div className="flex items-baseline gap-1 min-w-0">
            <span className="font-mono font-black text-xl text-primary leading-none">
              {totalPendingCount}
            </span>
            <span className="text-[8px] text-subtext/70 font-semibold leading-none truncate">
              {appLanguage === 'ms' ? 'aktif' : 'active'}
            </span>
          </div>
        </button>

        {/* Card 2: Due Today */}
        <button
          onClick={() => {
            setHistoryDeliveryFilter('pending');
            setHistoryPendingTimeFilter('today');
            changeTab('history');
          }}
          className="w-full min-w-0 text-left bg-rose-500/10 dark:bg-rose-500/5 border border-rose-100 dark:border-rose-950/50 rounded-xl p-2 flex flex-col justify-between gap-1 min-h-[56px] relative overflow-hidden hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
        >
          <div className="flex items-start gap-1 w-full min-w-0">
            <AlertCircle className="w-3 h-3 text-rose-500 shrink-0 mt-px" />
            <span className="text-[9px] font-black uppercase tracking-normal sm:tracking-wider leading-tight text-rose-600 dark:text-rose-400 break-words min-w-0">
              {appLanguage === 'ms' ? 'Hari Ini & Lewat' : 'Today & Overdue'}
            </span>
          </div>
          <div className="flex items-baseline gap-1 min-w-0">
            <span className="font-mono font-black text-xl text-rose-600 dark:text-rose-400 leading-none">
              {todayPendingCount}
            </span>
            <span className="text-[8px] text-subtext/70 font-semibold leading-none truncate">
              {appLanguage === 'ms' ? 'tempahan' : 'orders'}
            </span>
          </div>
        </button>

        {/* Card 3: Due Tomorrow */}
        <button
          onClick={() => {
            setHistoryDeliveryFilter('pending');
            setHistoryPendingTimeFilter('tomorrow');
            changeTab('history');
          }}
          className="w-full min-w-0 text-left bg-amber-500/10 dark:bg-amber-500/5 border border-amber-100 dark:border-amber-950/50 rounded-xl p-2 flex flex-col justify-between gap-1 min-h-[56px] relative overflow-hidden hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
        >
          <div className="flex items-center gap-1 min-w-0">
            <Calendar className="w-3 h-3 text-amber-500 shrink-0" />
            <span className="text-[9px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400 truncate">
              {appLanguage === 'ms' ? 'Esok' : 'Tomorrow'}
            </span>
          </div>
          <div className="flex items-baseline gap-1 min-w-0">
            <span className="font-mono font-black text-xl text-amber-600 dark:text-amber-400 leading-none">
              {tomorrowPendingCount}
            </span>
            <span className="text-[8px] text-subtext/70 font-semibold leading-none truncate">
              {appLanguage === 'ms' ? 'tempahan' : 'orders'}
            </span>
          </div>
        </button>
      </div>

      {/* 2.5 Today's Revenue & Monthly Progress Card */}
      <div className="bg-emerald-500/10 dark:bg-emerald-500/5 border border-emerald-500/20 rounded-2xl p-2.5 sm:p-3 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-400 leading-none">
                {appLanguage === 'ms' ? 'Pendapatan Hari Ini' : "Today's Income"}
              </p>
              <p className="font-mono font-black text-lg sm:text-xl text-emerald-600 dark:text-emerald-400 leading-tight mt-0.5">
                RM {analysisToday.value.toFixed(2)}
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="font-mono font-bold text-xs text-text block">
              {analysisToday.count} {appLanguage === 'ms' ? 'pesanan' : 'orders'}
            </span>
          </div>
        </div>

        {/* Monthly Goal Progress */}
        <div className="mt-2 pt-2 border-t border-emerald-500/15 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setGoalInput(String(monthlyGoal));
                setIsEditingGoal(prev => !prev);
              }}
              className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-emerald-700/90 dark:text-emerald-400/90 hover:text-emerald-800 dark:hover:text-emerald-300 cursor-pointer"
              title={appLanguage === 'ms' ? 'Ubah sasaran bulanan' : 'Edit monthly goal'}
            >
              <span>{appLanguage === 'ms' ? `Sasaran ${monthLabel}` : `${monthLabel} Goal`}</span>
              <Pencil className="w-2.5 h-2.5 opacity-75" />
            </button>
            <div className="flex items-center gap-1 font-mono text-[10px] font-bold">
              <span className="text-emerald-700 dark:text-emerald-300">
                RM {analysisMonth.value.toFixed(0)}
              </span>
              <span className="text-subtext/70">
                / RM {monthlyGoal.toFixed(0)}
              </span>
              <span
                className={cn(
                  "px-1.5 py-0.5 rounded text-[9px] font-black leading-none",
                  isGoalReached
                    ? "bg-emerald-600 text-white"
                    : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                )}
              >
                {Math.round(monthlyProgressPct)}%
              </span>
            </div>
          </div>

          <div className="h-1.5 w-full rounded-full bg-emerald-500/15 dark:bg-emerald-500/10 overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-500",
                isGoalReached ? "bg-emerald-600 dark:bg-emerald-400" : "bg-emerald-500"
              )}
              style={{ width: `${clampedMonthlyPct}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[9px] font-semibold text-subtext/80 leading-none pt-0.5">
            <span>
              {analysisMonth.count} {appLanguage === 'ms' ? 'pesanan bulan ini' : 'orders this month'}
            </span>
            <span>
              {isGoalReached
                ? (appLanguage === 'ms' ? 'Sasaran tercapai!' : 'Goal reached!')
                : (appLanguage === 'ms'
                    ? `Baki RM ${Math.max(0, monthlyGoal - analysisMonth.value).toFixed(0)}`
                    : `RM ${Math.max(0, monthlyGoal - analysisMonth.value).toFixed(0)} left`)}
            </span>
          </div>

          {isEditingGoal && (
            <div className="flex items-center gap-1.5 pt-1 animate-fade-in">
              <div className="relative flex-1">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-black text-emerald-700 dark:text-emerald-400">
                  RM
                </span>
                <input
                  type="number"
                  min="1"
                  step="50"
                  value={goalInput}
                  onChange={(e) => setGoalInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveGoal();
                    if (e.key === 'Escape') setIsEditingGoal(false);
                  }}
                  aria-label={appLanguage === 'ms' ? 'Sasaran pendapatan bulanan (RM)' : 'Monthly income goal (RM)'}
                  className="w-full h-7 pl-9 pr-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-emerald-500/30 text-xs font-mono font-bold text-text outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="button"
                onClick={handleSaveGoal}
                className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] active:scale-95 transition-all cursor-pointer"
              >
                {appLanguage === 'ms' ? 'Simpan' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => setIsEditingGoal(false)}
                className="h-7 px-2 rounded-lg bg-white/80 dark:bg-zinc-800 text-subtext font-bold text-[11px] hover:text-text transition-colors cursor-pointer"
              >
                {appLanguage === 'ms' ? 'Batal' : 'Cancel'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 3. Re-designed ETA Calculator Card (Highly Compact) */}
      <div className="bg-surface rounded-2xl p-2.5 sm:p-3 border border-gray-100/60 shadow-sm space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center text-text gap-1.5">
            <div className="p-1 bg-primary/10 rounded text-primary">
              <Calculator className="w-3.5 h-3.5 text-primary" />
            </div>
            <h3 className="font-black tracking-tight text-[10px] sm:text-xs text-text uppercase">
              {appLanguage === 'ms' ? 'Kira Anggaran Masa Siap' : 'Calculate Ready Time'}
            </h3>
          </div>
          {(calcUrgency !== 'all' || superHours !== 2) && (
            <button
              onClick={() => {
                setCalcUrgency('all');
                setSuperHours(2);
              }}
              className="flex items-center justify-center p-1 text-primary bg-primary/5 hover:bg-primary/10 rounded-full active:scale-95 transition-all cursor-pointer"
              title="Reset"
            >
              <RefreshCcw className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Urgency selector strip */}
        <div role="group" aria-label={appLanguage === 'ms' ? 'Tapis anggaran mengikut pakej' : 'Filter estimates by package'} className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {urgencyOptions.map(opt => {
            const isSelected = calcUrgency === opt.id;
            let activeBg = "bg-primary text-white shadow-sm";
            if (isSelected) {
              if (opt.id === 'super') activeBg = "bg-rose-600 text-white shadow-sm";
              else if (opt.id === 'urgent') activeBg = "bg-orange-600 text-white shadow-sm";
              else if (opt.id === 'semi') activeBg = "bg-amber-600 text-white shadow-sm";
              else if (opt.id === 'bajet') activeBg = "bg-violet-700 text-white shadow-sm";
              else if (opt.id !== 'all') activeBg = "bg-emerald-600 text-white shadow-sm";
            }
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setCalcUrgency(opt.id)}
                className={cn(
                  "min-h-[44px] rounded-lg border border-transparent px-2 py-1.5 text-[11px] font-bold leading-tight transition-colors cursor-pointer text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  isSelected 
                    ? activeBg 
                    : "bg-surface text-text border-gray-200/80 dark:border-zinc-700 hover:border-primary/40"
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Super Urgent hours controller */}
        <div className={cn(
          "overflow-hidden transition-all duration-200 ease-out",
          calcUrgency === 'super' ? "max-h-12 opacity-100" : "!mt-0 max-h-0 opacity-0 pointer-events-none"
        )}>
          <div className="flex justify-center items-center gap-3 bg-gray-50/50 dark:bg-zinc-900/20 p-1 rounded-xl border border-gray-100/50">
            <button 
              onClick={() => setSuperHours(h => Math.max(1, h - 1))}
              className="w-6 h-6 bg-white dark:bg-zinc-800 rounded-full flex items-center justify-center shadow-sm text-text border border-gray-100/50 active:scale-95 transition-transform cursor-pointer"
            >
              <Minus className="w-3 h-3 stroke-[2.5]" />
            </button>
            <div className="flex items-center gap-1">
               <span className="font-black text-sm text-primary">{superHours}</span>
               <span className="text-[9px] font-black tracking-widest uppercase text-subtext">{appLanguage === 'ms' ? 'Jam' : 'Hours'}</span>
            </div>
            <button 
              onClick={() => setSuperHours(h => h + 1)}
              className="w-6 h-6 bg-white dark:bg-zinc-800 rounded-full flex items-center justify-center shadow-sm text-text border border-gray-100/50 active:scale-95 transition-transform cursor-pointer"
            >
              <Plus className="w-3 h-3 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* Output Area */}
        <div className="relative">
          <span className="absolute top-2 left-2.5 text-[8px] font-black uppercase tracking-widest text-subtext/75 flex items-center">
            <Clock className="w-2.5 h-2.5 mr-1 text-primary" />
            {appLanguage === 'ms' ? 'Format Anggaran Siap' : 'Formatted Ready Times'}
          </span>
          <div 
            className="w-full pt-8 pb-3.5 px-3 pr-10 rounded-xl bg-white dark:bg-[#1C1C1E] border border-gray-100 dark:border-zinc-800/80 shadow-inner text-[11px] text-text font-medium leading-relaxed min-h-[44px] select-text font-sans space-y-2.5"
          >
            {eta.split('\n').filter(Boolean).map((line, index) => (
              <div key={index} className="[overflow-wrap:anywhere] pr-1">
                <span className="font-bold">{line.slice(0, line.indexOf(':') + 1)}</span>{line.slice(line.indexOf(':') + 1)}
              </div>
            ))}
          </div>
          <button 
            onClick={handleCopy}
            className="absolute top-1.5 right-1.5 w-6 h-6 bg-surface hover:bg-gray-200 border border-gray-100 dark:border-zinc-800 rounded-full flex items-center justify-center text-primary shadow-sm active:scale-90 transition-all cursor-pointer"
            title={appLanguage === 'ms' ? 'Salin anggaran' : 'Copy estimates'}
            aria-label={appLanguage === 'ms' ? 'Salin anggaran' : 'Copy estimates'}
          >
            {copied ? <Check className="w-3 text-emerald-500" /> : <Copy className="w-3" />}
          </button>
        </div>
      </div>
    </div>
  );
}
