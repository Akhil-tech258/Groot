import { addDaysToDateKey, type FollowUpChannel } from './followUpRules.ts';
import type { LeadStage } from './stageRules.ts';

export const CALL_OUTCOMES = [
  'interested',
  'needs_time',
  'discussed_price',
  'not_interested',
  'no_answer',
] as const;

export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const CALL_OUTCOME_LABELS: Record<CallOutcome, string> = {
  interested: 'Interested',
  needs_time: 'Needs time',
  discussed_price: 'Discussed price',
  not_interested: 'Not interested',
  no_answer: 'No answer',
};

export function isCallOutcome(value: unknown): value is CallOutcome {
  return typeof value === 'string' && (CALL_OUTCOMES as readonly string[]).includes(value);
}

// Outcome to stage rule: Interested -> Interested, Not interested -> Lost, others keep current stage.
export function resolveStageForCallOutcome(outcome: CallOutcome): LeadStage | null {
  switch (outcome) {
    case 'interested':
      return 'interested';
    case 'not_interested':
      return 'lost';
    case 'needs_time':
    case 'discussed_price':
    case 'no_answer':
      return null;
  }
}

export interface ProposedCallFollowUp {
  dueDate: string;
  channel: FollowUpChannel;
  reason: string;
}

export function buildProposedFollowUpForCallOutcome(
  outcome: CallOutcome,
  todayKey: string,
): ProposedCallFollowUp | null {
  switch (outcome) {
    case 'no_answer':
      return {
        dueDate: addDaysToDateKey(todayKey, 1),
        channel: 'call',
        reason: 'Try calling again',
      };
    case 'interested':
      return {
        dueDate: addDaysToDateKey(todayKey, 1),
        channel: 'whatsapp',
        reason: 'Start prototype',
      };
    case 'discussed_price':
      return {
        dueDate: addDaysToDateKey(todayKey, 1),
        channel: 'whatsapp',
        reason: 'Follow up on price',
      };
    case 'needs_time':
      return {
        dueDate: addDaysToDateKey(todayKey, 3),
        channel: 'call',
        reason: 'Check back after call',
      };
    case 'not_interested':
      return null;
  }
}

export function buildTelHref(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) {
    return null;
  }
  const trimmed = rawPhone.trim();
  if (!trimmed) {
    return null;
  }
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    return null;
  }
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return 'Not recorded';
  }
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
