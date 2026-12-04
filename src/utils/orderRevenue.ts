import type { AppState, OrderHistoryItem } from '../types';
import { extractPendapatanValue, parseDateStringToTimestamp } from '../utils';

export type AnalysisIncomeByDay = ReadonlyMap<string, { count: number; value: number }>;

export const malaysiaOrderDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Kuala_Lumpur',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

type AnalysisOrder = {
  due?: unknown;
  dueTimestamp?: unknown;
  jenis?: unknown;
  urgency?: unknown;
  customerJenis?: unknown;
  pakej?: unknown;
};

export function getAnalysisTimestamp(
  order: AnalysisOrder,
  localState?: Partial<AppState>,
  configuredYears?: ReadonlySet<string>,
): number | null {
  const parsedDue = parseDateStringToTimestamp(String(order.due || ''), 0).timestamp;
  const parsedLocalDue = parseDateStringToTimestamp(String(localState?.customerDue || ''), 0).timestamp;
  const dueTimestamp = [parsedDue, Number(order.dueTimestamp), Number(localState?.dueTimestamp), parsedLocalDue]
    .find(timestamp => Number.isFinite(timestamp) && timestamp > 0);
  if (!dueTimestamp) return null;
  const dueYear = new Date(dueTimestamp).getFullYear();
  if (!Number.isFinite(dueYear) ||
      (configuredYears?.size && !configuredYears.has(String(dueYear)))) return null;

  const urgency = String(order.jenis || localState?.customerJenis || localState?.urgency ||
    order.urgency || order.customerJenis || order.pakej || '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  const standard = /noturgent|takurgent|tidakurgent|normal|standard/.test(urgency);
  let leadDays = 3;
  if (!standard) {
    if (urgency.includes('semi') || urgency.includes('semu')) leadDays = 2;
    else if (urgency.includes('super')) leadDays = 0;
    else if (urgency.includes('urgent')) leadDays = 1;
  }
  return dueTimestamp - leadDays * 24 * 60 * 60 * 1000;
}

export function getAnalysisOrderValue(
  orders: OrderHistoryItem[],
  deletedOrderIds: string[],
  day: string,
) {
  const deletedIds = new Set(deletedOrderIds);
  let count = 0;
  let value = 0;
  for (const item of orders) {
    const state = item.state;
    const ids = [item.id, state?.orderId, ...(state?.previousOrderIds || [])];
    if (state?.isDeleted || ids.some(id => id && deletedIds.has(id))) continue;
    if (!String(state?.customerName || state?.name || '').trim()) continue;
    const timestamp = getAnalysisTimestamp({}, state);
    if (timestamp === null || malaysiaOrderDay.format(timestamp) !== day) continue;
    count += 1;
    value += extractPendapatanValue(item);
  }
  return { count, value };
}

export function sumAnalysisIncomeForMonth(
  analysisIncome: AnalysisIncomeByDay,
  monthPrefix: string,
): { count: number; value: number } {
  const prefix = `${monthPrefix}-`;
  let count = 0;
  let value = 0;
  for (const [dayKey, entry] of analysisIncome.entries()) {
    if (dayKey.startsWith(prefix)) {
      count += entry.count;
      value += entry.value;
    }
  }
  return { count, value };
}

export function getAnalysisMonthValue(
  orders: OrderHistoryItem[],
  deletedOrderIds: string[],
  monthPrefix: string,
) {
  const deletedIds = new Set(deletedOrderIds);
  const prefix = `${monthPrefix}-`;
  let count = 0;
  let value = 0;
  for (const item of orders) {
    const state = item.state;
    const ids = [item.id, state?.orderId, ...(state?.previousOrderIds || [])];
    if (state?.isDeleted || ids.some(id => id && deletedIds.has(id))) continue;
    if (!String(state?.customerName || state?.name || '').trim()) continue;
    const timestamp = getAnalysisTimestamp({}, state);
    if (timestamp === null || !malaysiaOrderDay.format(timestamp).startsWith(prefix)) continue;
    count += 1;
    value += extractPendapatanValue(item);
  }
  return { count, value };
}

