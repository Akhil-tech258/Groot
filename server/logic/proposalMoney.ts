export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'] as const;
export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

export const CURRENCY_META: Record<
  CurrencyCode,
  { code: CurrencyCode; label: string; symbol: string; pdfPrefix: string; minorUnit: string }
> = {
  INR: { code: 'INR', label: 'Indian Rupee (INR)', symbol: '\u20B9', pdfPrefix: 'Rs. ', minorUnit: 'paise' },
  USD: { code: 'USD', label: 'US Dollar (USD)', symbol: '$', pdfPrefix: 'USD ', minorUnit: 'cents' },
  EUR: { code: 'EUR', label: 'Euro (EUR)', symbol: '\u20AC', pdfPrefix: 'EUR ', minorUnit: 'cents' },
  GBP: { code: 'GBP', label: 'British Pound (GBP)', symbol: '\u00A3', pdfPrefix: 'GBP ', minorUnit: 'pence' },
};

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return (
    typeof value === 'string' &&
    (SUPPORTED_CURRENCIES as readonly string[]).includes(value)
  );
}

// Parses a decimal major-unit string strictly via string manipulation (zero floating-point math).
export function parseMajorToMinor(raw: string | number): number {
  const text = typeof raw === 'number' ? String(raw) : raw.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error('Enter a non-negative amount with up to 2 decimal places.');
  }
  const [wholePart, fracPart = ''] = text.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');
  const totalBig = BigInt(wholePart) * 100n + BigInt(paddedFrac);
  if (totalBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Amount is too large.');
  }
  return Number(totalBig);
}

export interface DeliverablePriceItem {
  unitPriceMinor: number;
}

export interface ProposalTotals {
  totalMinor: number;
  advancePercent: number;
  advanceMinor: number;
  balanceMinor: number;
}

// Exact integer arithmetic: advance + balance always equals total with zero rounding drift.
export function calculateProposalTotals(
  deliverables: DeliverablePriceItem[],
  advancePercent: number,
): ProposalTotals {
  if (!Number.isInteger(advancePercent) || advancePercent < 0 || advancePercent > 100) {
    throw new Error('Advance percentage must be a whole number between 0 and 100.');
  }

  let totalBig = 0n;
  for (const item of deliverables) {
    if (!Number.isSafeInteger(item.unitPriceMinor) || item.unitPriceMinor < 0) {
      throw new Error('Each deliverable price must be a non-negative whole number in smallest currency units.');
    }
    totalBig += BigInt(item.unitPriceMinor);
  }
  if (totalBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Proposal total is too large.');
  }

  // Integer half-up rounding: floor((total * pct + 50) / 100).
  const advanceBig = (totalBig * BigInt(advancePercent) + 50n) / 100n;
  const balanceBig = totalBig - advanceBig;

  return {
    totalMinor: Number(totalBig),
    advancePercent,
    advanceMinor: Number(advanceBig),
    balanceMinor: Number(balanceBig),
  };
}

function groupDigitsIndian(wholeDigits: string): string {
  if (wholeDigits.length <= 3) return wholeDigits;
  const lastThree = wholeDigits.slice(-3);
  const rest = wholeDigits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${lastThree}`;
}

function groupDigitsWestern(wholeDigits: string): string {
  return wholeDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function splitMinor(minor: number): { sign: string; whole: string; frac: string } {
  const safe = Math.trunc(minor);
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  const whole = String(Math.floor(abs / 100));
  const frac = String(abs % 100).padStart(2, '0');
  return { sign, whole, frac };
}

export function formatMinorCurrency(minor: number, currency: CurrencyCode): string {
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.INR;
  const { sign, whole, frac } = splitMinor(minor);
  const grouped = currency === 'INR' ? groupDigitsIndian(whole) : groupDigitsWestern(whole);
  const suffix = frac === '00' ? '' : `.${frac}`;
  return `${sign}${meta.symbol}${grouped}${suffix}`;
}

// ASCII-safe formatter for standard Type1 Helvetica PDF output (WinAnsi lacks the rupee glyph).
export function formatMinorPdfCurrency(minor: number, currency: CurrencyCode): string {
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.INR;
  const { sign, whole, frac } = splitMinor(minor);
  const grouped = currency === 'INR' ? groupDigitsIndian(whole) : groupDigitsWestern(whole);
  const suffix = frac === '00' ? '' : `.${frac}`;
  return `${sign}${meta.pdfPrefix}${grouped}${suffix}`;
}

export function formatMinorForInput(minor: number): string {
  const { whole, frac } = splitMinor(minor);
  return frac === '00' ? whole : `${whole}.${frac}`;
}
