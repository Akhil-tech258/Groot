import { addDaysToDateKey, getLocalDateKey } from './followUpRules.ts';

export const PROPOSAL_STATUSES = [
  'draft',
  'sent',
  'in_discussion',
  'accepted',
  'declined',
  'archived',
] as const;

export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];
export type ActiveProposalStatus = Exclude<ProposalStatus, 'archived'>;

export const PROPOSAL_STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  in_discussion: 'In discussion',
  accepted: 'Accepted',
  declined: 'Declined',
  archived: 'Archived',
};

export const PROPOSAL_NO_RESPONSE_REMINDER_DAYS = 12;
export const PROPOSAL_AUTO_ARCHIVE_DAYS = 14;
export const PROPOSAL_EXPIRING_SOON_DAYS = 3;
export const DEFAULT_VALID_UNTIL_DAYS = 14;

export const DAY_MS = 24 * 60 * 60 * 1000;

export function isProposalStatus(value: unknown): value is ProposalStatus {
  return (
    typeof value === 'string' &&
    (PROPOSAL_STATUSES as readonly string[]).includes(value)
  );
}

export function getAllowedNextStatuses(
  current: ProposalStatus,
  previousStatus: ActiveProposalStatus | null,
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

export function canTransitionProposalStatus(
  current: ProposalStatus,
  target: ProposalStatus,
  previousStatus: ActiveProposalStatus | null,
): boolean {
  if (current === target) return false;
  return getAllowedNextStatuses(current, previousStatus).includes(target);
}

export function assertValidProposalTransition(
  current: ProposalStatus,
  target: ProposalStatus,
  previousStatus: ActiveProposalStatus | null,
): void {
  if (!canTransitionProposalStatus(current, target, previousStatus)) {
    throw new Error(
      `Cannot change proposal status from ${PROPOSAL_STATUS_LABELS[current]} to ${PROPOSAL_STATUS_LABELS[target]}.`,
    );
  }
}

export function resolveLeadStageForProposalStatus(input: {
  newStatus: ProposalStatus;
  hasOtherOpenProposal: boolean;
}): 'proposal_sent' | 'won' | 'lost' | null {
  switch (input.newStatus) {
    case 'sent':
      return 'proposal_sent';
    case 'accepted':
      return 'won';
    case 'declined':
      return input.hasOtherOpenProposal ? null : 'lost';
    default:
      return null;
  }
}

export function defaultValidUntilKey(now = new Date()): string {
  return addDaysToDateKey(getLocalDateKey(now), DEFAULT_VALID_UNTIL_DAYS);
}

export function isExpiringSoon(
  status: ProposalStatus,
  validUntilKey: string,
  todayKey = getLocalDateKey(),
): boolean {
  if (status === 'accepted' || status === 'declined' || status === 'archived') {
    return false;
  }
  const thresholdKey = addDaysToDateKey(todayKey, PROPOSAL_EXPIRING_SOON_DAYS);
  return validUntilKey <= thresholdKey;
}

export function isExpiredDate(
  status: ProposalStatus,
  validUntilKey: string,
  todayKey = getLocalDateKey(),
): boolean {
  if (status === 'accepted' || status === 'declined' || status === 'archived') {
    return false;
  }
  return validUntilKey < todayKey;
}

export function getNoResponseState(
  status: ProposalStatus,
  lastStatusChangedAt: string,
  now = new Date(),
): 'none' | 'reminder' | 'auto_archive' {
  if (status !== 'sent') {
    return 'none';
  }
  const changedMs = Date.parse(lastStatusChangedAt);
  if (!Number.isFinite(changedMs)) {
    return 'none';
  }
  const elapsedMs = now.getTime() - changedMs;
  if (elapsedMs >= PROPOSAL_AUTO_ARCHIVE_DAYS * DAY_MS) {
    return 'auto_archive';
  }
  if (elapsedMs >= PROPOSAL_NO_RESPONSE_REMINDER_DAYS * DAY_MS) {
    return 'reminder';
  }
  return 'none';
}

export function daysUntilAutoArchive(
  lastStatusChangedAt: string,
  now = new Date(),
): number {
  const changedMs = Date.parse(lastStatusChangedAt);
  if (!Number.isFinite(changedMs)) {
    return PROPOSAL_AUTO_ARCHIVE_DAYS;
  }
  const archiveAtMs = changedMs + PROPOSAL_AUTO_ARCHIVE_DAYS * DAY_MS;
  return Math.max(0, Math.ceil((archiveAtMs - now.getTime()) / DAY_MS));
}
