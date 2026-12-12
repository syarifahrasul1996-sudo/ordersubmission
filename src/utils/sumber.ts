// Where a customer heard about the business. Labels match the optional
// "Dari mana anda tahu tentang kami?" field on Borang Resume Pro, so the
// Order List "Sumber" column (M) uses one set of words.
export const SUMBER_OPTIONS = [
  'TikTok',
  'Facebook',
  'Status WhatsApp',
  'Kawan atau keluarga',
  'Google',
  'Pernah tempah sebelum ini',
  'Lain-lain',
] as const;

const ALIASES: Record<string, string> = {
  'tiktok': 'TikTok',
  'facebook': 'Facebook',
  'fb': 'Facebook',
  'status whatsapp': 'Status WhatsApp',
  'whatsapp status': 'Status WhatsApp',
  'kawan atau keluarga': 'Kawan atau keluarga',
  'friend or family': 'Kawan atau keluarga',
  'google': 'Google',
  'pernah tempah sebelum ini': 'Pernah tempah sebelum ini',
  'ordered before': 'Pernah tempah sebelum ini',
  'lain-lain': 'Lain-lain',
  'other': 'Lain-lain',
};

export function normalizeSumber(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  return ALIASES[raw.toLowerCase()] ?? raw;
}

// Reads the source line that Borang Resume Pro adds to its WhatsApp message
// and order email ("Tahu tentang kami dari: X", "Found you through: X", "Sumber: X").
export function parseSumberFromText(text: string): string {
  const match = String(text || '').match(/(?:Tahu tentang kami dari|Found you through|Sumber)\s*:\s*(.+)/i);
  if (!match) return '';
  return normalizeSumber(match[1].replace(/[*_~]/g, ''));
}
