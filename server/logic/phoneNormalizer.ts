export type PhoneType = 'mobile' | 'landline' | 'unknown';

export interface NormalizedPhoneResult {
  raw: string | null;
  normalized: string | null;
  phoneType: PhoneType;
  valid: boolean;
}

// Common Indian STD area codes starting with 6, 7, or 8 so numbers like 08772234567 are never mistaken for mobile.
const INDIA_STD_CODES_678 = new Set<string>([
  '612', '621', '631', '641', '651', '657', '661', '671', '674', '680',
  '712', '721', '724', '731', '734', '744', '751', '755', '761', '771',
  '788', '79',
  '80', '816', '820', '821', '824', '831', '832', '836', '842', '8518',
  '8562', '861', '863', '866', '870', '877', '8812', '883', '884', '891',
  '8922', '8942',
]);

export function sanitizeCountryCode(raw: string | null | undefined): string {
  const digits = (raw ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length >= 1 && digits.length <= 4) {
    return digits;
  }
  return '91';
}

function isIndiaLandlineWithLeadingZero(raw: string, localTenDigits: string): boolean {
  // Explicit STD separator format like 0877-2234567, 080 22345678, (044) 22345678.
  if (/^\(?0\d{2,4}\)?[\s\-/]+\d{6,8}$/.test(raw)) {
    // Exclude 09xx mobile prefixes written with a space after 09xxx? Standard Indian mobiles never split after 2-4 digits starting with 9.
    if (!/^09\d/.test(raw.replace(/[()\s]/g, ''))) {
      return true;
    }
  }
  // Indian STD codes starting with 1-5 are never mobile.
  if (/^[1-5]/.test(localTenDigits)) {
    return true;
  }
  // Check known STD area codes starting with 6, 7, or 8 when written with leading trunk 0.
  for (const len of [4, 3, 2]) {
    if (INDIA_STD_CODES_678.has(localTenDigits.slice(0, len))) {
      return true;
    }
  }
  return false;
}

function classifyIndianNumber(
  raw: string,
  localTenDigits: string,
  hadLeadingTrunkZero: boolean,
): PhoneType {
  if (!/^\d{10}$/.test(localTenDigits)) {
    return 'unknown';
  }
  if (hadLeadingTrunkZero && isIndiaLandlineWithLeadingZero(raw, localTenDigits)) {
    return 'landline';
  }
  const firstDigit = localTenDigits[0];
  if (firstDigit === '6' || firstDigit === '7' || firstDigit === '8' || firstDigit === '9') {
    // Also detect "+91 877-2234567" / "+91 80-22345678" style explicit area-code grouping.
    const withoutCc = raw.replace(/^\+?91[\s\-]*/, '').trim();
    if (/^\(?0?\d{2,4}\)?[\s\-]+\d{6,8}$/.test(withoutCc)) {
      const prefix = withoutCc.replace(/\D/g, '').replace(/^0/, '');
      const firstGroup = withoutCc.split(/[\s\-]+/)[0].replace(/\D/g, '').replace(/^0/, '');
      if (firstGroup.length >= 2 && firstGroup.length <= 4 && INDIA_STD_CODES_678.has(firstGroup) && prefix.length === 10) {
        return 'landline';
      }
    }
    return 'mobile';
  }
  return 'unknown';
}

// Normalizes raw phone input without guessing, padding, or inventing digits.
export function normalizePhoneNumber(
  rawInput: string | null | undefined,
  defaultCountryCode = '91',
): NormalizedPhoneResult {
  if (typeof rawInput !== 'string') {
    return { raw: null, normalized: null, phoneType: 'unknown', valid: false };
  }
  const raw = rawInput.trim();
  if (!raw) {
    return { raw: null, normalized: null, phoneType: 'unknown', valid: false };
  }

  // Reject inputs containing letters or unsupported symbols instead of scraping digits out of text.
  if (!/^[+\d\s()\-./]+$/.test(raw)) {
    return { raw, normalized: null, phoneType: 'unknown', valid: false };
  }

  const cc = sanitizeCountryCode(defaultCountryCode);
  let digits = raw.replace(/\D/g, '');
  if (!digits) {
    return { raw, normalized: null, phoneType: 'unknown', valid: false };
  }

  // Reject toll-free / short service numbers like 1800-123-456 or 100.
  if (digits.startsWith('1800') || digits.startsWith('1860')) {
    return { raw, normalized: null, phoneType: 'unknown', valid: false };
  }

  const hadDoubleZeroPrefix = digits.startsWith('00');
  if (hadDoubleZeroPrefix) {
    digits = digits.slice(2);
  }

  // Strip leading zeros to examine core digits, keeping track of single trunk zero (e.g. 09845079479, 0877-2234567).
  const hadSingleLeadingZero = !hadDoubleZeroPrefix && digits.startsWith('0');
  const stripped = digits.replace(/^0+/, '');

  // Case 1: 11 digits starting with a single 0 (e.g., 09845079479 or 0877-2234567).
  if (hadSingleLeadingZero && digits.length === 11 && stripped.length === 10) {
    const normalized = `${cc}${stripped}`;
    const phoneType: PhoneType =
      cc === '91' ? classifyIndianNumber(raw, stripped, true) : 'unknown';
    return { raw, normalized, phoneType, valid: true };
  }

  // Case 2: 10 digits with no country code and no trunk zero.
  if (!hadSingleLeadingZero && stripped.length === 10 && !raw.trim().startsWith('+')) {
    // Wait: check if it could already start with country code + 8 digits (only for rare 2-digit codes);
    // for the spec's rule, 10-digit numbers get the default country code added.
    const normalized = `${cc}${stripped}`;
    const phoneType: PhoneType =
      cc === '91' ? classifyIndianNumber(raw, stripped, false) : 'unknown';
    return { raw, normalized, phoneType, valid: true };
  }

  // Case 3: Already starts with the configured country code (e.g. +91 98450 79479, 91-98450-79479).
  if (stripped.startsWith(cc)) {
    const remainder = stripped.slice(cc.length);
    if (cc === '91') {
      // For India, accept exactly 10 local digits (or 11 if an internal trunk 0 followed +91, e.g. +91 0877-2234567).
      if (remainder.length === 10) {
        const normalized = `${cc}${remainder}`;
        return {
          raw,
          normalized,
          phoneType: classifyIndianNumber(raw, remainder, false),
          valid: true,
        };
      }
      if (remainder.length === 11 && remainder.startsWith('0')) {
        const localTen = remainder.slice(1);
        const normalized = `${cc}${localTen}`;
        return {
          raw,
          normalized,
          phoneType: classifyIndianNumber(raw, localTen, true),
          valid: true,
        };
      }
      return { raw, normalized: null, phoneType: 'unknown', valid: false };
    }

    if (stripped.length >= 10 && stripped.length <= 15) {
      return { raw, normalized: stripped, phoneType: 'unknown', valid: true };
    }
  }

  // Reject anything that does not match clean country-code rules.
  return { raw, normalized: null, phoneType: 'unknown', valid: false };
}

export function formatPhoneTypeLabel(phoneType: PhoneType): string {
  switch (phoneType) {
    case 'mobile':
      return 'Looks like a mobile number';
    case 'landline':
      return 'Landline';
    case 'unknown':
      return 'Unknown';
  }
}
