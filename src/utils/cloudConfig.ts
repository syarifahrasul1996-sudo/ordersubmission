import { safeGetLocalStorage, safeGetLocalStorageJSON, safeSetLocalStorage, safeSetLocalStorageJSON } from './storage';
import { getFirebaseIdToken } from '../firebaseClient';
import type { OrderHistoryItem } from '../types';

export interface AnnualSheetConfig {
  year: string;
  spreadsheetId: string;
  scriptUrl: string;
}

export interface SyncedSheetConfigsPayload {
  annualSheets: AnnualSheetConfig[];
  globalScriptUrl?: string;
  updatedAt?: number;
}

export const DEFAULT_SPREADSHEET_ID = '1kUAJYUVhr9bPYErtpnohpvuGGyhBSvJyEOIyzEFivJo';

export const DEFAULT_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbw5KpBvJyFpIXmsHueg4XPSRkZ0mg6kxHqjMGp3WEs8Hx_JodvKSoKEg6RMsdH54iCa/exec';

const DEFAULT_YEARS = ['2024', '2025', '2026', '2027'];
const ORDER_LIST_2027 = '1xAVB6LASUOJpQxcDUb2O5M-wgbxX2_CiJjvW2dV5Coo';

export function getDefaultSpreadsheetIdForYear(year: string): string {
  const yr = String(year).trim();
  if (yr === '2027') return ORDER_LIST_2027;
  if (yr === '2026' || yr === '2025' || yr === '2024') {
    return DEFAULT_SPREADSHEET_ID;
  }
  return '';
}

export function extractSpreadsheetId(input: string): string {
  if (!input) return '';
  const trimmed = input.trim();
  if (trimmed.includes('docs.google.com/spreadsheets/d/')) {
    const match = trimmed.match(/\/d\/([a-zA-Z0-9-_]+)/);
    return match ? match[1] : trimmed;
  }
  return trimmed;
}

export function getSpreadsheetUrl(spreadsheetId?: string): string {
  const id = extractSpreadsheetId(spreadsheetId || '');
  return id ? `https://docs.google.com/spreadsheets/d/${id}` : '';
}

export function isValidAppsScriptUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://script.google.com/') ||
    trimmed.startsWith('http://script.google.com/')
  );
}

export function getGlobalScriptUrl(): string {
  const saved = safeGetLocalStorage('db_global_script_url');
  return saved && saved.trim() ? saved.trim() : DEFAULT_SCRIPT_URL;
}

export function setGlobalScriptUrl(url: string): void {
  safeSetLocalStorage('db_global_script_url', (url || '').trim());
}

export function getScriptSecret(): string {
  return (safeGetLocalStorage('db_script_secret') || '').trim();
}

export function setScriptSecret(secret: string): void {
  safeSetLocalStorage('db_script_secret', (secret || '').trim());
}

export function mergeMissingDefaultYears(existing: AnnualSheetConfig[]): AnnualSheetConfig[] {
  const list = Array.isArray(existing)
    ? existing.map((item) => {
        const yearStr = String(item?.year || '').trim();
        const existingId = String(item?.spreadsheetId || '').trim();
        return {
          year: yearStr,
          spreadsheetId: existingId || getDefaultSpreadsheetIdForYear(yearStr),
          scriptUrl: String(item?.scriptUrl || '').trim(),
        };
      })
    : [];

  for (const yr of DEFAULT_YEARS) {
    if (!list.some((item) => String(item.year).trim() === yr)) {
      list.push({
        year: yr,
        spreadsheetId: getDefaultSpreadsheetIdForYear(yr),
        scriptUrl: '',
      });
    }
  }
  return list.sort((a, b) => String(b.year).localeCompare(String(a.year)));
}

export function getAnnualSheets(): AnnualSheetConfig[] {
  const saved = safeGetLocalStorageJSON<AnnualSheetConfig[]>('db_annual_sheets', []);
  if (!Array.isArray(saved) || saved.length === 0) {
    return DEFAULT_YEARS.map((year) => ({
      year,
      spreadsheetId: getDefaultSpreadsheetIdForYear(year),
      scriptUrl: '',
    })).reverse();
  }
  return mergeMissingDefaultYears(saved.map((s) => {
    const yr = String(s?.year || '').trim();
    const rawId = String(s?.spreadsheetId || '').trim();
    return {
      year: yr,
      spreadsheetId: rawId || getDefaultSpreadsheetIdForYear(yr),
      scriptUrl: String(s?.scriptUrl || '').trim(),
    };
  }));
}

export function getActiveScriptUrl(spreadsheetId?: string): string {
  const annualSheets = getAnnualSheets();
  if (spreadsheetId) {
    const targetId = extractSpreadsheetId(spreadsheetId);
    const match = annualSheets.find(
      (s) => extractSpreadsheetId(s.spreadsheetId) === targetId
    );
    if (match && isValidAppsScriptUrl(match.scriptUrl)) {
      return match.scriptUrl.trim();
    }
  }
  const globalUrl = getGlobalScriptUrl();
  if (isValidAppsScriptUrl(globalUrl)) {
    return globalUrl;
  }
  const firstActive = annualSheets.find((s) => isValidAppsScriptUrl(s.scriptUrl));
  return firstActive ? firstActive.scriptUrl.trim() : DEFAULT_SCRIPT_URL;
}

export function resolveSpreadsheetIdForYear(year: string, fallbackId = ''): string {
  const annualSheets = getAnnualSheets();
  const yrMatch = annualSheets.find(
    (s) => String(s.year).trim() === String(year).trim() && s.spreadsheetId.trim() !== ''
  );
  if (yrMatch) {
    return extractSpreadsheetId(yrMatch.spreadsheetId);
  }
  const defaultId = getDefaultSpreadsheetIdForYear(year);
  if (year === '2027' && defaultId) return defaultId;
  if (fallbackId && fallbackId.trim()) {
    return extractSpreadsheetId(fallbackId);
  }
  const firstWithId = annualSheets.find((s) => s.spreadsheetId.trim() !== '');
  return firstWithId ? extractSpreadsheetId(firstWithId.spreadsheetId) : DEFAULT_SPREADSHEET_ID;
}

export function mergeRemoteSheetConfigs(remote?: SyncedSheetConfigsPayload | null): boolean {
  if (!remote || typeof window === 'undefined') return false;
  let changed = false;

  if (remote.updatedAt && Array.isArray(remote.annualSheets)) {
    const nextSheets = remote.annualSheets
      .map((item) => {
        const year = String(item?.year || '').trim();
        if (!/^\d{4}$/.test(year)) return null;
        return {
          year,
          spreadsheetId: extractSpreadsheetId(String(item?.spreadsheetId || '').trim()) || getDefaultSpreadsheetIdForYear(year),
          scriptUrl: String(item?.scriptUrl || '').trim(),
        };
      })
      .filter((item): item is AnnualSheetConfig => !!item)
      .sort((a, b) => String(b.year).localeCompare(String(a.year)));
    const currentSheets = safeGetLocalStorageJSON<AnnualSheetConfig[]>('db_annual_sheets', []);
    if (JSON.stringify(currentSheets) !== JSON.stringify(nextSheets)) {
      safeSetLocalStorageJSON('db_annual_sheets', nextSheets);
      changed = true;
    }

    if (typeof remote.globalScriptUrl === 'string') {
      const currentGlobal = safeGetLocalStorage('db_global_script_url') || '';
      const nextGlobal = isValidAppsScriptUrl(remote.globalScriptUrl) ? remote.globalScriptUrl.trim() : '';
      if (currentGlobal.trim() !== nextGlobal) {
        safeSetLocalStorage('db_global_script_url', nextGlobal);
        changed = true;
      }
    }
  } else {
    if (remote.globalScriptUrl && isValidAppsScriptUrl(remote.globalScriptUrl)) {
      const currentGlobal = safeGetLocalStorage('db_global_script_url') || '';
      if (!currentGlobal.trim()) {
        safeSetLocalStorage('db_global_script_url', remote.globalScriptUrl.trim());
        changed = true;
      }
    }
    if (Array.isArray(remote.annualSheets) && remote.annualSheets.length > 0) {
      const currentSheets = getAnnualSheets();
      const mergedMap = new Map<string, AnnualSheetConfig>(currentSheets.map((item) => [item.year, { ...item }]));
      for (const item of remote.annualSheets) {
        const year = String(item?.year || '').trim();
        if (!year) continue;
        const current = mergedMap.get(year);
        if (!current) {
          mergedMap.set(year, {
            year,
            spreadsheetId: extractSpreadsheetId(String(item.spreadsheetId || '').trim()) || getDefaultSpreadsheetIdForYear(year),
            scriptUrl: String(item.scriptUrl || '').trim(),
          });
          changed = true;
        }
      }
      if (changed) {
        safeSetLocalStorageJSON('db_annual_sheets', Array.from(mergedMap.values()).sort((a, b) => String(b.year).localeCompare(String(a.year))));
      }
    }
  }

  if (changed) window.dispatchEvent(new CustomEvent('sheet-configs-updated'));
  return changed;
}

export async function fetchSheetConfigsFromServer(): Promise<SyncedSheetConfigsPayload | null> {
  if (typeof window === 'undefined') return null;
  try {
    const token = await getFirebaseIdToken();
    const response = await fetch(`${window.location.origin}/api/settings/sheets`, {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data?.success && data.sheetConfigs && Array.isArray(data.sheetConfigs.annualSheets)
      ? data.sheetConfigs as SyncedSheetConfigsPayload
      : null;
  } catch {
    return null;
  }
}

export async function syncSheetConfigsToServer(
  annualSheets: AnnualSheetConfig[],
  globalScriptUrl: string
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const token = await getFirebaseIdToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`${window.location.origin}/api/settings/sheets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        annualSheets,
        globalScriptUrl: (globalScriptUrl || '').trim(),
      }),
    });
    const data = await response.json().catch(() => null);
    window.dispatchEvent(new CustomEvent('sheet-configs-updated'));
    return response.ok && data?.success === true;
  } catch {
    return false;
  }
}

export async function deleteSavedOrderFromCloud(
  item: Pick<OrderHistoryItem, 'id'> & {
    state?: Pick<
      OrderHistoryItem['state'],
      | 'orderId'
      | 'historyId'
      | 'previousOrderIds'
      | 'spreadsheetId'
      | 'scriptUrl'
      | 'customerName'
      | 'customerPhone'
      | 'customerDue'
      | 'customerOrder'
    >;
  },
  fallbackSpreadsheetId: string,
) {
  const spreadsheetId = item.state?.spreadsheetId || fallbackSpreadsheetId;
  const rawOrderId = String(item.state?.orderId || '').trim();
  const rawItemId = String(item.id || '').trim();
  const customerName = String(item.state?.customerName || '').trim();
  const customerPhone = String(item.state?.customerPhone || '').trim();
  const customerDue = String(item.state?.customerDue || '').trim();
  const customerOrder = String(item.state?.customerOrder || '').trim();
  const previousIds = Array.isArray(item.state?.previousOrderIds) ? item.state.previousOrderIds : [];
  const syncFallbackId = customerName
    ? `SYNC-${customerName}-${customerPhone}-${customerDue}`
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9-]/g, '')
    : '';
  const orderId = rawOrderId || rawItemId || syncFallbackId;
  const oldOrderId =
    [rawItemId, String(item.state?.historyId || '').trim(), ...previousIds, syncFallbackId]
      .find((candidate) => candidate && candidate !== orderId) || '';
  const scriptUrl = item.state?.scriptUrl || getActiveScriptUrl(spreadsheetId);
  if (!spreadsheetId || (!orderId && !customerName) || !isValidAppsScriptUrl(scriptUrl)) {
    throw new Error('The order is missing its Google Sheets connection or order ID.');
  }

  // Include fallback customer identifiers so legacy sheet rows without an Order ID can still be matched and deleted.
  const payload: Record<string, any> = {
    action: 'delete_order',
    spreadsheetId,
    orderId,
    ...(oldOrderId ? { oldOrderId } : {}),
    ...(customerName
      ? {
          customerName,
          customerPhone,
          customerDue,
          customerOrder,
        }
      : {}),
  };
  const result = await postToGoogleScript(scriptUrl, payload);
  if (result?.status !== 'success') {
    throw new Error(result?.message || 'Google Sheets rejected the deletion.');
  }
  if (result.deleted !== true) {
    throw new Error('Google Sheets did not confirm the deletion. Refresh the search to check the record.');
  }
}

export async function postToGoogleScript<T = { status: string; message?: string; [key: string]: any }>(
  url: string,
  payload: Record<string, any>
): Promise<T> {
  const secret = getScriptSecret();
  const bodyPayload = secret && !payload.secret ? { ...payload, secret } : payload;

  const relay = await fetch('/api/sheet-request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, payload: bodyPayload }),
    signal: AbortSignal.timeout(50000),
  });
  if (relay.status !== 404) {
    const result = await relay.json();
    if (!relay.ok) throw new Error(result.error || 'Google Sheet save failed');
    return result as T;
  }

  // Local development uses a direct request when the Vercel route is absent.
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(bodyPayload),
  });
  if (!response.ok) throw new Error(`Apps Script returned HTTP ${response.status}`);
  return await response.json() as T;
}
