import { describe, expect, test } from 'bun:test';
import { normalizeSumber, parseSumberFromText } from '../src/utils/sumber';

describe('sumber', () => {
  test('reads the Borang WhatsApp and email source lines', () => {
    expect(parseSumberFromText('Nama Penuh: Ali\nTahu tentang kami dari: TikTok')).toBe('TikTok');
    expect(parseSumberFromText('Found you through: Friend or family')).toBe('Kawan atau keluarga');
    expect(parseSumberFromText('Kod: R123\nSumber: Status WhatsApp\n')).toBe('Status WhatsApp');
    expect(parseSumberFromText('*Tahu tentang kami dari:* Google')).toBe('Google');
    expect(parseSumberFromText('Nama Penuh: Ali')).toBe('');
  });

  test('normalizes English labels and keeps unknown text', () => {
    expect(normalizeSumber('ordered before')).toBe('Pernah tempah sebelum ini');
    expect(normalizeSumber('Instagram')).toBe('Instagram');
    expect(normalizeSumber('  ')).toBe('');
  });
});
