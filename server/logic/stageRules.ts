export const PIPELINE_STAGES = [
  'new',
  'contacted',
  'replied',
  'interested',
  'prototype_sent',
  'proposal_sent',
  'won',
  'lost',
] as const;

export type LeadStage = (typeof PIPELINE_STAGES)[number];

export const REPLY_TYPES = [
  'interested',
  'not_interested',
  'call_me_later',
  'asking_for_price',
] as const;

export type ReplyType = (typeof REPLY_TYPES)[number];

export type StageChangeReason =
  | 'initial'
  | 'sent_message'
  | 'reply_button'
  | 'call_outcome'
  | 'proposal_status'
  | 'manual';

export const STAGE_LABELS: Record<LeadStage, string> = {
  new: 'New',
  contacted: 'Contacted',
  replied: 'Replied',
  interested: 'Interested',
  prototype_sent: 'Prototype sent',
  proposal_sent: 'Proposal sent',
  won: 'Won',
  lost: 'Lost',
};

export const REPLY_LABELS: Record<ReplyType, string> = {
  interested: 'Interested',
  not_interested: 'Not interested',
  call_me_later: 'Call me later',
  asking_for_price: 'Asking for price',
};

export function isLeadStage(value: unknown): value is LeadStage {
  return typeof value === 'string' && (PIPELINE_STAGES as readonly string[]).includes(value);
}

export function isReplyType(value: unknown): value is ReplyType {
  return typeof value === 'string' && (REPLY_TYPES as readonly string[]).includes(value);
}

// Stage rule on reply: Interested -> Interested, Not interested -> Lost, any other reply -> Replied.
export function resolveStageForReply(replyType: ReplyType): LeadStage {
  switch (replyType) {
    case 'interested':
      return 'interested';
    case 'not_interested':
      return 'lost';
    case 'call_me_later':
    case 'asking_for_price':
      return 'replied';
  }
}

// Stage rule on marking a message sent: New moves to Contacted without demoting progressed leads.
export function resolveStageOnMessageSent(currentStage: LeadStage): LeadStage | null {
  if (currentStage === 'new') {
    return 'contacted';
  }
  return null;
}
