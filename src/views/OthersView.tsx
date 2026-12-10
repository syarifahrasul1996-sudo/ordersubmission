import React, { useEffect, useState } from 'react';
import { Bell, ChevronRight, Database, ExternalLink, FileDown, FolderOpen, Languages, Moon, Sun, WifiOff } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { cn } from '../cn';
import {
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SCRIPT_URL,
  getScriptSecret,
  postToGoogleScript,
  getAnnualSheets,
  getSpreadsheetUrl,
  resolveSpreadsheetIdForYear,
} from '../utils/cloudConfig';

const directoryKey = 'order-template-directory';
const resourceKey = 'order-resource-shortcuts';
type OrderShortcuts = { years: Record<string, string>; script: string };
const cleanId = (value: unknown) => typeof value === 'string' && /^[\w-]{20,}$/.test(value) ? value : '';
function readOrderShortcuts(raw: unknown): OrderShortcuts {
  const record = raw && typeof raw === 'object' ? raw as { years?: Record<string, unknown>; script?: unknown } : {};
  return {
    years: Object.fromEntries(['2024', '2025', '2026', '2027'].flatMap(year => {
      const id = cleanId(record.years?.[year]);
      return id ? [[year, id]] : [];
    })),
    script: cleanId(record.script),
  };
}
const card = 'rounded-2xl border border-gray-100/60 dark:border-zinc-800 bg-surface px-3';
const row = 'flex min-h-12 w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm font-bold text-text';

function directoryUrl(input: string) {
  try {
    const url = new URL(input.trim());
    if (url.origin !== 'https://docs.google.com' || url.username || url.password) return '';
    const match = /^\/spreadsheets\/d\/([\w-]{20,})(?:\/edit)?\/?$/.exec(url.pathname);
    return match ? `https://docs.google.com/spreadsheets/d/${match[1]}/edit` : '';
  } catch {
    return '';
  }
}

export function OthersView() {
  const { theme, toggleTheme, appLanguage, toggleLanguage, isOnline, queueSize, changeTab, pushView, state, viewStack } = useAppContext();
  const ms = appLanguage === 'ms';
  const [annualSheets, setAnnualSheets] = useState(() => getAnnualSheets());
  const [directory, setDirectory] = useState(() => {
    try { return directoryUrl(localStorage.getItem(directoryKey) || ''); } catch { return ''; }
  });
  const [resources, setResources] = useState<OrderShortcuts>(() => {
    try { return readOrderShortcuts(JSON.parse(localStorage.getItem(resourceKey) || '{}')); }
    catch { return readOrderShortcuts(null); }
  });
  const [pendingResources, setPendingResources] = useState<(OrderShortcuts & { directory: string }) | null>(null);
  const [resourceError, setResourceError] = useState(false);
  const [builtInDirectory, setBuiltInDirectory] = useState('');
  const [builtInOrderLists, setBuiltInOrderLists] = useState<OrderShortcuts>(() => readOrderShortcuts(null));
  const directoryHref = builtInDirectory || directory;
  const isOthersVisible = viewStack[viewStack.length - 1] === 'others';
  useEffect(() => {
    let cancelled = false;
    if (!isOthersVisible || !isOnline || !getScriptSecret()) return;
    // This uses the same private credentials as the existing Order List sync.
    // No directory URL or credentials are bundled with public client code.
    void postToGoogleScript(DEFAULT_SCRIPT_URL, { action: 'get_template_directory' })
      .then(result => {
        if (!cancelled && result.status === 'success' && typeof result.url === 'string') {
          setBuiltInDirectory(directoryUrl(result.url));
          setBuiltInOrderLists(readOrderShortcuts(result.orderShortcuts));
        }
      })
      .catch(() => { /* Keep any existing device shortcut as a fallback. */ });
    return () => { cancelled = true; };
  }, [isOthersVisible, isOnline]);

  const [directoryInput, setDirectoryInput] = useState('');
  const [editingDirectory, setEditingDirectory] = useState(false);
  const [directoryError, setDirectoryError] = useState('');

  useEffect(() => {
    const refresh = () => setAnnualSheets(getAnnualSheets());
    window.addEventListener('sheet-configs-updated', refresh);
    return () => window.removeEventListener('sheet-configs-updated', refresh);
  }, []);

  useEffect(() => {
    const openSetup = () => {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const id = cleanId(hash.get('direktori-template'));
      const bundle = readOrderShortcuts({
        years: Object.fromEntries(['2024', '2025', '2026', '2027'].map(year => [year, hash.get('list-' + year)])),
        script: hash.get('script-editor'),
      });
      const hasBundle = Object.keys(bundle.years).length > 0 || Boolean(bundle.script);
      if (!id && !hasBundle) return;
      const url = id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : '';
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      if (hasBundle) {
        setPendingResources({ ...bundle, directory: url });
        setResourceError(false);
      } else {
        setDirectoryInput(url);
        setDirectoryError('');
        setEditingDirectory(true);
      }
      changeTab('others');
    };
    openSetup();
    window.addEventListener('hashchange', openSetup);
    return () => window.removeEventListener('hashchange', openSetup);
  }, [changeTab]);

  const year = String(new Date().getFullYear());
  const activeSpreadsheetId = resolveSpreadsheetIdForYear(year, state.spreadsheetId?.trim() || DEFAULT_SPREADSHEET_ID);
  const activeSheetUrl = getSpreadsheetUrl(activeSpreadsheetId);
  const shortcutsByYear = ['2024', '2025', '2026', '2027'].flatMap(y => {
    const configured = annualSheets.find(s => s.year === y)?.spreadsheetId?.trim();
    // Older defaults used the same 2026 workbook as a placeholder for every year.
    const id = builtInOrderLists.years[y] || resources.years[y] || (configured !== DEFAULT_SPREADSHEET_ID || y === '2026' ? configured : '') || '';
    return id ? [{ year: y, id }] : [];
  });
  const availableScript = builtInOrderLists.script || resources.script;
  const saveResources = () => {
    if (!pendingResources) return;
    const next = { years: { ...resources.years, ...pendingResources.years }, script: pendingResources.script || resources.script };
    try {
      localStorage.setItem(resourceKey, JSON.stringify(next));
      if (pendingResources.directory) localStorage.setItem(directoryKey, pendingResources.directory);
      setResources(next);
      if (pendingResources.directory) setDirectory(pendingResources.directory);
      setPendingResources(null);
    } catch {
      setResourceError(true);
    }
  };

  const saveDirectory = (event: React.FormEvent) => {
    event.preventDefault();
    const next = directoryUrl(directoryInput);
    if (!next) {
      setDirectoryError(ms ? 'Masukkan pautan Google Sheets yang sah.' : 'Enter a valid Google Sheets link.');
      return;
    }
    try {
      localStorage.setItem(directoryKey, next);
    } catch {
      setDirectoryError(ms ? 'Pelayar tidak dapat menyimpan pautan.' : 'This browser could not save the link.');
      return;
    }
    setDirectory(next);
    setEditingDirectory(false);
    setDirectoryError('');
  };

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-5 pb-[calc(env(safe-area-inset-bottom)+4.75rem)] animate-fade-in">
      {(!isOnline || queueSize > 0) && (
        <p role="status" className="flex items-center gap-2 rounded-2xl bg-amber-500/10 border border-amber-500/20 p-3 text-xs font-semibold text-amber-800 dark:text-amber-300">
          <WifiOff className="h-4 w-4 shrink-0 text-amber-600" />
          {!isOnline ? (ms ? 'Tiada internet.' : 'Offline.') : null}
          {queueSize > 0 ? (ms ? `${queueSize} perubahan belum disegerakkan.` : `${queueSize} changes waiting to sync.`) : null}
        </p>
      )}

      {pendingResources && (
        <section className={card + ' py-3 space-y-2'}>
          <p className="text-sm font-bold text-text">{ms ? 'Simpan pautan pada peranti ini?' : 'Save these shortcuts on this device?'}</p>
          <p className="text-xs text-subtext">
            {[...Object.keys(pendingResources.years).map(y => 'Order List ' + y),
              ...(pendingResources.directory ? ['Direktori Template'] : []),
              ...(pendingResources.script ? ['Apps Script'] : [])].join(' · ')}
          </p>
          {resourceError && <p role="alert" className="text-xs text-red-600">{ms ? 'Pelayar tidak dapat menyimpan pautan.' : 'This browser could not save the links.'}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={saveResources} className="min-h-10 rounded-xl bg-primary px-3 text-xs font-bold text-white">{ms ? 'Simpan pautan' : 'Save shortcuts'}</button>
            <button type="button" onClick={() => setPendingResources(null)} className="min-h-10 px-3 text-xs font-bold text-text">{ms ? 'Batal' : 'Cancel'}</button>
          </div>
        </section>
      )}

      {/* Main Settings Group */}
      <div className="space-y-1.5">
        <h2 className="px-1 text-[10px] font-black uppercase tracking-widest text-subtext">
          {appLanguage === 'ms' ? 'Sistem & Keutamaan' : 'System & Preferences'}
        </h2>
        <div className="bg-surface rounded-2xl border border-gray-100/60 dark:border-zinc-800 p-2 space-y-1 shadow-sm">
          {/* Language Row */}
          <div className="flex items-center justify-between p-2 rounded-xl hover:bg-gray-50/50 dark:hover:bg-zinc-900/50 transition-colors">
            <span className="text-xs font-bold text-text flex items-center gap-2">
              <Languages className="w-4 h-4 text-primary" />
              {appLanguage === 'ms' ? 'Bahasa Aplikasi' : 'App Language'}
            </span>
            <div className="flex bg-gray-100 dark:bg-zinc-800 p-0.5 rounded-lg border border-gray-100/30">
              <button
                onClick={() => appLanguage !== 'en' && toggleLanguage()}
                className={cn(
                  "px-3 py-1 rounded-md text-[10px] font-black uppercase transition-all cursor-pointer",
                  appLanguage === 'en' 
                    ? "bg-white dark:bg-zinc-700 text-text shadow-sm" 
                    : "text-subtext opacity-75 active:opacity-100"
                )}
              >
                EN
              </button>
              <button
                onClick={() => appLanguage !== 'ms' && toggleLanguage()}
                className={cn(
                  "px-3 py-1 rounded-md text-[10px] font-black uppercase transition-all cursor-pointer",
                  appLanguage === 'ms' 
                    ? "bg-white dark:bg-zinc-700 text-text shadow-sm" 
                    : "text-subtext opacity-75 active:opacity-100"
                )}
              >
                BM
              </button>
            </div>
          </div>

          {/* Theme Row */}
          <div className="flex items-center justify-between p-2 rounded-xl hover:bg-gray-50/50 dark:hover:bg-zinc-900/50 transition-colors">
            <span className="text-xs font-bold text-text flex items-center gap-2">
              {theme === 'dark' ? <Moon className="w-4 h-4 text-amber-500" /> : <Sun className="w-4 h-4 text-amber-500" />}
              {appLanguage === 'ms' ? 'Tema Aplikasi' : 'App Theme'}
            </span>
            <div className="flex bg-gray-100 dark:bg-zinc-800 p-0.5 rounded-lg border border-gray-100/30">
              <button
                onClick={() => theme !== 'light' && toggleTheme()}
                className={cn(
                  "px-3 py-1 rounded-md text-[10px] font-black transition-all cursor-pointer",
                  theme === 'light' 
                    ? "bg-white dark:bg-zinc-700 text-text shadow-sm" 
                    : "text-subtext opacity-75 active:opacity-100"
                )}
              >
                {appLanguage === 'ms' ? 'Cerah' : 'Light'}
              </button>
              <button
                onClick={() => theme !== 'dark' && toggleTheme()}
                className={cn(
                  "px-3 py-1 rounded-md text-[10px] font-black transition-all cursor-pointer",
                  theme === 'dark' 
                    ? "bg-white dark:bg-zinc-700 text-text shadow-sm" 
                    : "text-subtext opacity-75 active:opacity-100"
                )}
              >
                {appLanguage === 'ms' ? 'Gelap' : 'Dark'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <h2 className="px-1 text-[10px] font-black uppercase tracking-widest text-subtext">{ms ? 'Pautan & Alat' : 'Links & Tools'}</h2>
        <div className={card + ' divide-y divide-gray-100/60 dark:divide-zinc-800 py-1'}>
          <div>
            <div className="flex items-center">
              {directoryHref ? (
                <a href={directoryHref} target="_blank" rel="noopener noreferrer" className={row + ' flex-1'}>
                  <FolderOpen className="h-4 w-4 text-primary" />
                  {ms ? 'Direktori Template' : 'Template Directory'}
                  <ExternalLink className="ml-auto h-4 w-4 text-subtext" />
                </a>
              ) : (
                <button type="button" className={row} onClick={() => { setDirectoryInput(''); setDirectoryError(''); setEditingDirectory(!editingDirectory); }} aria-expanded={editingDirectory}>
                  <FolderOpen className="h-4 w-4 text-primary" />
                  {ms ? 'Direktori Template' : 'Template Directory'}
                  <span className="ml-auto text-xs text-primary">{ms ? 'Tambah pautan' : 'Add link'}</span>
                </button>
              )}
              {directory && !builtInDirectory && <button type="button" className="ml-1 min-h-11 px-2 text-xs font-bold text-primary" onClick={() => { setDirectoryInput(directory); setDirectoryError(''); setEditingDirectory(!editingDirectory); }} aria-expanded={editingDirectory}>{ms ? 'Edit pautan' : 'Edit link'}</button>}
            </div>
            {editingDirectory && !builtInDirectory && (
              <form onSubmit={saveDirectory} className="space-y-2 px-2 pb-3" noValidate>
                <label htmlFor="template-directory-url" className="block text-xs font-bold text-text">{ms ? 'Pautan Google Sheets' : 'Google Sheets link'}</label>
                <input id="template-directory-url" type="url" autoComplete="off" value={directoryInput}
                  onChange={e => { setDirectoryInput(e.target.value); setDirectoryError(''); }}
                  className="min-h-10 w-full rounded-xl border border-gray-200 bg-background px-3 text-xs text-text dark:border-zinc-700" />
                {directoryError && <p role="alert" className="text-xs text-red-600">{directoryError}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <button type="submit" className="min-h-10 rounded-xl bg-primary px-3 text-xs font-bold text-white">{ms ? 'Simpan' : 'Save'}</button>
                  <button type="button" className="min-h-10 px-2 text-xs font-bold text-text" onClick={() => setEditingDirectory(false)}>{ms ? 'Batal' : 'Cancel'}</button>
                  <span className="text-[11px] text-subtext">{ms ? 'Disimpan pada peranti ini.' : 'Saved on this device.'}</span>
                </div>
              </form>
            )}
          </div>
          {activeSheetUrl && <a className={row} href={activeSheetUrl} target="_blank" rel="noopener noreferrer">
            <Database className="h-4 w-4 text-primary" /> {ms ? 'Buka Order List' : 'Open Order List'}
            <ExternalLink className="ml-auto h-4 w-4 text-subtext" />
          </a>}
          <button type="button" className={row} onClick={() => pushView('contacts-sync')}>
            <FileDown className="h-4 w-4 text-primary" /> {ms ? 'Eksport Kenalan (CSV)' : 'Export Contacts (CSV)'}
            <ChevronRight className="ml-auto h-4 w-4 text-subtext" />
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <h2 className="px-1 text-[10px] font-black uppercase tracking-widest text-subtext">{ms ? 'Arkib & Bantuan' : 'Archives & Support'}</h2>
        <div className={card + ' divide-y divide-gray-100/60 dark:divide-zinc-800 py-1'}>
          {shortcutsByYear.length > 0 && (
            <div>
              <div className={row + ' pointer-events-none'}>
                <Database className="h-4 w-4 text-primary" /> Order List 2024–2027
              </div>
              <div className="grid grid-cols-2 gap-2 px-2 pb-3 pt-1">
                {shortcutsByYear.map(s => (
                  <a key={s.year} href={getSpreadsheetUrl(s.id)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-background border border-gray-100 dark:border-zinc-800 px-3 text-xs font-bold text-primary hover:bg-gray-50">
                    Order List {s.year} <ExternalLink className="ml-auto h-3 w-3 text-subtext" />
                  </a>
                ))}
              </div>
            </div>
          )}
          {availableScript && (
            <a className={row} href={`https://script.google.com/home/projects/${availableScript}/edit`} target="_blank" rel="noopener noreferrer">
              <FolderOpen className="h-4 w-4 text-primary" /> {ms ? 'Apps Script Penyelarasan' : 'Order Sync Apps Script'}
              <ExternalLink className="ml-auto h-4 w-4 text-subtext" />
            </a>
          )}
          <details className="group">
            <summary className={row + ' cursor-pointer list-none [&::-webkit-details-marker]:hidden'}>
              <Bell className="h-4 w-4 text-primary" /> {ms ? 'Bantuan Notifikasi' : 'Notification Help'}
              <ChevronRight className="ml-auto h-4 w-4 text-subtext group-open:rotate-90 transition-transform" />
            </summary>
            <ol className="list-decimal space-y-1.5 pb-3 pl-7 pr-2 text-xs text-subtext leading-relaxed">
              <li>{ms ? 'Tekan ikon loceng, pilih Aktifkan Notifikasi, kemudian benarkan notifikasi.' : 'Open the bell menu, choose Enable Notifications, and allow notifications.'}</li>
              <li>{ms ? 'Jika notifikasi tidak muncul, semak kebenaran notifikasi pada peranti.' : 'If alerts do not appear, check notification permissions on your device.'}</li>
            </ol>
          </details>
        </div>
      </div>
    </div>
  );
}
