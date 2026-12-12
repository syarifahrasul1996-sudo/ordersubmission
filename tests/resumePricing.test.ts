import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_STATE } from '../src/types';
import { calculateDeadline, normalizeUrgencyForSheet } from '../src/utils';
import { getSuggestedOrderDue } from '../src/utils/orderSubmission';
import { getLetterQuote, getResumeQuote, hasResumeBudgetMarker, RESUME_BUDGET_LABEL, withResumeBudgetMarker } from '../src/utils/resumePricing';
import { getClockStartMYT, isOutsideWorkingHours } from '../src/utils/businessHours';

test('all base prices and bilingual prices match the approved price list', () => {
  for (const [tier, base] of Object.entries({ bajet: 10, noturgent: 15, semi: 20, urgent: 25, super: 30 })) {
    assert.equal(getResumeQuote(tier, false, []), base);
    assert.equal(getResumeQuote(tier, true, []), base + (tier === 'bajet' ? 10 : 15));
    assert.equal(getResumeQuote(tier, false, ['Soft Copy Word']), base + 15);
    assert.equal(getResumeQuote(tier, true, ['Soft Copy Dua Bahasa']), base + 45);
    assert.equal(getResumeQuote(tier, true, ['Editable softcopy BM', 'Editable softcopy BI']), base + 45);
  }
});
test('unknown add-ons keep manual pricing', () => {
  assert.equal(getResumeQuote('bajet', false, ['Cover Letter']), undefined);
  assert.equal(getResumeQuote('bajet', false, ['Editable softcopy BI', 'Editable softcopy BM']), undefined);
  assert.equal(getResumeQuote('urgent', false, ['ATS'], 'L1'), undefined);
});
test('ATS templates quote the ATS price list, with Word included', () => {
  assert.equal(getResumeQuote('Tak Urgent', false, [], 'C4'), 25);
  assert.equal(getResumeQuote('Urgent', false, [], 'C12'), 35);
  assert.equal(getResumeQuote('Tak Urgent', true, [], 'C4 New'), 50);
  assert.equal(getResumeQuote('Urgent', true, ['Editable softcopy BM', 'Editable softcopy BI', 'ATS'], 'c4'), 60);
  // Not offered for ATS, or no agreed price: stays manual.
  assert.equal(getResumeQuote('bajet', false, [], 'C4'), undefined);
  assert.equal(getResumeQuote('Super Urgent', false, [], 'C4'), undefined);
  assert.equal(getResumeQuote('Semi Urgent', false, [], 'C4'), undefined);
  assert.equal(getResumeQuote('Tak Urgent', false, ['Cover Letter BI'], 'C4'), undefined);
});
test('letter hint is the one-page official letter price', () => {
  assert.equal(getLetterQuote('Super Urgent', false), 15);
  assert.equal(getLetterQuote('Urgent', false), 10);
  assert.equal(getLetterQuote('Tak Urgent', false), 5);
  assert.equal(getLetterQuote('Urgent', true), 15);
  assert.equal(getLetterQuote('Semi Urgent', false), undefined);
  assert.equal(getLetterQuote('', false), undefined);
});
// Malaysia time (UTC+8) helper for readable test times.
const myt = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h - 8, m);
test('deadline clock starts at 9 AM for payments outside 9 AM to 9 PM', () => {
  assert.equal(getClockStartMYT(myt(12, 14, 30)), myt(12, 14, 30));
  assert.equal(getClockStartMYT(myt(12, 20, 59)), myt(12, 20, 59));
  assert.equal(getClockStartMYT(myt(12, 21, 0)), myt(13, 9));
  assert.equal(getClockStartMYT(myt(12, 23, 40)), myt(13, 9));
  assert.equal(getClockStartMYT(myt(13, 6, 15)), myt(13, 9));
  assert.equal(isOutsideWorkingHours(myt(12, 22)), true);
  assert.equal(isOutsideWorkingHours(myt(12, 10)), false);
  const state = { ...INITIAL_STATE, mainType: 'Resume' };
  const late = getSuggestedOrderDue(state, 'Resume', 'Super Urgent', myt(12, 22));
  assert.equal(late.timestamp, myt(13, 11));
  assert.equal(late.clockShifted, true);
  const day = getSuggestedOrderDue(state, 'Resume', 'Urgent', myt(12, 15));
  assert.equal(day.timestamp, myt(13, 15));
  assert.equal(day.clockShifted, false);
  const lateState = { ...state, timestamp: myt(12, 22), urgency: 'super', baseHours: 2 };
  assert.equal(calculateDeadline(lateState, 'ms').total, 2);
});
test('budget due date is seven days and the current Sheet dropdown remains compatible', () => {
  const timestamp = Date.UTC(2026, 11, 9, 12, 0);
  const state = { ...INITIAL_STATE, mainType: 'Resume', timestamp, urgency: 'bajet' };
  assert.equal(calculateDeadline(state, 'ms').total, 168);
  assert.equal(getSuggestedOrderDue(state, 'Resume', RESUME_BUDGET_LABEL, timestamp).timestamp, timestamp + 168 * 3_600_000);
  assert.equal(getSuggestedOrderDue(state, 'Surat', 'Super Urgent', timestamp).timestamp, timestamp + 3_600_000);
  const marker = withResumeBudgetMarker('Editable softcopy BM', true);
  assert.equal(hasResumeBudgetMarker(marker), true);
  assert.equal(withResumeBudgetMarker(marker, false), 'Editable softcopy BM');
  assert.equal(normalizeUrgencyForSheet(RESUME_BUDGET_LABEL), 'Tak Urgent');
});
