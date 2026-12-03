import type { OrderHistoryItem } from '../types';
import { extractPendapatanValue } from '../utils';

export const malaysiaOrderDay = new Intl.DateTimeFormat('en-MY', {
  timeZone: 'Asia/Kuala_Lumpur',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getRecordedOrderDay(item: OrderHistoryItem): string | undefined {
  const recordedAt = item.state?.orderRecordedAt;
  if (recordedAt && Number.isFinite(recordedAt)) {
    return malaysiaOrderDay.format(recordedAt);
  }

  // Older app-created orders used an epoch timestamp as their original ID.
  // Sheet imports only carry a due date and may use sync time as their history timestamp.
  const legacyId = [item.id, item.state?.orderId, ...(item.state?.previousOrderIds || [])]
    .find(id => typeof id === 'string' && /^1\d{12}$/.test(id));
  return legacyId ? malaysiaOrderDay.format(Number(legacyId)) : undefined;
}

export function getRecordedOrderValue(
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
    if (getRecordedOrderDay(item) !== day) continue;
    count += 1;
    value += extractPendapatanValue(item);
  }
  return { count, value };
}
