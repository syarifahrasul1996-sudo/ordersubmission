import React, { useEffect, useState } from 'react';
import { Bell, ChevronRight, Database, ExternalLink, FileDown, FolderOpen, Languages, Moon, Sun, WifiOff } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { cn } from '../cn';
import {
  DEFAULT_SPREADSHEET_ID,
  getAnnualSheets,
  getSpreadsheetUrl,
  resolveSpreadsheetIdForYear,
} from '../utils/cloudConfig';

const directoryKey = 'order-template-directory';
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
  const { theme, toggleTheme, appLanguage, toggleLanguage, isOnline, queueSize, changeTab, pushView, state } = useAppContext();
  const ms = appLanguage === 'ms';
  const [annualSheets, setAnnualSheets] = useState(() => getAnnualSheets());
  const [directory, setDirectory] = useState(() => {
    try { return directoryUrl(localStorage.getItem(directoryKey) || ''); } catch { return ''; }
  });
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
      const id = new URLSearchParams(window.location.hash.slice(1)).get('direktori-template');
      if (!id || !/^[\w-]{20,}$/.test(id)) return;
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      setDirectoryInput(`https://docs.google.com/spreadsheets/d/${id}/edit`);
      setDirectoryError('');
      setEditingDirectory(true);
      changeTab('others');
    };
    openSetup();
    window.addEventListener('hashchange', openSetup);
    return () => window.removeEventListener('hashchange', openSetup);
  }, [changeTab]);

  const year = String(new Date().getFullYear());
  const activeSpreadsheetId = state.spreadsheetId?.trim() || resolveSpreadsheetIdForYear(year, DEFAULT_SPREADSHEET_ID);
  const activeSheetUrl = getSpreadsheetUrl(activeSpreadsheetId);
  const archives = annualSheets.filter(s => s.spreadsheetId?.trim() && s.spreadsheetId.trim() !== activeSpreadsheetId);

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
    <div className="flex flex-col gap-4 p-4 sm:p-5 pb-6">
      {(!isOnline || queueSize > 0) && (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          <WifiOff className="h-4 w-4 shrink-0" />
          {!isOnline ? (ms ? 'Tiada internet.' : 'Offline.') : null}
          {queueSize > 0 ? (ms ? `${queueSize} perubahan belum disegerakkan.` : `${queueSize} changes waiting to sync.`) : null}
        </p>
      )}

      <section className="space-y-2">
        <h2 className="px-1 text-xs font-black uppercase tracking-wide text-subtext">{ms ? 'Pautan & Alat' : 'Links & Tools'}</h2>
        <div className={card + ' divide-y divide-gray-200/60 dark:divide-zinc-800'}>
          <div>
            <div className="flex items-center">
              {directory ? (
                <a href={directory} target="_blank" rel="noopener noreferrer" className={row + ' flex-1'}>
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
              {directory && <button type="button" className="ml-1 min-h-11 px-2 text-xs font-bold text-primary" onClick={() => { setDirectoryInput(directory); setDirectoryError(''); setEditingDirectory(!editingDirectory); }} aria-expanded={editingDirectory}>{ms ? 'Edit pautan' : 'Edit link'}</button>}
            </div>
            {editingDirectory && (
              <form onSubmit={saveDirectory} className="space-y-2 px-2 pb-3" noValidate>
                <label htmlFor="template-directory-url" className="block text-xs font-bold text-text">{ms ? 'Pautan Google Sheets' : 'Google Sheets link'}</label>
                <input id="template-directory-url" type="url" autoComplete="off" value={directoryInput}
                  onChange={e => { setDirectoryInput(e.target.value); setDirectoryError(''); }}
                  className="min-h-11 w-full rounded-lg border border-gray-300 bg-background px-2 text-base text-text dark:border-zinc-700" />
                {directoryError && <p role="alert" className="text-xs text-red-600">{directoryError}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <button type="submit" className="min-h-11 rounded-lg bg-primary px-3 text-sm font-bold text-white">{ms ? 'Simpan' : 'Save'}</button>
                  <button type="button" className="min-h-11 px-2 text-sm font-bold text-text" onClick={() => setEditingDirectory(false)}>{ms ? 'Batal' : 'Cancel'}</button>
                  <span className="text-xs text-subtext">{ms ? 'Disimpan pada peranti ini.' : 'Saved on this device.'}</span>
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
      </section>

      {/* Main Settings Group */}
      <div className="space-y-2">
        <h4 className="text-[10px] font-black uppercase tracking-widest text-subtext ml-1.5">
          {appLanguage === 'ms' ? 'Sistem & Keutamaan' : 'System & Preferences'}
        </h4>
        <div className="bg-surface rounded-2xl border border-gray-100/50 p-2.5 space-y-1.5 shadow-sm">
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


      <section className={card + ' divide-y divide-gray-200/60 dark:divide-zinc-800'}>
        {archives.length > 0 && (
          <details className="group">
            <summary className={row + ' cursor-pointer list-none [&::-webkit-details-marker]:hidden'}>
              <Database className="h-4 w-4 text-primary" /> {ms ? 'Order List Tahun Lepas' : 'Past Order Lists'}
              <ChevronRight className="ml-auto h-4 w-4 text-subtext group-open:rotate-90" />
            </summary>
            <div className="flex flex-wrap gap-2 px-2 pb-3">
              {archives.map(s => {
                const url = getSpreadsheetUrl(s.spreadsheetId);
                return url && <a key={s.year} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-background px-3 text-xs font-bold text-primary">
                  {s.year} <ExternalLink className="h-3 w-3" />
                </a>;
              })}
            </div>
          </details>
        )}
        <details className="group">
          <summary className={row + ' cursor-pointer list-none [&::-webkit-details-marker]:hidden'}>
            <Bell className="h-4 w-4 text-primary" /> {ms ? 'Bantuan Notifikasi' : 'Notification Help'}
            <ChevronRight className="ml-auto h-4 w-4 text-subtext group-open:rotate-90" />
          </summary>
          <ol className="list-decimal space-y-2 pb-3 pl-7 pr-2 text-sm text-subtext">
            <li>{ms ? 'Tekan ikon loceng, pilih Aktifkan Notifikasi, kemudian benarkan notifikasi.' : 'Open the bell menu, choose Enable Notifications, and allow notifications.'}</li>
            <li>{ms ? 'Jika notifikasi tidak muncul, semak kebenaran notifikasi pada peranti.' : 'If alerts do not appear, check notification permissions on your device.'}</li>
          </ol>
        </details>
      </section>
    </div>
  );
}
