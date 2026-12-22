import type { CurrencyCode, ProposalStatus } from '../data/types';

export const CURRENCIES: readonly { code: CurrencyCode; label: string; symbol: string }[] = [
  { code: 'INR', label: 'Indian Rupee (INR)', symbol: '\u20B9' },
  { code: 'USD', label: 'US Dollar (USD)', symbol: '$' },
  { code: 'EUR', label: 'Euro (EUR)', symbol: '\u20AC' },
  { code: 'GBP', label: 'British Pound (GBP)', symbol: '\u00A3' },
];

export const PROPOSAL_STATUS_OPTIONS: readonly { id: ProposalStatus; label: string }[] = [
  { id: 'draft', label: 'Draft' },
  { id: 'sent', label: 'Sent' },
  { id: 'in_discussion', label: 'In discussion' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'declined', label: 'Declined' },
  { id: 'archived', label: 'Archived' },
];

export function formatProposalStatusLabel(status: ProposalStatus): string {
  return PROPOSAL_STATUS_OPTIONS.find((item) => item.id === status)?.label ?? status;
}

export function getAllowedNextStatuses(
  current: ProposalStatus,
  previousStatus: Exclude<ProposalStatus, 'archived'> | null,
): ProposalStatus[] {
  switch (current) {
    case 'draft':
      return ['sent', 'archived'];
    case 'sent':
      return ['in_discussion', 'accepted', 'declined', 'archived'];
    case 'in_discussion':
      return ['accepted', 'declined', 'archived'];
    case 'accepted':
      return ['archived'];
    case 'declined':
      return ['archived'];
    case 'archived':
      return [previousStatus ?? 'draft'];
  }
}

export function parseMajorToMinorSafe(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '');
  if (cleaned === '') return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const padded = frac.padEnd(2, '0');
  const total = BigInt(whole) * 100n + BigInt(padded);
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(total);
}

export function calculateTotalsExact(
  pricesMinor: number[],
  advancePercent: number,
): { totalMinor: number; advanceMinor: number; balanceMinor: number } {
  let totalBig = 0n;
  for (const val of pricesMinor) {
    if (Number.isSafeInteger(val) && val >= 0) {
      totalBig += BigInt(val);
    }
  }
  const pct = Math.min(100, Math.max(0, Math.round(advancePercent)));
  const advanceBig = (totalBig * BigInt(pct) + 50n) / 100n;
  return {
    totalMinor: Number(totalBig),
    advanceMinor: Number(advanceBig),
    balanceMinor: Number(totalBig - advanceBig),
  };
}

function groupIndian(wholeDigits: string): string {
  if (wholeDigits.length <= 3) return wholeDigits;
  return `${wholeDigits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${wholeDigits.slice(-3)}`;
}

function groupWestern(wholeDigits: string): string {
  return wholeDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatMinorCurrency(minor: number, currency: CurrencyCode): string {
  const meta = CURRENCIES.find((c) => c.code === currency) ?? CURRENCIES[0];
  const safe = Math.trunc(minor);
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  const whole = String(Math.floor(abs / 100));
  const frac = String(abs % 100).padStart(2, '0');
  const grouped = currency === 'INR' ? groupIndian(whole) : groupWestern(whole);
  return `${sign}${meta.symbol}${grouped}${frac === '00' ? '' : `.${frac}`}`;
}

export function formatMinorForInput(minor: number): string {
  const safe = Math.max(0, Math.trunc(minor));
  const whole = String(Math.floor(safe / 100));
  const frac = String(safe % 100).padStart(2, '0');
  return frac === '00' ? whole : `${whole}.${frac}`;
}

export function defaultValidUntilLocal(daysFromNow = 14): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysFromNow);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatProposalDate(raw: string | null | undefined): string {
  if (!raw) return 'Not set';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-').map(Number);
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(y, m - 1, d));
  }
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}
