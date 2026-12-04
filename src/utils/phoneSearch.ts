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
  const rawContact = String(contact ?? '').trim();
  const cleanQuery = String(query ?? '').trim().toLowerCase();
  if (!rawContact || !cleanQuery) return false;

  if (rawContact.toLowerCase().includes(cleanQuery)) return true;

  const queryUsername = cleanQuery.replace(/^@+/, '').trim();
  if (queryUsername) {
    const { username } = parsePhoneAndUsername(rawContact);
    const normalizedUsername = username.replace(/^@+/, '').toLowerCase().trim();
    if (normalizedUsername && normalizedUsername.includes(queryUsername)) {
      return true;
    }
    if (
      cleanQuery.startsWith('@') &&
      /\p{L}|@/u.test(rawContact) &&
      rawContact.toLowerCase().includes(queryUsername)
    ) {
      return true;
    }
  }

  const queryDigits = getPhoneSearchDigits(cleanQuery);
  if (!queryDigits) return false;
  const { phone } = parsePhoneAndUsername(rawContact);
  return getPhoneSearchDigits(phone).includes(queryDigits);
}

