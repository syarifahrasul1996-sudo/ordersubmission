import React, { useState } from 'react';
import { 
  Home, 
  History, 
  BarChart3, 
  MoreHorizontal,
  Plus
} from 'lucide-react';
import { useAppContext } from '../AppContext';
import { cn } from '../cn';
import { NewOrderModal } from './NewOrderModal';

export function BottomNavigation() {
  const { 
    viewStack, 
    changeTab,
    appLanguage 
  } = useAppContext();
  
  const [showAddMenu, setShowAddMenu] = useState(false);
  
  // Get the active tab (the top-most view in the viewStack)
  const currentView = viewStack[viewStack.length - 1];

  // Only show the bottom navigation bar on the top-level tab views
  const tabViews = ['home', 'history', 'customer-info', 'dashboard', 'others'];
  if (!tabViews.includes(currentView)) return null;

  return (
    <>
      <nav aria-label={appLanguage === 'ms' ? 'Navigasi utama' : 'Main navigation'} className="w-full bg-white dark:bg-zinc-900 border-t border-gray-100 dark:border-zinc-800 px-2 pt-0.5 pb-[max(0.125rem,env(safe-area-inset-bottom,0px))] grid grid-cols-5 items-center overscroll-none">
        {/* TAB 1: HOME */}
        <button
          onClick={() => changeTab('home')}
          className={cn(
            "flex h-11 min-w-0 flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 cursor-pointer",
            currentView === 'home' ? "text-primary font-black" : "text-subtext/70 dark:text-zinc-500 font-medium"
          )}
          id="btn-nav-home"
          aria-current={currentView === 'home' ? 'page' : undefined}
        >
          <Home className={cn("w-5 h-5", currentView === 'home' ? "stroke-[2.5]" : "stroke-[2]")} />
          <span className="text-[9px] leading-none uppercase tracking-wide">
            {appLanguage === 'ms' ? 'Laman' : 'Home'}
          </span>
        </button>

        {/* TAB 2: ORDER */}
        <button
          onClick={() => changeTab('history')}
          className={cn(
            "flex h-11 min-w-0 flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 cursor-pointer",
            currentView === 'history' ? "text-primary font-black" : "text-subtext/70 dark:text-zinc-500 font-medium"
          )}
          id="btn-nav-orders"
          aria-current={currentView === 'history' ? 'page' : undefined}
        >
          <History className={cn("w-5 h-5", currentView === 'history' ? "stroke-[2.5]" : "stroke-[2]")} />
          <span className="text-[9px] leading-none uppercase tracking-wide">
            {appLanguage === 'ms' ? 'Tempahan' : 'Orders'}
          </span>
        </button>

        {/* TAB 3: PLUS (+) BUTTON FOR ADD ORDER */}
        <div className="flex min-w-0 justify-center">
          <button
            onClick={() => setShowAddMenu(true)}
            className="size-11 bg-primary text-white rounded-full flex items-center justify-center shadow-sm active:scale-90 transition-transform cursor-pointer hover:bg-primary/95"
            id="btn-nav-add"
            aria-label="Add Order"
            title="Add Order"
          >
            <Plus className="size-6 stroke-[2.75]" />
          </button>
        </div>

        {/* TAB 4: BUSINESS ANALYTICS */}
        <button
          onClick={() => changeTab('dashboard')}
          className={cn(
            "flex h-11 min-w-0 flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 cursor-pointer",
            currentView === 'dashboard' ? "text-primary font-black" : "text-subtext/70 dark:text-zinc-500 font-medium"
          )}
          id="btn-nav-analytics"
          aria-current={currentView === 'dashboard' ? 'page' : undefined}
        >
          <BarChart3 className={cn("w-5 h-5", currentView === 'dashboard' ? "stroke-[2.5]" : "stroke-[2]")} />
          <span className="text-[9px] leading-none uppercase tracking-wide">
            {appLanguage === 'ms' ? 'Analisis' : 'Analytics'}
          </span>
        </button>

        {/* TAB 5: OTHERS */}
        <button
          onClick={() => changeTab('others')}
          className={cn(
            "flex h-11 min-w-0 flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 cursor-pointer",
            currentView === 'others' ? "text-primary font-black" : "text-subtext/70 dark:text-zinc-500 font-medium"
          )}
          id="btn-nav-others"
          aria-current={currentView === 'others' ? 'page' : undefined}
        >
          <MoreHorizontal className={cn("w-5 h-5", currentView === 'others' ? "stroke-[2.5]" : "stroke-[2]")} />
          <span className="text-[9px] leading-none uppercase tracking-wide">
            {appLanguage === 'ms' ? 'Lain-lain' : 'Others'}
          </span>
        </button>
      </nav>

      {/* Shared New Order Options Modal */}
      <NewOrderModal 
        isOpen={showAddMenu} 
        onClose={() => setShowAddMenu(false)} 
      />
    </>
  );
}
