export const RESUME_BUDGET_LABEL = 'Resume Bajet';
export const RESUME_BUDGET_HOURS = 7 * 24;

export const RESUME_BASE_PRICES = {
  super: 30,
  urgent: 25,
  semi: 20,
  noturgent: 15,
  bajet: 10,
} as const;

export function resumeTier(value?: string | null): keyof typeof RESUME_BASE_PRICES | undefined {
  switch (value?.trim().toLowerCase()) {
    case 'super': case 'super urgent': return 'super';
    case 'urgent': return 'urgent';
    case 'semi': case 'semi urgent': return 'semi';
    case 'noturgent': case 'tak urgent': case 'not urgent': case 'normal': return 'noturgent';
    case 'bajet': case 'resume bajet': return 'bajet';
    default: return undefined;
  }
}

export const RESUME_WORD_PRICE = 15;
export const RESUME_BILINGUAL_WORD_PRICE = 45;
export const resumeLanguagePrice = (tier?: string | null) => resumeTier(tier) === 'bajet' ? 10 : 15;

export function hasResumeBudgetMarker(addOns?: string | null) {
  return (addOns || '').split(',').some(value => value.trim().toLowerCase() === RESUME_BUDGET_LABEL.toLowerCase());
}

export function withResumeBudgetMarker(addOns: string, budget: boolean) {
  const options = addOns.split(',').map(value => value.trim())
    .filter(value => value && value.toLowerCase() !== RESUME_BUDGET_LABEL.toLowerCase());
  if (budget) options.unshift(RESUME_BUDGET_LABEL);
  return options.join(', ');
}

// ATS résumé (templates C1 to C12). Editable Word is included free, for both
// languages on a 2 Bahasa order. Resume Bajet, Semi Urgent and Super Urgent
// are not offered for ATS.
export const ATS_BASE_PRICES = { noturgent: 25, urgent: 35 } as const;
export const ATS_BILINGUAL_PRICE = 25;
const ATS_INCLUDED_ADD_ONS = new Set(['ats', 'ats resume', 'soft copy word', 'soft copy dua bahasa', 'editable softcopy bm', 'editable softcopy bi']);

export const isAtsTemplate = (template = '') => /^C(?:[1-9]|1[0-2])\b/i.test(template.trim());

export function getAtsQuote(urgency: string | null | undefined, bilingual: boolean, addOns: string[]) {
  const tier = resumeTier(urgency);
  if (tier !== 'noturgent' && tier !== 'urgent') return undefined;
  for (const addOn of addOns) {
    const key = addOn.trim().toLowerCase();
    if (key && !ATS_INCLUDED_ADD_ONS.has(key)) return undefined;
  }
  return ATS_BASE_PRICES[tier] + (bilingual ? ATS_BILINGUAL_PRICE : 0);
}

// Letters (official, resign and other letters), price for one page of up to
// 250 words. Semi Urgent is left out until its rate is confirmed (form says
// RM8, one order was logged at RM10). School leave letters have their own rates.
export const LETTER_PAGE_PRICES = { super: 15, urgent: 10, noturgent: 5 } as const;
export const LETTER_BILINGUAL_PRICE = 5;

export function getLetterQuote(urgency: string | null | undefined, bilingual: boolean) {
  const tier = resumeTier(urgency);
  if (tier !== 'super' && tier !== 'urgent' && tier !== 'noturgent') return undefined;
  return LETTER_PAGE_PRICES[tier] + (bilingual ? LETTER_BILINGUAL_PRICE : 0);
}

// Only quote résumé options with known prices. Other services retain manual pricing.
export function getResumeQuote(urgency: string | null | undefined, bilingual: boolean, addOns: string[], template = '') {
  if (isAtsTemplate(template)) return getAtsQuote(urgency, bilingual, addOns);
  const tier = resumeTier(urgency);
  if (!tier) return undefined;
  let wordFiles = 0;
  const wordLanguages = new Set<string>();
  for (const addOn of addOns) {
    const key = addOn.trim().toLowerCase();
    if (!key || key === RESUME_BUDGET_LABEL.toLowerCase()) continue;
    if (key === 'soft copy dua bahasa') wordFiles = 2;
    else if (key === 'soft copy word') wordFiles = Math.max(wordFiles, 1);
    else if (key === 'editable softcopy bm' || key === 'editable softcopy bi') wordLanguages.add(key);
    else return undefined;
  }
  wordFiles = Math.max(wordFiles, wordLanguages.size);
  if (wordFiles === 2 && !bilingual) return undefined;
  const extras = wordFiles === 2
    ? RESUME_BILINGUAL_WORD_PRICE
    : (bilingual ? resumeLanguagePrice(tier) : 0) + (wordFiles ? RESUME_WORD_PRICE : 0);
  return RESUME_BASE_PRICES[tier] + extras;
}
