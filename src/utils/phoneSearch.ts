import { parsePhoneAndUsername } from '../utils';

export function getPhoneSearchDigits(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!/^[+\d\s().-]+$/.test(text)) return '';
  const digits = text.replace(/\D/g, '');
  if (digits.length < 7) return '';

  // Malaysia's local trunk prefix and international prefixes identify the same number.
  if (digits.startsWith('0060')) return digits.slice(4).replace(/^0/, '');
  if (digits.startsWith('60')) return digits.slice(2).replace(/^0/, '');
  return digits.replace(/^0/, '');
}

export function matchesPhoneSearch(contact: unknown, query: string): boolean {
  if (String(contact ?? '').toLowerCase().includes(query.toLowerCase())) return true;
  const queryDigits = getPhoneSearchDigits(query);
  if (!queryDigits) return false;
  const { phone } = parsePhoneAndUsername(contact);
  return getPhoneSearchDigits(phone).includes(queryDigits);
}
