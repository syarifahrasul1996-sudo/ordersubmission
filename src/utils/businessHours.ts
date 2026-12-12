// Working-hours rule (SR Ventures business rules, owner-confirmed Nov 2026):
// the clock starts when payment is confirmed; payment after 9 PM starts at
// 9 AM the next day, and payment before 9 AM starts at 9 AM the same day.
// Times are Malaysia time (UTC+8), whatever time zone the device is set to.

export const OPEN_HOUR_MYT = 9;
export const CLOSE_HOUR_MYT = 21;
const MYT_OFFSET_MS = 8 * 3_600_000;

/** Returns when the deadline clock starts for a payment made at `paidAt` (ms). */
export function getClockStartMYT(paidAt: number): number {
  const myt = new Date(paidAt + MYT_OFFSET_MS);
  const y = myt.getUTCFullYear();
  const m = myt.getUTCMonth();
  const d = myt.getUTCDate();
  const hour = myt.getUTCHours();
  if (hour < OPEN_HOUR_MYT) return Date.UTC(y, m, d, OPEN_HOUR_MYT) - MYT_OFFSET_MS;
  if (hour >= CLOSE_HOUR_MYT) return Date.UTC(y, m, d + 1, OPEN_HOUR_MYT) - MYT_OFFSET_MS;
  return paidAt;
}

/** True when a payment at `paidAt` falls outside 9 AM to 9 PM Malaysia time. */
export function isOutsideWorkingHours(paidAt: number): boolean {
  return getClockStartMYT(paidAt) !== paidAt;
}
