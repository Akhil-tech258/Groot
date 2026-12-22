import type { CallOutcome, FollowUpChannel, LeadStage } from '../data/types';
import { addDaysLocal } from './pipelineFormatters';

export const CALL_OUTCOME_OPTIONS: ReadonlyArray<{ id: CallOutcome; label: string }> = [
  { id: 'interested', label: 'Interested' },
  { id: 'needs_time', label: 'Needs time' },
  { id: 'discussed_price', label: 'Discussed price' },
  { id: 'not_interested', label: 'Not interested' },
  { id: 'no_answer', label: 'No answer' },
];

export function formatCallOutcomeLabel(outcome: CallOutcome): string {
  return CALL_OUTCOME_OPTIONS.find((item) => item.id === outcome)?.label ?? outcome;
}

export function formatCallDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return 'Not recorded';
  }
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function parseDurationText(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const colonMatch = /^(\d{1,3}):([0-5]?\d)$/.exec(trimmed);
  if (colonMatch) {
    return Number(colonMatch[1]) * 60 + Number(colonMatch[2]);
  }
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  return null;
}

export function buildTelHref(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  const trimmed = rawPhone.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

export function getDefaultCallOutcomeStage(outcome: CallOutcome): LeadStage | null {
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

export function getDefaultFollowUpForOutcome(outcome: CallOutcome): {
  include: boolean;
  dueDate: string;
  channel: FollowUpChannel;
  reason: string;
} {
  switch (outcome) {
    case 'no_answer':
      return {
        include: true,
        dueDate: addDaysLocal(1),
        channel: 'call',
        reason: 'Try calling again',
      };
    case 'interested':
      return {
        include: true,
        dueDate: addDaysLocal(1),
        channel: 'whatsapp',
        reason: 'Start prototype',
      };
    case 'discussed_price':
      return {
        include: true,
        dueDate: addDaysLocal(1),
        channel: 'whatsapp',
        reason: 'Follow up on price',
      };
    case 'needs_time':
      return {
        include: true,
        dueDate: addDaysLocal(3),
        channel: 'call',
        reason: 'Check back after call',
      };
    case 'not_interested':
      return {
        include: false,
        dueDate: addDaysLocal(1),
        channel: 'call',
        reason: 'Follow up',
      };
  }
}
