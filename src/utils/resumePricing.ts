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

// Only quote regular résumé options with known prices. Other services retain manual pricing.
export function getResumeQuote(urgency: string | null | undefined, bilingual: boolean, addOns: string[], template = '') {
  const tier = resumeTier(urgency);
  if (!tier || /^C(?:[1-9]|1[0-2])\b/i.test(template.trim())) return undefined;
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
