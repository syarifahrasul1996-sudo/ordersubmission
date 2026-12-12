import { RESUME_BUDGET_HOURS, RESUME_BUDGET_LABEL, resumeTier } from './utils/resumePricing';
import type { OrderHistoryItem } from './types';
import { safeGetLocalStorage } from './utils/storage';
import { getClockStartMYT } from './utils/businessHours';

export function calculateDeadline(state: any, appLanguage: string) {
  const now = state.timestamp ? new Date(state.timestamp) : new Date();
  const isSuperUrgent = state.urgency === 'super';
  const addonHours = (state.mainType === 'Resume' && !state.isEditMode && isSuperUrgent && state.addons) ? state.addons.length : 0;
  const budget = state.mainType === 'Resume' && !state.isEditMode && resumeTier(state.urgency) === 'bajet';
  const total = (budget ? RESUME_BUDGET_HOURS : state.baseHours || 0) + (state.extraHours || 0) + addonHours;
  
  // Payment outside 9 AM to 9 PM starts the clock at the next 9 AM.
  const dl = new Date(getClockStartMYT(now.getTime()) + total * 3600000);
  const timeStr = dl.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  const daysMs = ['Ahad','Isnin','Selasa','Rabu','Khamis','Jumaat','Sabtu'];
  const daysEn = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  
  const diff = Math.round((new Date(dl.toDateString()).getTime() - new Date(now.toDateString()).getTime()) / 86400000);
  
  let dateStr = '';
  if (diff === 0) {
    dateStr = appLanguage === 'ms' ? `hari ini ${timeStr}` : `today at ${timeStr}`;
  } else if (diff === 1) {
    dateStr = appLanguage === 'ms' ? `esok ${timeStr}` : `tomorrow at ${timeStr}`;
  } else if (diff > 1) {
    if (appLanguage === 'ms') {
      dateStr = `pada hari ${daysMs[dl.getDay()]} (${String(dl.getDate()).padStart(2,'0')}/${String(dl.getMonth()+1).padStart(2,'0')}) ${timeStr}`;
    } else {
      dateStr = `on ${daysEn[dl.getDay()]} (${String(dl.getDate()).padStart(2,'0')}/${String(dl.getMonth()+1).padStart(2,'0')}) at ${timeStr}`;
    }
  }
  
  return { formatted: dateStr, total };
}

export function stripEmojis(str: string): string {
  if (!str) return '';
  return str
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{1F900}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{200D}\u{FE0F}]/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ \n/g, '\n')
    .trim();
}

/**
 * Ensures urgency strictly matches Google Sheets Column H data validation dropdown:
 * 'Tak Urgent' | 'Semi Urgent' | 'Urgent' | 'Super Urgent'
 */
export function normalizeUrgencyForSheet(val?: string | null): string {
  if (!val) return 'Tak Urgent';
  const lower = String(val).toLowerCase().trim();
  if (lower.includes('super')) return 'Super Urgent';
  if (lower.includes('semi')) return 'Semi Urgent';
  if (lower.includes('tidak') || lower.includes('tak') || lower.includes('not') || lower.includes('normal') || lower.includes('standard')) {
    return 'Tak Urgent';
  }
  if (lower.includes('urgent')) return 'Urgent';
  return 'Tak Urgent';
}

export function generateMessages(state: any, dl: { formatted: string, total: number }, appLanguage: string) {
  const isE = state.isEditMode;
  let raw = state.mainType === 'Lain-lain' ? ((state.customDoc || '').trim() || 'Dokumen') : state.mainType;
  const docLabel = state.mainType === 'Resume' && !isE && resumeTier(state.urgency) === 'bajet'
    ? RESUME_BUDGET_LABEL : raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  
  const addsForDisplay = (state.addons || []).map((a: string) => {
      if (a === 'Soft Copy Word') return `Soft Copy Word (${state.softcopyLang})`;
      if (a === 'Cover Letter') {
          const clText = ['Melayu', 'English'].filter(l => state.clLangs && state.clLangs.includes(l)).join(' & ');
          return `Cover Letter (${clText})`;
      }
      return a;
  });
  
  const title = docLabel + (addsForDisplay.length > 0 && !isE ? " + " + addsForDisplay.join(" + ") : "");
  
  const ms = {
      ms: { 
        thanks: "Terima kasih", 
        will: (t: string, d: string) => `${t} ni saya akan hantar selewatnya ${d}`, 
        super: "Kalau siap awal kita send awal", 
        late: "Kalau saya terlewat, jangan segan untuk terus chat ya.", 
        more: "Kalau nak siap lebih awal dari due yg diberi, boleh tukar ke pakej lebih cepat dan buat bayaran tambahan.", 
        recalc: "> Tempoh siap akan dikira semula dari tarikh bayaran tambahan dibuat, bukan dari tarikh bayaran asal.", 
        h: "jam", 
        template: "Template", 
        language: "Bahasa", 
        addon: "Add-on", 
        disc: "Kita anggap maklumat resume yang diberi tu lengkap dan dah disemak.\n\n> Kalau nak betulkan sikit-sikit lepas siap, takde caj. Tapi kalau ada penambahan atau perubahan besar, akan dikenakan caj asing. Harap maklum" 
      },
      en: { 
        thanks: "Thank you", 
        will: (t: string, d: string) => `I will send this ${t} by ${d}`, 
        super: "If it's ready earlier I'll send it earlier", 
        late: "If I'm late, please don’t hesitate to message me directly.", 
        more: "If you want it ready earlier than the given due date, you can switch to a faster package and make an additional payment.", 
        recalc: "> Completion time will be recalculated from the date of additional payment, not from the original payment date.", 
        h: "hours", 
        template: "Template", 
        language: "Language", 
        addon: "Add-ons", 
        disc: "We assume the resume information provided is complete and checked.\n\n> Minor corrections after completion are free. However, any major additions or changes will incur separate charges. Thank you for your understanding" 
      }
  };
  const t = appLanguage === 'en' ? ms.en : ms.ms;
  let m1 = `${t.thanks}\n\n`;
  
  const isSuper = state.urgency === 'super';
  if (isSuper) {
      m1 += `${t.will(title, dl.formatted)} (${dl.total} ${t.h})\n\n${t.super}`;
  } else {
      m1 += `${t.will(title, dl.formatted)}. ${t.late}\n\n${t.more}\n\n${t.recalc}`;
  }
  
  const out = [m1];
  if (state.mainType === 'Resume') {
      const templateVal = (state.template || '').trim();
      let m2Body = '';
      
      if (!isE) {
          if (templateVal) m2Body += `${t.template}: ${templateVal.toUpperCase()}\n`;
          m2Body += `${t.language}: ${(state.resumeLangs || []).join(' & ')}\n`;
          m2Body += `${t.addon}: ${addsForDisplay.length ? addsForDisplay.join(', ') : '-'}`;
      } else {
          if (templateVal) m2Body += `${t.template}: ${templateVal.toUpperCase()}`;
      }
      
      const m2 = m2Body ? `${m2Body}\n\n${t.disc}` : t.disc;
      out.push(m2);
  }

  // Sanitize all output messages to strictly guarantee no emoji is present
  return out.map(msg => stripEmojis(msg));
}

export function cleanWhatsAppInput(val?: any): { raw: string; isUrl: boolean; extracted: string; isPlaceholder: boolean } {
  if (!val) return { raw: '', isUrl: false, extracted: '', isPlaceholder: false };
  const raw = String(val).trim();
  if (!raw) return { raw: '', isUrl: false, extracted: '', isPlaceholder: false };

  const lower = raw.toLowerCase();
  if (['-', '--', 'n/a', 'na', 'none', 'tiada', 'nil', 'null', 'undefined'].includes(lower)) {
    return { raw, isUrl: false, extracted: raw, isPlaceholder: true };
  }

  // Handle WhatsApp web/app URLs
  if (raw.includes('wa.me/') || raw.includes('whatsapp.com/')) {
    const match = raw.match(/(?:wa\.me\/|phone=|send\?phone=|\/)([a-zA-Z0-9_.-]+)(?:\?|$)/i);
    if (match && match[1]) {
      return { raw, isUrl: true, extracted: match[1].trim(), isPlaceholder: false };
    }
  }

  return { raw, isUrl: false, extracted: raw, isPlaceholder: false };
}

export interface ParsedPhoneAndUsername {
  phone: string;
  username: string;
  isPlaceholder: boolean;
  raw: string;
}

export function parsePhoneAndUsername(input?: any): ParsedPhoneAndUsername {
  if (!input) return { phone: '', username: '', isPlaceholder: false, raw: '' };
  const raw = String(input).trim();
  if (!raw) return { phone: '', username: '', isPlaceholder: false, raw: '' };

  const lower = raw.toLowerCase();
  if (['-', '--', 'n/a', 'na', 'none', 'tiada', 'nil', 'null', 'undefined'].includes(lower)) {
    return { phone: '', username: '', isPlaceholder: true, raw };
  }

  const isPhone = (value: string) =>
    /^[+\d\s().-]+$/.test(value) && value.replace(/\D/g, '').length >= 7;

  let clean = raw;
  if (clean.includes('wa.me/') || clean.includes('whatsapp.com/')) {
    const match = clean.match(/(?:wa\.me\/|phone=|send\?phone=|\/)([a-zA-Z0-9_.-]+)(?:\?|$)/i);
    if (match && match[1]) {
      clean = match[1].trim();
    }
  }

  // 1. STARTS WITH @: Always recognize as username. Keep whole username intact even if it contains numbers!
  if (clean.startsWith('@')) {
    // Check if combined with phone in parentheses, e.g. '@user123 (018-9864891)'
    const parenMatch = clean.match(/^(@[^\s()/,\\-]+)\s*\(([^)]+)\)$/);
    if (parenMatch) {
      const u = parenMatch[1].trim();
      const p = parenMatch[2].trim();
      if (isPhone(p)) {
        return { phone: p, username: u, isPlaceholder: false, raw };
      }
    }

    // Check if combined with phone via delimiter, e.g. '@user123 / 018-9864891' or '@user123 - 0189864891'
    const delimMatch = clean.match(/^(@[^\s()/,\\-]+)\s*(?:[/,|\\]|\s+-\s+)\s*(.+)$/);
    if (delimMatch) {
      const u = delimMatch[1].trim();
      const p = delimMatch[2].trim();
      if (isPhone(p)) {
        return { phone: p, username: u, isPlaceholder: false, raw };
      }
    }

    // Check if combined with space-separated phone, e.g. '@user123 0189864891'
    const spaceMatch = clean.match(/^(@[^\s]+)\s+(\+?\d[\d\s-]{6,}\d)$/);
    if (spaceMatch) {
      return { phone: spaceMatch[2].trim(), username: spaceMatch[1].trim(), isPlaceholder: false, raw };
    }

    // Pure username starting with @: keep the whole string intact!
    return { phone: '', username: clean, isPlaceholder: false, raw };
  }

  // 2. Contains @ somewhere in the middle or end
  // E.g. '018-9864891 (@user123)', '0189864891 / @user123', '018-9864891 - @user123'
  if (clean.includes('@')) {
    const atMatch = clean.match(/(@[a-zA-Z0-9_.-]+)/);
    if (atMatch) {
      const u = atMatch[1].trim();
      const remainder = clean.replace(atMatch[0], '').replace(/[()/,\\-]/g, ' ').trim();
      if (isPhone(remainder)) {
        return { phone: remainder, username: u, isPlaceholder: false, raw };
      }
      return { phone: '', username: u, isPlaceholder: false, raw };
    }
  }

  // 3. Delimited with parentheses, e.g. '018-9864891 (user123)' or 'user123 (0189864891)'
  const parenMatch = clean.match(/^([^(]+)\(([^)]+)\)$/);
  if (parenMatch) {
    const part1 = parenMatch[1].trim();
    const part2 = parenMatch[2].trim();
    if (isPhone(part1) && /[a-zA-Z]/.test(part2)) {
      return { phone: part1, username: '@' + part2.replace(/^@+/, ''), isPlaceholder: false, raw };
    }
    if (isPhone(part2) && /[a-zA-Z]/.test(part1)) {
      return { phone: part2, username: '@' + part1.replace(/^@+/, ''), isPlaceholder: false, raw };
    }
  }

  // 4. Delimited with slash, comma, pipe, or dash with spaces between phone and username
  // E.g. '0189864891 / user123', 'user123 / 0189864891', '018-9864891 - user123'
  const delimiterMatch = clean.match(/^(.+?)\s*[/,|]\s*(.+)$/) || clean.match(/^(.+?)\s+-\s+(.+)$/);
  if (delimiterMatch) {
    const part1 = delimiterMatch[1].trim();
    const part2 = delimiterMatch[2].trim();
    if (isPhone(part1) && (part2.startsWith('@') || (/[a-zA-Z]/.test(part2)))) {
      return { phone: part1, username: '@' + part2.replace(/^@+/, ''), isPlaceholder: false, raw };
    }
    if (isPhone(part2) && (part1.startsWith('@') || (/[a-zA-Z]/.test(part1)))) {
      return { phone: part2, username: '@' + part1.replace(/^@+/, ''), isPlaceholder: false, raw };
    }
  }

  // 5. Space-separated phone and username
  // E.g. '0189864891 user123' or 'user123 0189864891'
  const spaceMatch1 = clean.match(/^(\+?\d[\d\s-]{6,}\d)\s+((?=[a-zA-Z0-9_.-]*[a-zA-Z])[a-zA-Z0-9_.-]+)$/);
  if (spaceMatch1) {
    return { phone: spaceMatch1[1].trim(), username: '@' + spaceMatch1[2].trim(), isPlaceholder: false, raw };
  }
  const spaceMatch2 = clean.match(/^((?=[a-zA-Z0-9_.-]*[a-zA-Z])[a-zA-Z0-9_.-]+)\s+(\+?\d[\d\s-]{6,}\d)$/);
  if (spaceMatch2) {
    return { phone: spaceMatch2[2].trim(), username: '@' + spaceMatch2[1].trim(), isPlaceholder: false, raw };
  }

  // A standalone handle can contain any number of digits.
  if (/\p{L}/u.test(clean)) {
    return { phone: '', username: '@' + clean, isPlaceholder: false, raw };
  }

  // 7. Pure phone number
  return { phone: clean, username: '', isPlaceholder: false, raw };
}

export function preserveContactUsername(incoming: unknown, existing: unknown): string {
  const next = parsePhoneAndUsername(incoming);
  const previous = parsePhoneAndUsername(existing);
  if (!previous.username || next.username || next.isPlaceholder) return next.raw;
  if (!next.phone) return previous.raw;

  if (!previous.phone || normalizePhoneDigits(next.phone) === normalizePhoneDigits(previous.phone)) {
    return formatPhoneUniversal(next.phone) + ' (' + previous.username + ')';
  }
  return next.raw;
}

export function isWhatsAppUsername(val?: any): boolean {
  if (!val) return false;
  const parsed = parsePhoneAndUsername(val);
  if (parsed.isPlaceholder) return false;
  return !parsed.phone && !!parsed.username;
}

export function getWhatsAppLink(phoneOrUsername?: any): string {
  if (!phoneOrUsername) return '';
  const parsed = parsePhoneAndUsername(phoneOrUsername);
  if (parsed.isPlaceholder) return '';

  if (parsed.phone) {
    let digits = parsed.phone.replace(/\D/g, '');
    if (digits) {
      if (digits.startsWith('0')) digits = '6' + digits;
      else if (digits.startsWith('1') && (digits.length === 9 || digits.length === 10)) digits = '60' + digits;
      return `https://wa.me/${digits}`;
    }
  }

  if (parsed.username) {
    const cleanUser = parsed.username.replace(/^@+/, '').trim();
    if (cleanUser) {
      return `https://wa.me/${encodeURIComponent(cleanUser)}`;
    }
  }

  return '';
}

export function formatDigitsUniversal(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return phone.trim();

  // 1. Malaysia (Country Code: 60)
  let normalized = digits;
  if (digits.startsWith('0')) {
    normalized = '6' + digits;
  } else if (digits.startsWith('1') && (digits.length === 9 || digits.length === 10)) {
    normalized = '60' + digits;
  }

  if (normalized.startsWith('60')) {
    const rawSuffix = normalized.substring(2);
    if (rawSuffix.startsWith('11')) {
      if (rawSuffix.length >= 10) {
        return `60 11-${rawSuffix.substring(2, 6)} ${rawSuffix.substring(6, 10)}`;
      } else {
        return `60 11-${rawSuffix.substring(2)}`;
      }
    } else if (
      rawSuffix.startsWith('10') ||
      rawSuffix.startsWith('12') ||
      rawSuffix.startsWith('13') ||
      rawSuffix.startsWith('14') ||
      rawSuffix.startsWith('15') ||
      rawSuffix.startsWith('16') ||
      rawSuffix.startsWith('17') ||
      rawSuffix.startsWith('18') ||
      rawSuffix.startsWith('19')
    ) {
      const op = rawSuffix.substring(0, 2);
      const rest = rawSuffix.substring(2);
      if (rest.length >= 7) {
        return `60 ${op}-${rest.substring(0, 3)} ${rest.substring(3, 7)}`;
      } else {
        return `60 ${op}-${rest}`;
      }
    } else if (rawSuffix.startsWith('3')) {
      const rest = rawSuffix.substring(1);
      if (rest.length >= 8) {
        return `60 3-${rest.substring(0, 4)} ${rest.substring(4, 8)}`;
      } else {
        return `60 3-${rest}`;
      }
    } else if (
      rawSuffix.startsWith('4') ||
      rawSuffix.startsWith('5') ||
      rawSuffix.startsWith('6') ||
      rawSuffix.startsWith('7') ||
      rawSuffix.startsWith('8') ||
      rawSuffix.startsWith('9')
    ) {
      const op = rawSuffix.substring(0, 1);
      const rest = rawSuffix.substring(1);
      if (rest.length >= 7) {
        return `60 ${op}-${rest.substring(0, 3)} ${rest.substring(3, 7)}`;
      } else {
        return `60 ${op}-${rest}`;
      }
    }
    return `60 ${rawSuffix}`;
  }

  // 2. Singapore (Country Code: 65)
  if (digits.startsWith('65')) {
    const suffix = digits.substring(2);
    if (suffix.length >= 8) {
      return `65 ${suffix.substring(0, 4)} ${suffix.substring(4, 8)}`;
    }
    return `65 ${suffix}`;
  }

  // 3. Indonesia (Country Code: 62)
  if (digits.startsWith('62')) {
    const suffix = digits.substring(2);
    if (suffix.length >= 9) {
      return `62 ${suffix.substring(0, 3)}-${suffix.substring(3, 7)}-${suffix.substring(7, 11)}`;
    }
    return `62 ${suffix}`;
  }

  // 4. US/Canada (Country Code: 1)
  if (digits.startsWith('1') && digits.length === 11) {
    return `1 (${digits.substring(1, 4)}) ${digits.substring(4, 7)}-${digits.substring(7)}`;
  }
  if (digits.length === 10) {
    return `1 (${digits.substring(0, 3)}) ${digits.substring(3, 6)}-${digits.substring(6)}`;
  }

  // 5. United Kingdom (Country Code: 44)
  if (digits.startsWith('44')) {
    const suffix = digits.substring(2);
    if (suffix.length >= 10) {
      return `44 ${suffix.substring(0, 4)} ${suffix.substring(4)}`;
    }
  }

  // Generic Default Fallback
  if (digits.length >= 10) {
    return `+${digits.substring(0, 3)} ${digits.substring(3, 6)} ${digits.substring(6)}`;
  }

  return phone.trim();
}

export function formatPhoneUniversal(phone?: any): string {
  if (!phone) return '';

  const parsed = parsePhoneAndUsername(phone);
  if (parsed.isPlaceholder) return parsed.raw;

  if (parsed.phone && parsed.username) {
    const formattedPhone = formatDigitsUniversal(parsed.phone);
    return `${formattedPhone} (${parsed.username})`;
  }

  if (parsed.phone) {
    return formatDigitsUniversal(parsed.phone);
  }

  if (parsed.username) {
    return parsed.username;
  }

  return String(phone).trim();
}

export function autoPrefixUsernameAt(input: string): string {
  if (!input) return input;
  const trimmed = input.trim();
  if (!trimmed) return input;

  // Keep existing @ handles and pasted WhatsApp links untouched
  if (
    trimmed.startsWith('@') ||
    /^(?:https?:\/\/|wa\.me\/|whatsapp\.com\/)/i.test(trimmed)
  ) {
    return input;
  }

  // If input starts with a phone number followed by a username (e.g. "0123456789 ali" or "012-3456789 (ali)"),
  // add @ in front of the username segment rather than in front of the phone digits.
  const combinedPatterns: RegExp[] = [
    /^(\s*\+?\d[\d\s().-]{5,}\d\s*\()([^)]+)(\)\s*)$/,
    /^(\s*\+?\d[\d\s().-]{5,}\d\s*[/,|]\s*)(.+)$/,
    /^(\s*\+?\d[\d\s().-]{5,}\d\s+-\s+)(.+)$/,
    /^(\s*\+?\d[\d\s().-]{5,}\d\s+)(.+)$/,
  ];

  for (const pattern of combinedPatterns) {
    const match = input.match(pattern);
    if (match) {
      const prefix = match[1];
      const handle = match[2];
      const suffix = match[3] || '';
      if (/\p{L}/u.test(handle) && !handle.trimStart().startsWith('@')) {
        const leadingWs = handle.match(/^\s*/)?.[0] || '';
        return `${prefix}${leadingWs}@${handle.trimStart()}${suffix}`;
      }
      return input;
    }
  }

  // Standalone username: if it contains even 1 letter, automatically add @ in front.
  if (/\p{L}/u.test(trimmed)) {
    const leadingWs = input.match(/^\s*/)?.[0] || '';
    return `${leadingWs}@${input.trimStart()}`;
  }

  return input;
}

/**
 * Parses any date-time string (DD/MM/YYYY with optional time, or standard formats)
 * in a robust manner. Returns both the timestamp and a Date object.
 */
export function parseDateStringToTimestamp(dueText: string, defaultTimestamp: number): { timestamp: number; date: Date } {
  if (!dueText || !dueText.trim()) {
    return { timestamp: defaultTimestamp, date: new Date(defaultTimestamp) };
  }

const cleanText = dueText
  .replace(/\s+at\s+/i, ' ')
  .trim();

// 1. Parse DD/MM/YYYY or DD-MM-YYYY
// This prevents JavaScript from reading 06/07/2026 as June 7.
const localDateMatch = cleanText.match(
  /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?\s*(AM|PM)?)?$/i
);

if (localDateMatch) {
  const day = Number(localDateMatch[1]);
  const month = Number(localDateMatch[2]);
  const year = Number(localDateMatch[3]);

  let hours = Number(localDateMatch[4] || 0);
  const minutes = Number(localDateMatch[5] || 0);
  const seconds = Number(localDateMatch[6] || 0);
  const meridiem = String(
    localDateMatch[7] || ''
  ).toUpperCase();

  if (meridiem === 'PM' && hours < 12) {
    hours += 12;
  }

  if (meridiem === 'AM' && hours === 12) {
    hours = 0;
  }

  const parsedDate = new Date(
    year,
    month - 1,
    day,
    hours,
    minutes,
    seconds,
    0
  );

  const isValid =
    parsedDate.getFullYear() === year &&
    parsedDate.getMonth() === month - 1 &&
    parsedDate.getDate() === day &&
    parsedDate.getHours() === hours &&
    parsedDate.getMinutes() === minutes &&
    parsedDate.getSeconds() === seconds;

  if (isValid) {
    return {
      timestamp: parsedDate.getTime(),
      date: parsedDate
    };
  }
}

// 2. Parse YYYY-MM-DD
const isoMatch = cleanText.match(
  /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s+(\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?\s*(AM|PM)?)?$/i
);
if (isoMatch) {
  const year = Number(isoMatch[1]);
  const month = Number(isoMatch[2]);
  const day = Number(isoMatch[3]);

  let hours = Number(isoMatch[4] || 0);
  const minutes = Number(isoMatch[5] || 0);
  const seconds = Number(isoMatch[6] || 0);
  const meridiem = String(isoMatch[7] || '').toUpperCase();

  if (meridiem === 'PM' && hours < 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;

  const parsedDate = new Date(year, month - 1, day, hours, minutes, seconds, 0);
  if (!isNaN(parsedDate.getTime())) {
    return {
      timestamp: parsedDate.getTime(),
      date: parsedDate
    };
  }
}

// 3. Normalize Malay month names to English for JS Date parser
const malayMonthsMap: Record<string, string> = {
  januari: 'Jan', jan: 'Jan',
  februari: 'Feb', feb: 'Feb',
  mac: 'Mar',
  april: 'Apr', apr: 'Apr',
  mei: 'May',
  jun: 'Jun',
  julai: 'Jul', jul: 'Jul',
  ogos: 'Aug', ogo: 'Aug',
  september: 'Sep', sep: 'Sep',
  oktober: 'Oct', okt: 'Oct',
  november: 'Nov', nov: 'Nov',
  disember: 'Dec', dis: 'Dec'
};

let normalizedText = cleanText;
for (const [mMalay, mEng] of Object.entries(malayMonthsMap)) {
  const regex = new RegExp(`\\b${mMalay}\\b`, 'gi');
  if (regex.test(normalizedText)) {
    normalizedText = normalizedText.replace(regex, mEng);
    break;
  }
}

const directDate = new Date(normalizedText);

if (!isNaN(directDate.getTime())) {
  return {
    timestamp: directDate.getTime(),
    date: directDate
  };
}

return {
  timestamp: defaultTimestamp,
  date: new Date(defaultTimestamp)
};
}

export function normalizePhoneDigits(phone?: any): string {
  if (!phone) return '';
  const parsed = parsePhoneAndUsername(phone);
  if (parsed.isPlaceholder) return '';

  if (parsed.phone) {
    let digits = parsed.phone.replace(/\D/g, '');
    if (digits.startsWith('60')) digits = digits.slice(2);
    else if (digits.startsWith('0')) digits = digits.slice(1);
    if (digits) return digits;
  }

  if (parsed.username) {
    return parsed.username.replace(/^@+/, '').toLowerCase().trim();
  }

  return '';
}

export function normalizeNameStr(name?: string): string {
  if (!name) return '';
  return String(name).trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isEditOrderValue(orderVal?: unknown): boolean {
  if (!orderVal) return false;
  return String(orderVal).trim().toLowerCase().includes('edit');
}

export function parseMainType(orderVal?: string): string {
  if (!orderVal) return 'Pesanan';
  const trimmed = String(orderVal).trim();
  const lower = trimmed.toLowerCase();
  
  if (lower.includes('resume') || lower.includes('cv')) return 'Resume';
  if (lower.includes('surat') || lower.includes('letter')) return 'Surat';
  if (lower.includes('edit')) return 'Edit PDF';
  if (lower.includes('borang')) return 'Borang';
  
  return trimmed || 'Pesanan';
}

export function getOrderDisplayLabel(state?: {
  customerOrder?: string;
  mainType?: string;
  customDoc?: string;
  isEditMode?: boolean;
} | null): string {
  if (!state) return 'Pesanan';
  const customerOrder = String(state.customerOrder || '').trim();
  const mainType = String(state.mainType || '').trim();
  const customDoc = String(state.customDoc || '').trim();
  const isEdit = Boolean(state.isEditMode) || isEditOrderValue(customerOrder) || isEditOrderValue(mainType);

  if (customerOrder) {
    const lowerOrder = customerOrder.toLowerCase();
    if (lowerOrder === 'lain2' || lowerOrder === 'lain-lain') {
      const base = customDoc || customerOrder;
      return isEdit && !isEditOrderValue(base) ? `${base} (Edit)` : base;
    }
    if (lowerOrder === 'resume' && isEdit) {
      return 'Edit Resume';
    }
    return isEdit && !isEditOrderValue(customerOrder) ? `${customerOrder} (Edit)` : customerOrder;
  }

  if (mainType === 'Lain-lain') {
    const base = customDoc || 'Dokumen';
    return isEdit && !isEditOrderValue(base) ? `${base} (Edit)` : base;
  }

  if (mainType === 'Resume' && isEdit) {
    return 'Edit Resume';
  }

  if (mainType) {
    return isEdit && !isEditOrderValue(mainType) ? `${mainType} (Edit)` : mainType;
  }

  return isEdit ? 'Edit' : 'Pesanan';
}

export function isTemporaryOrderId(id?: unknown): boolean {
  const s = String(id ?? '').trim();
  if (!s) return true;
  const lower = s.toLowerCase();
  if (lower.startsWith('sync-') || lower.startsWith('temp-') || lower.startsWith('draft_') || lower.startsWith('order-')) {
    return true;
  }
  // Numeric timestamp IDs generated by ConfirmationView (Date.now().toString())
  if (/^\d{10,}$/.test(s)) {
    return true;
  }
  return false;
}

export function areDueDatesCompatible(
  dueA?: unknown,
  tsA?: unknown,
  dueB?: unknown,
  tsB?: unknown
): boolean {
  const strA = String(dueA ?? '').trim();
  const strB = String(dueB ?? '').trim();
  const numA = typeof tsA === 'number' && Number.isFinite(tsA) && tsA > 0
    ? tsA
    : (strA ? parseDateStringToTimestamp(strA, 0).timestamp : 0);
  const numB = typeof tsB === 'number' && Number.isFinite(tsB) && tsB > 0
    ? tsB
    : (strB ? parseDateStringToTimestamp(strB, 0).timestamp : 0);

  if (numA > 0 && numB > 0) {
    const dA = new Date(numA);
    const dB = new Date(numB);
    const sameCalendarDay =
      dA.getFullYear() === dB.getFullYear() &&
      dA.getMonth() === dB.getMonth() &&
      dA.getDate() === dB.getDate();
    return sameCalendarDay || Math.abs(numA - numB) <= 6 * 3600 * 1000;
  }

  if (strA && strB) {
    return strA.toLowerCase().replace(/\s+/g, ' ') === strB.toLowerCase().replace(/\s+/g, ' ');
  }

  return false;
}

function collectPreviousIds(preferredId: string, ...sources: unknown[]): string[] {
  const set = new Set<string>();
  const addOne = (val: unknown) => {
    const s = String(val ?? '').trim();
    if (s && s !== preferredId) {
      set.add(s);
    }
  };
  for (const src of sources) {
    if (Array.isArray(src)) {
      src.forEach(addOne);
    } else {
      addOne(src);
    }
  }
  return Array.from(set).slice(-20);
}

export function reconcileOrdersByUniqueId<T extends OrderHistoryItem = OrderHistoryItem>(items: T[]): T[] {
  if (!items || !Array.isArray(items) || items.length === 0) return [];

  const orderIdMap = new Map<string, T>();
  const aliasToCanonical = new Map<string, string>();
  const unmatched: T[] = [];

  const registerAliases = (canonicalKey: string, item: T) => {
    const st: any = item.state || {};
    const candidates = [item.id, st.orderId, st.historyId, ...(Array.isArray(st.previousOrderIds) ? st.previousOrderIds : [])];
    for (const c of candidates) {
      const s = String(c ?? '').trim().toLowerCase();
      if (s && !isTemporaryOrderId(s)) {
        aliasToCanonical.set(s, canonicalKey);
      }
    }
  };

  for (const item of items) {
    if (!item) continue;
    const normalizedItem: T = {
      ...item,
      id: item.id !== undefined && item.id !== null ? String(item.id).trim() : '',
    };
    const itemState: any = normalizedItem.state || {};
    const rawOrderId = String(itemState.orderId || normalizedItem.id || '').trim();
    const cleanOrderId = rawOrderId.toLowerCase();
    const isTemp = isTemporaryOrderId(rawOrderId);

    if (!isTemp) {
      // Check if this permanent ID matches an existing canonical key or alias
      let targetKey = cleanOrderId;
      if (!orderIdMap.has(targetKey)) {
        if (aliasToCanonical.has(targetKey)) {
          targetKey = aliasToCanonical.get(targetKey)!;
        } else if (normalizedItem.id && !isTemporaryOrderId(normalizedItem.id)) {
          const idKey = normalizedItem.id.toLowerCase();
          if (orderIdMap.has(idKey)) targetKey = idKey;
          else if (aliasToCanonical.has(idKey)) targetKey = aliasToCanonical.get(idKey)!;
        }
      }

      if (!orderIdMap.has(targetKey) && Array.isArray(itemState.previousOrderIds)) {
        for (const prevId of itemState.previousOrderIds) {
          const pKey = String(prevId || '').trim().toLowerCase();
          if (pKey && orderIdMap.has(pKey)) {
            targetKey = pKey;
            break;
          }
          if (pKey && aliasToCanonical.has(pKey)) {
            targetKey = aliasToCanonical.get(pKey)!;
            break;
          }
        }
      }

      if (!orderIdMap.has(targetKey)) {
        orderIdMap.set(targetKey, normalizedItem);
        registerAliases(targetKey, normalizedItem);
      } else {
        const existing = orderIdMap.get(targetKey)!;
        const exState: any = existing.state || {};
        const exOrderId = String(exState.orderId || existing.id || '').trim();
        // Only guard against accidental alias collision if both carry different permanent orderIds AND different due dates
        const samePrimaryId = exOrderId.toLowerCase() === cleanOrderId;
        const hasDifferentDue =
          !samePrimaryId &&
          (exState.customerDue || exState.dueTimestamp) &&
          (itemState.customerDue || itemState.dueTimestamp) &&
          !areDueDatesCompatible(exState.customerDue, exState.dueTimestamp, itemState.customerDue, itemState.dueTimestamp);

        if (hasDifferentDue) {
          orderIdMap.set(cleanOrderId, normalizedItem);
          registerAliases(cleanOrderId, normalizedItem);
        } else {
          const merged = mergeOrderRecords(existing, normalizedItem);
          orderIdMap.set(targetKey, merged);
          registerAliases(targetKey, merged);
        }
      }
    } else {
      unmatched.push(normalizedItem);
    }
  }

  const result: T[] = Array.from(orderIdMap.values());

  for (const item of unmatched) {
    const itemState: any = item.state || {};
    const normName = normalizeNameStr(itemState.customerName || itemState.name);
    const normPhone = normalizePhoneDigits(itemState.customerPhone || itemState.phone);
    const rawOrderType = String(itemState.customerOrder || itemState.mainType || '').trim().toLowerCase();
    const itemTs = Number(item.timestamp) || Number(itemState.timestamp) || 0;
    const itemHasDue = Boolean(String(itemState.customerDue || '').trim() || Number(itemState.dueTimestamp) > 0);

    let matchIdx = -1;

    for (let i = 0; i < result.length; i++) {
      const existing = result[i];
      const exState: any = existing.state || {};
      const exName = normalizeNameStr(exState.customerName || exState.name);
      const exPhone = normalizePhoneDigits(exState.customerPhone || exState.phone);
      const exOrderType = String(exState.customerOrder || exState.mainType || '').trim().toLowerCase();
      const exTs = Number(existing.timestamp) || Number(exState.timestamp) || 0;
      const exHasDue = Boolean(String(exState.customerDue || '').trim() || Number(exState.dueTimestamp) > 0);
      const bothHaveDue = itemHasDue && exHasDue;
      const dueCompatible = !bothHaveDue || areDueDatesCompatible(itemState.customerDue, itemState.dueTimestamp, exState.customerDue, exState.dueTimestamp);

      // 1. Same historyId or previousOrderIds match
      if (
        (itemState.historyId && exState.historyId && itemState.historyId === exState.historyId) ||
        (item.id && Array.isArray(exState.previousOrderIds) && exState.previousOrderIds.includes(item.id)) ||
        (existing.id && Array.isArray(itemState.previousOrderIds) && itemState.previousOrderIds.includes(existing.id))
      ) {
        if (dueCompatible) {
          matchIdx = i;
          break;
        }
      }

      // 2. Name + Phone match (require compatible due date when both have due dates so repeat customers aren't collapsed)
      if (normName && normPhone && exName && exPhone) {
        if (normName === exName && normPhone === exPhone && dueCompatible) {
          matchIdx = i;
          break;
        }
      }

      // 3. Name + Order type match (require compatible due date when both have due dates)
      if (normName && exName && normName === exName) {
        if ((!rawOrderType || !exOrderType || rawOrderType === exOrderType) && dueCompatible) {
          matchIdx = i;
          break;
        }
      }

      // 4. Unnamed ghost item match (merges empty draft created during message generation into populated customer order)
      if (!normName && !normPhone && (exName || exPhone)) {
        if (rawOrderType && exOrderType && rawOrderType === exOrderType) {
          if (itemTs === 0 || exTs === 0 || Math.abs(itemTs - exTs) < 3600000) {
            matchIdx = i;
            break;
          }
        }
      }
    }

    if (matchIdx !== -1) {
      result[matchIdx] = mergeOrderRecords(result[matchIdx], item);
    } else {
      result.push(item);
    }
  }

  // Filter out any lingering completely empty ghost records if a populated record for the same type exists
  const populatedTypes = new Set<string>();
  result.forEach(item => {
    const s: any = item.state || {};
    const name = String(s.customerName || s.name || '').trim();
    const phone = String(s.customerPhone || s.phone || '').trim();
    const type = String(s.customerOrder || s.mainType || '').trim().toLowerCase();
    if (name || phone) {
      if (type) populatedTypes.add(type);
    }
  });

  const filtered = result.filter(item => {
    const s: any = item.state || {};
    const name = String(s.customerName || s.name || '').trim();
    const phone = String(s.customerPhone || s.phone || '').trim();
    const type = String(s.customerOrder || s.mainType || '').trim().toLowerCase();
    if (!name && !phone && type && populatedTypes.has(type)) {
      return false;
    }
    return true;
  });

  // Unify item.id with canonical permanent state.orderId when available & guarantee unique React-safe item.id
  const seenItemIds = new Map<string, number>();
  return filtered.map((item, idx) => {
    const s: any = item.state || {};
    const rawItemId = String(item.id || '').trim();
    const rawOrderId = String(s.orderId || '').trim();
    let targetId = rawItemId || rawOrderId || `order-${idx}`;
    let prevIds = Array.isArray(s.previousOrderIds) ? s.previousOrderIds : [];

    if (rawOrderId && !isTemporaryOrderId(rawOrderId) && rawItemId !== rawOrderId && !seenItemIds.has(rawOrderId)) {
      prevIds = collectPreviousIds(rawOrderId, prevIds, rawItemId, s.historyId);
      targetId = rawOrderId;
    }

    const count = seenItemIds.get(targetId) || 0;
    seenItemIds.set(targetId, count + 1);
    if (count === 0) {
      if (item.id === targetId && s.historyId === targetId && prevIds.length === (s.previousOrderIds?.length || 0)) {
        return item;
      }
      return {
        ...item,
        id: targetId,
        state: {
          ...s,
          historyId: targetId,
          ...(prevIds.length > 0 ? { previousOrderIds: prevIds } : {}),
        },
      };
    }

    const fallbackUnique = rawOrderId && !seenItemIds.has(rawOrderId)
      ? rawOrderId
      : `${targetId}__${count + 1}`;
    seenItemIds.set(fallbackUnique, 1);
    return { ...item, id: fallbackUnique };
  });
}

function mergeOrderRecords<T extends OrderHistoryItem = OrderHistoryItem>(a: T, b: T): T {
  const aState: any = a.state || {};
  const bState: any = b.state || {};

  const aMod = Number(aState.lastModifiedLocally) || Number(aState.syncLastSuccess) || Number(a.timestamp) || 0;
  const bMod = Number(bState.lastModifiedLocally) || Number(bState.syncLastSuccess) || Number(b.timestamp) || 0;
  const newer = bMod >= aMod ? b : a;
  const older = bMod >= aMod ? a : b;
  const newerState: any = newer.state || {};
  const olderState: any = older.state || {};

  const newerOrderId = String(newerState.orderId || newer.id || '').trim();
  const olderOrderId = String(olderState.orderId || older.id || '').trim();
  const newerOrderIsTemp = isTemporaryOrderId(newerOrderId);
  const olderOrderIsTemp = isTemporaryOrderId(olderOrderId);

  const preferredOrderId = !newerOrderIsTemp
    ? newerOrderId
    : !olderOrderIsTemp
      ? olderOrderId
      : newerOrderId || olderOrderId;

  const preferredId = String(
    !isTemporaryOrderId(preferredOrderId)
      ? preferredOrderId
      : !isTemporaryOrderId(newer.id)
        ? newer.id
        : !isTemporaryOrderId(older.id)
          ? older.id
          : newer.id || older.id || 'ORDER-' + Date.now()
  ).trim();

  const newerLink = String(newerState.orderLink || newerState.googleSheetLink || '').trim();
  const olderLink = String(olderState.orderLink || olderState.googleSheetLink || '').trim();
  const validLink = (newerLink && !newerLink.includes('Belum dimasukkan'))
    ? newerLink
    : (olderLink && !olderLink.includes('Belum dimasukkan'))
      ? olderLink
      : newerLink || olderLink;

  const mergedDelivered = newerState.isDelivered !== undefined
    ? Boolean(newerState.isDelivered)
    : Boolean(olderState.isDelivered);

  const mergedDeleted = newerState.isDeleted !== undefined
    ? Boolean(newerState.isDeleted)
    : Boolean(olderState.isDeleted);

  const newerTimestamp = Math.max(Number(a.timestamp) || 0, Number(b.timestamp) || 0) || Date.now();
  const previousOrderIds = collectPreviousIds(
    preferredId,
    a.id,
    aState.orderId,
    aState.historyId,
    aState.previousOrderIds,
    b.id,
    bState.orderId,
    bState.historyId,
    bState.previousOrderIds
  );

  const mergedSyncStatus =
    newerState.syncStatus && newerState.syncStatus !== 'saved_locally'
      ? newerState.syncStatus
      : (olderState.syncStatus === 'synced' ? 'synced' : (newerState.syncStatus || olderState.syncStatus || 'synced'));

  const resolvedCustomerOrder =
    newerState.customerOrder || olderState.customerOrder || newerState.mainType || olderState.mainType || 'Resume';
  const resolvedMainType =
    newerState.mainType || olderState.mainType || parseMainType(resolvedCustomerOrder);
  const resolvedEditMode = isEditOrderValue(resolvedCustomerOrder) ||
    isEditOrderValue(resolvedMainType) ||
    Boolean(newerState.isEditMode !== undefined ? newerState.isEditMode : olderState.isEditMode);

  const mergedState = {
    ...olderState,
    ...newerState,
    orderId: preferredOrderId || preferredId,
    historyId: preferredId,
    ...(previousOrderIds.length > 0 ? { previousOrderIds } : {}),
    isDelivered: mergedDelivered,
    isDeleted: mergedDeleted,
    orderLink: validLink,
    googleSheetLink: validLink,
    customerName: newerState.customerName || olderState.customerName || '',
    customerPhone: preserveContactUsername(newerState.customerPhone || newerState.phone, olderState.customerPhone || olderState.phone) || olderState.customerPhone || olderState.phone || '',
    mainType: resolvedMainType,
    customerOrder: resolvedCustomerOrder,
    isEditMode: resolvedEditMode,
    dueTimestamp: newerState.dueTimestamp || olderState.dueTimestamp || 0,
    customerDue: newerState.customerDue || olderState.customerDue || '',
    hasNotified: Boolean(aState.hasNotified || bState.hasNotified),
    hasDueAlerted: Boolean(aState.hasDueAlerted || bState.hasDueAlerted),
    hasThreeHourChecked: Boolean(aState.hasThreeHourChecked || bState.hasThreeHourChecked),
    threeHourAlerted: Boolean(aState.threeHourAlerted || bState.threeHourAlerted),
    lastModifiedLocally: Math.max(Number(aState.lastModifiedLocally) || 0, Number(bState.lastModifiedLocally) || 0) || undefined,
    syncLastSuccess: Math.max(Number(aState.syncLastSuccess) || 0, Number(bState.syncLastSuccess) || 0) || undefined,
    syncStatus: mergedSyncStatus
  };

  const preservedMessages = (Array.isArray(newer.messages) && newer.messages.length > 0)
    ? newer.messages
    : (Array.isArray(older.messages) ? older.messages : []);

  return {
    ...newer,
    id: preferredId,
    timestamp: newerTimestamp,
    messages: preservedMessages,
    state: mergedState
  };
}

export function deduplicateHistoryList(items: any[]): any[] {
  return reconcileOrdersByUniqueId(items);
}

/**
 * Explicitly maps specific source columns/properties (e.g. Column L 'BAYARAN', harga, itemPrice, price, pendapatan)
 * to the 'Pendapatan' numeric value.
 * Safely handles null, undefined, NaN, formatted currency strings (RM 50.00), and ignores non-numeric descriptions.
 */
export function extractPendapatanValue(source: any): number {
  if (source === null || source === undefined) return 0;

  const parseNumber = (val: any): number => {
    if (val === null || val === undefined) return 0;
    if (typeof val === 'number') {
      return isFinite(val) && !isNaN(val) ? Math.max(0, val) : 0;
    }
    const strVal = String(val).trim();
    if (!strVal) return 0;

    // Check if string contains digits
    if (!/\d/.test(strVal)) return 0;

    // Standardize comma to dot for decimal conversion and strip non-numeric characters except dot
    const cleanedStr = strVal.replace(/,/g, '.').replace(/[^0-9.]/g, '');
    if (!cleanedStr) return 0;

    const parsed = parseFloat(cleanedStr);
    return isFinite(parsed) && !isNaN(parsed) ? Math.max(0, parsed) : 0;
  };

  // 1. Array source (e.g. Google Sheet row array: Column L = Index 11 [BAYARAN])
  if (Array.isArray(source)) {
    // Check index 11 (Column L - Bayaran) first
    const valL = parseNumber(source[11]);
    if (valL > 0) return valL;

    // Check index 12 if present
    const valM = parseNumber(source[12]);
    if (valM > 0) return valM;

    // Fallback to index 6 only if it resolves to a valid number
    const valG = parseNumber(source[6]);
    if (valG > 0) return valG;

    return 0;
  } 

  // 2. Object source (e.g. Order object, item, or item.state)
  if (typeof source === 'object') {
    const st = source.state || source;

    // List of candidate fields in order of precedence
    const candidates = [
      st.bayaran,
      st.harga,
      st.itemPrice,
      st.price,
      st.pendapatan,
      st.amount,
      st.totalPrice,
      source.bayaran,
      source.harga,
      source.itemPrice,
      source.price,
      source.pendapatan
    ];

    for (const c of candidates) {
      if (c !== undefined && c !== null && c !== '') {
        const val = parseNumber(c);
        if (val > 0) return val;
      }
    }

    return 0;
  } 

  // 3. Direct primitive value (number or string)
  return parseNumber(source);
}

/**
 * Safely parses JSON text from Google Apps Script / proxy responses and throws a clear contextual error
 * if an HTML page or malformed payload is received instead of silently failing.
 */
export function parseJsonResponse<T = any>(text: string): T {
  const trimmed = (text || '').trim();
  if (!trimmed) {
    throw new Error('Empty response received from Google Apps Script');
  }
  if (trimmed.startsWith('<')) {
    throw new Error('Google Apps Script returned an HTML page instead of JSON. Check Web App access ("Anyone") and URL.');
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch (err: any) {
    throw new Error(`Invalid JSON payload from Google Apps Script: ${err?.message || 'parse error'}`);
  }
}

/**
 * Executes a read-only Google Apps Script request using fetch + JSON:
 * 1. Authenticated Express backend proxy `/api/sync-proxy?url=...` (recommended)
 * 2. Direct browser `fetch()` fallback when unauthenticated / offline proxy 404
 * Never injects external `<script>` tags (JSONP removed).
 */
export async function smartFetchGoogleScript<T = any>(
  urlInput: URL | string,
  timeoutMs = 50000
): Promise<T> {
  const parsedTarget = typeof urlInput === 'string' ? new URL(urlInput) : new URL(urlInput.toString());
  parsedTarget.searchParams.delete('callback');

  const secret = (safeGetLocalStorage('db_script_secret') || '').trim();
  if (secret && !parsedTarget.searchParams.has('secret')) {
    parsedTarget.searchParams.set('secret', secret);
  }

  const requestUrl = parsedTarget.toString();

  try {
    const relay = await fetch('/api/sheet-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: requestUrl }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (relay.status !== 404) {
      const result = await relay.json();
      if (!relay.ok) throw new Error(result.error || 'Google Sheet request failed');
      return result as T;
    }
  } catch (relayErr: any) {
    if (relayErr?.name === 'AbortError') throw relayErr;
  }

  // Fallback 1b: GET /api/sync-proxy if /api/sheet-request returned 404
  try {
    const proxyRes = await fetch(`/api/sync-proxy?url=${encodeURIComponent(requestUrl)}`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (proxyRes.status !== 404) {
      const result = await proxyRes.json();
      if (!proxyRes.ok) throw new Error(result.error || 'Google Sheet request failed');
      return result as T;
    }
  } catch (proxyErr: any) {
    if (proxyErr?.name === 'AbortError') throw proxyErr;
  }

  // Strategy 2: Direct browser fetch with JSON (handled locally without global error suppression)
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), Math.min(timeoutMs, 50000));
  try {
    const resp = await fetch(requestUrl, {
      signal: controller.signal,
      redirect: 'follow',
    });
    clearTimeout(timeoutId);

    if (!resp.ok) {
      throw new Error(`Google Apps Script returned HTTP ${resp.status}`);
    }

    const text = await resp.text();
    return parseJsonResponse<T>(text);
  } catch (err: any) {
    clearTimeout(timeoutId);
    const detail = err?.name === 'AbortError'
      ? `Google Sheet request timed out after ${timeoutMs}ms`
      : (err?.message || 'Direct fetch blocked by CORS or network error');
    throw new Error(detail);
  }
}

export function getPendingOfflineQueueOrderIds(): Set<string> {
  const ids = new Set<string>();
  try {
    const raw = safeGetLocalStorage('db_offline_sync_queue');
    if (!raw) return ids;
    const queue = JSON.parse(raw);
    if (!Array.isArray(queue)) return ids;
    for (const q of queue) {
      const action = q?.payload?.action;
      if (action && action !== 'update_delivered' && action !== 'update_order' && action !== 'delete_order') {
        continue;
      }
      const candidates = [
        q?.id,
        q?.payload?.orderId,
        q?.payload?.oldOrderId,
        Array.isArray(q?.payload?.rowData) ? q.payload.rowData[10] : undefined,
      ];
      for (const c of candidates) {
        const s = String(c ?? '').trim();
        if (s) ids.add(s);
      }
    }
  } catch {
    // ignore malformed queue
  }
  return ids;
}

export function hasPendingSyncForOrder(
  pendingIds: Set<string>,
  item: { id?: unknown; state?: any } | null | undefined
): boolean {
  if (!item) return false;
  const st = item.state || {};
  if (
    st.syncStatus === 'syncing' ||
    st.syncStatus === 'failed' ||
    st.syncStatus === 'sent_unverified'
  ) {
    return true;
  }
  if (pendingIds.size === 0) return false;
  const candidates = [
    item.id,
    st.orderId,
    st.historyId,
    ...(Array.isArray(st.previousOrderIds) ? st.previousOrderIds : []),
  ];
  return candidates.some((c) => {
    const s = String(c ?? '').trim();
    return Boolean(s && pendingIds.has(s));
  });
}

export function dedupeSyncedSheetOrders<T extends Record<string, any>>(orders: T[]): T[] {
  if (!Array.isArray(orders) || orders.length <= 1) return Array.isArray(orders) ? orders : [];
  const byPermanentId = new Map<string, number>();
  const out: T[] = [];

  for (const row of orders) {
    if (!row || typeof row !== 'object') continue;
    const rawId = String(row.orderId ?? '').trim();
    if (!rawId || isTemporaryOrderId(rawId)) {
      out.push(row);
      continue;
    }
    const key = rawId.toLowerCase();
    const existingIdx = byPermanentId.get(key);
    if (existingIdx === undefined) {
      byPermanentId.set(key, out.length);
      out.push(row);
    } else {
      const existing = out[existingIdx];
      out[existingIdx] = {
        ...existing,
        ...row,
        isDelivered: Boolean(existing.isDelivered || row.isDelivered),
        link: String(row.link || existing.link || ''),
      };
    }
  }

  return out;
}

