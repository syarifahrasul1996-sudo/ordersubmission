import { RESUME_BUDGET_HOURS, RESUME_BUDGET_LABEL } from '../utils/resumePricing';
import React from 'react';
import { cn } from '../cn';
import { useAppContext } from '../AppContext';

interface UrgencyGridProps {
  mode: 'new' | 'edit' | 'surat' | 'lain-lain';
  compact?: boolean;
}

export function UrgencyGrid({ mode, compact = false }: UrgencyGridProps) {
  const { state, setState, appLanguage } = useAppContext();

  const handleSelect = (urgency: string, hours: number, subType?: string) => {
    setState(prev => ({ 
      ...prev, 
      urgency, 
      baseHours: hours,
      ...(subType ? { subType } : {})
    }));
  };

  if (mode === 'edit') {
    return (
      <div className="grid grid-cols-2 gap-2 sm:gap-2.5" role="radiogroup">
        <button 
          onClick={() => handleSelect('super', 1, 'Super Urgent')}
          className={cn(
            "col-span-2 h-[58px] rounded-[14px] flex items-center justify-between px-4 sm:px-5 transition-all active:scale-[0.98]",
            state.urgency === 'super' 
              ? "bg-super text-white shadow-[0_6px_14px_-3px_rgba(225,29,72,0.4)]" 
              : "bg-surface text-text hover:bg-gray-200/50 dark:hover:bg-gray-800/40"
          )}
        >
          <span className="font-black text-sm sm:text-base">Super Urgent</span>
          <span className={cn("px-2.5 py-1 rounded-lg text-[10px] sm:text-[10px] font-black leading-none", state.urgency === 'super' ? "bg-white/20" : "bg-white/60")}>{appLanguage === 'ms' ? '1 Jam' : '1 Hour'}</span>
        </button>
        <button 
          onClick={() => handleSelect('urgent', 24, 'Urgent')}
          className={cn(
            "col-span-2 h-[58px] rounded-[14px] flex items-center justify-between px-4 sm:px-5 transition-all active:scale-[0.98]",
            state.urgency === 'urgent' 
              ? "bg-urgent text-white shadow-[0_6px_14px_-3px_rgba(234,88,12,0.4)]" 
              : "bg-surface text-text hover:bg-gray-200/50 dark:hover:bg-gray-800/40"
          )}
        >
          <span className="font-black text-sm sm:text-base">Urgent</span>
          <span className={cn("px-2.5 py-1 rounded-lg text-[10px] sm:text-[10px] font-black leading-none", state.urgency === 'urgent' ? "bg-white/20" : "bg-white/60")}>{appLanguage === 'ms' ? '24 Jam' : '24 Hours'}</span>
        </button>
      </div>
    );
  }

  const configs = {
    new: [ {id:'super', h:2, l:'Super Urgent', s: appLanguage === 'ms' ? '2 Jam' : '2 Hours'}, {id:'urgent', h:24, l:'Urgent', s: appLanguage === 'ms' ? '24 Jam' : '24 Hours'}, {id:'semi', h:48, l:'Semi Urgent', s: appLanguage === 'ms' ? '2 Hari' : '2 Days'}, {id:'noturgent', h:72, l: appLanguage === 'ms' ? 'Tak Urgent' : 'Not Urgent', s: appLanguage === 'ms' ? '3 Hari' : '3 Days'}, {id:'bajet', h:RESUME_BUDGET_HOURS, l:RESUME_BUDGET_LABEL, s:appLanguage === 'ms' ? '7 Hari' : '7 Days'} ],
    surat: [ {id:'super', h:1, l:'Super', s: appLanguage === 'ms' ? '1 Jam' : '1 Hour'}, {id:'urgent', h:24, l:'Urgent', s: appLanguage === 'ms' ? '24 Jam' : '24 Hours'}, {id:'semi', h:48, l:'Semi', s: appLanguage === 'ms' ? '2 Hari' : '2 Days'}, {id:'noturgent', h:72, l: appLanguage === 'ms' ? 'Tak Urgent' : 'Not Urgent', s: appLanguage === 'ms' ? '3 Hari' : '3 Days'} ],
    'lain-lain': [ {id:'super', h:1, l:'Super', s: appLanguage === 'ms' ? '1 Jam' : '1 Hour'}, {id:'urgent', h:24, l:'Urgent', s: appLanguage === 'ms' ? '24 Jam' : '24 Hours'}, {id:'semi', h:48, l:'Semi', s: appLanguage === 'ms' ? '2 Hari' : '2 Days'}, {id:'noturgent', h:72, l: appLanguage === 'ms' ? 'Tak Urgent' : 'Not Urgent', s: appLanguage === 'ms' ? '3 Hari' : '3 Days'} ]
  };

  const options = configs[mode];

  return (
    <div className={cn("grid gap-2 sm:gap-2.5", compact && mode === "new" ? "grid-cols-6" : "grid-cols-2")} role="radiogroup">
      {options.map(opt => {
        const isSelected = state.urgency === opt.id;
        let bgClass = "bg-surface text-text hover:bg-gray-200/50 dark:hover:bg-gray-800/40";
        let shadowClass = "";
        
        if (isSelected) {
          if (opt.id === 'super') {
            bgClass = "bg-super text-white";
            shadowClass = "shadow-[0_6px_14px_-3px_rgba(225,29,72,0.4)]";
          } else if (opt.id === 'urgent') {
            bgClass = "bg-urgent text-white";
            shadowClass = "shadow-[0_6px_14px_-3px_rgba(234,88,12,0.4)]";
          } else if (opt.id === 'semi') {
            bgClass = "bg-semi text-white";
            shadowClass = "shadow-[0_6px_14px_-3px_rgba(217,119,6,0.4)]";
          } else if (opt.id === 'bajet') {
            bgClass = "bg-violet-700 text-white";
            shadowClass = "shadow-[0_6px_14px_-3px_rgba(109,40,217,0.4)]";
          } else {
            bgClass = "bg-noturgent text-white";
            shadowClass = "shadow-[0_6px_14px_-3px_rgba(5,150,105,0.4)]";
          }
        }

        return (
          <button 
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => handleSelect(opt.id, opt.h)}
            className={cn(
              "rounded-[14px] flex flex-col items-center justify-center transition-all active:scale-[0.98] text-center",
              compact ? "min-h-12 px-1 py-1" : "h-[58px] sm:h-[62px]",
              bgClass,
              ((compact && mode === 'new') || opt.id === 'bajet') && 'col-span-2',
              compact && mode === 'new' && opt.id === 'noturgent' && 'col-start-2',
              shadowClass
            )}
          >
            <span className={cn("font-black leading-tight", compact ? "text-xs sm:text-sm" : "text-sm sm:text-base")}>{opt.l}</span>
            <span className="text-[10px] sm:text-[10px] font-black opacity-60 uppercase tracking-tight mt-0.5">{opt.s}</span>
          </button>
        )
      })}
    </div>
  );
}
