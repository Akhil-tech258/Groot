import type { ReplyType } from './stageRules.ts';

export type FollowUpChannel = 'whatsapp' | 'email' | 'call' | 'other';
export type FollowUpStatus = 'pending' | 'done' | 'snoozed' | 'cancelled';

export interface ProposedFollowUp {
  dueDate: string | null;
  requiresDateChoice: boolean;
  channel: FollowUpChannel;
  reason: string;
}

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateKey(value: string | null | undefined): value is string {
  if (!value || !DATE_KEY_PATTERN.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const parsed = new Date(y, m - 1, d);
  return parsed.getFullYear() === y && parsed.getMonth() === m - 1 && parsed.getDate() === d;
}

export function getLocalDateKey(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function extractDateKey(value: string): string {
  if (DATE_KEY_PATTERN.test(value)) {
    return value;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value.slice(0, 10);
  }
  return getLocalDateKey(parsed);
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const next = new Date(y, m - 1, d);
  next.setDate(next.getDate() + days);
  return getLocalDateKey(next);
}

// Builds the default editable follow-up suggestion for a given client reply.
export function buildProposedFollowUpForReply(
  replyType: ReplyType,
  options: {
    todayKey: string;
    messageChannel?: 'whatsapp' | 'email' | null;
  },
): ProposedFollowUp | null {
  const preferredChannel: FollowUpChannel =
    options.messageChannel === 'email' ? 'email' : options.messageChannel === 'whatsapp' ? 'whatsapp' : 'whatsapp';

  switch (replyType) {
    case 'call_me_later':
      return {
        dueDate: null,
        requiresDateChoice: true,
        channel: 'call',
        reason: 'Call me later',
      };
    case 'asking_for_price':
      return {
        dueDate: addDaysToDateKey(options.todayKey, 1),
        requiresDateChoice: false,
        channel: preferredChannel,
        reason: 'Send price',
      };
    case 'interested':
      return {
        dueDate: addDaysToDateKey(options.todayKey, 1),
        requiresDateChoice: false,
        channel: preferredChannel,
        reason: 'Start prototype',
      };
    case 'not_interested':
      return null;
  }
}

export function isThreeDayFollowUpDue(input: {
  lastSentAt: string;
  hasAnyReply: boolean;
  hasPendingFollowUp: boolean;
  stage: string;
  now?: Date;
}): boolean {
  if (input.stage !== 'contacted' || input.hasAnyReply || input.hasPendingFollowUp) {
    return false;
  }
  const sentMs = Date.parse(input.lastSentAt);
  if (!Number.isFinite(sentMs)) {
    return false;
  }
  const nowMs = (input.now ?? new Date()).getTime();
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
  return nowMs - sentMs >= threeDaysMs;
}

export interface BucketableFollowUp {
  dueAt: string;
}

export function bucketFollowUps<T extends BucketableFollowUp>(
  items: T[],
  todayKey: string,
): { overdue: T[]; dueToday: T[]; upcoming: T[] } {
  const overdue: T[] = [];
  const dueToday: T[] = [];
  const upcoming: T[] = [];

  const sorted = [...items].sort((a, b) => {
    const keyA = extractDateKey(a.dueAt);
    const keyB = extractDateKey(b.dueAt);
    return keyA.localeCompare(keyB);
  });

  for (const item of sorted) {
    const key = extractDateKey(item.dueAt);
    if (key < todayKey) {
      overdue.push(item);
    } else if (key === todayKey) {
      dueToday.push(item);
    } else {
      upcoming.push(item);
    }
  }

  return { overdue, dueToday, upcoming };
}
