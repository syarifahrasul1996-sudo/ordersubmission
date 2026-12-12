import { RESUME_BUDGET_HOURS, resumeTier } from './resumePricing';
import type { AppState } from '../types';
import { getClockStartMYT } from './businessHours';

export function generateOrderId(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const randomPart = crypto.randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase();
  return `ORD-${date}-${time}-${randomPart}`;
}

export function getSuggestedOrderDue(state: AppState, order: string, urgency: string, start: number) {
  const newResume = order ? order === 'Resume' : state.mainType === 'Resume' && !state.isEditMode;
  const superUrgent = urgency === 'Super Urgent';
  const hours = newResume && resumeTier(urgency) === 'bajet' ? RESUME_BUDGET_HOURS : superUrgent ? (newResume ? 2 : 1) :
    urgency === 'Urgent' ? 24 : urgency === 'Semi Urgent' ? 48 : 72;
  const addonHours = superUrgent && newResume ? (state.addons?.length || 0) : 0;
  // Payment outside 9 AM to 9 PM starts the clock at the next 9 AM.
  const clockStart = getClockStartMYT(start);
  const timestamp = Math.floor((clockStart + (hours + (state.extraHours || 0) + addonHours) * 3600000) / 60000) * 60000;
  const date = new Date(timestamp);
  const dateText = date.toLocaleDateString('en-GB');
  const timeText = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  return { text: `${dateText} at ${timeText}`, timestamp, clockShifted: clockStart !== start };
}
