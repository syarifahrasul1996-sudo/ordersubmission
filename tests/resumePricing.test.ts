import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_STATE } from '../src/types';
import { calculateDeadline, normalizeUrgencyForSheet } from '../src/utils';
import { getSuggestedOrderDue } from '../src/utils/orderSubmission';
import { getResumeQuote, hasResumeBudgetMarker, RESUME_BUDGET_LABEL, withResumeBudgetMarker } from '../src/utils/resumePricing';

test('all base prices and bilingual prices match the approved price list', () => {
  for (const [tier, base] of Object.entries({ bajet: 10, noturgent: 15, semi: 20, urgent: 25, super: 30 })) {
    assert.equal(getResumeQuote(tier, false, []), base);
    assert.equal(getResumeQuote(tier, true, []), base + (tier === 'bajet' ? 10 : 15));
    assert.equal(getResumeQuote(tier, false, ['Soft Copy Word']), base + 15);
    assert.equal(getResumeQuote(tier, true, ['Soft Copy Dua Bahasa']), base + 45);
    assert.equal(getResumeQuote(tier, true, ['Editable softcopy BM', 'Editable softcopy BI']), base + 45);
  }
});
test('unknown add-ons and ATS templates keep manual pricing', () => {
  assert.equal(getResumeQuote('bajet', false, ['Cover Letter']), undefined);
  assert.equal(getResumeQuote('bajet', false, [], 'C4 New'), undefined);
  assert.equal(getResumeQuote('bajet', false, ['Editable softcopy BI', 'Editable softcopy BM']), undefined);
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
