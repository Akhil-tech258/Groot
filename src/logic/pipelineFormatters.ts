import type {
  FollowUpChannel,
  LeadStage,
  MessageChannel,
  ReplyType,
  StageChangeReason,
} from '../data/types';

export const PIPELINE_STAGES: ReadonlyArray<{ id: LeadStage; label: string }> = [
  { id: 'new', label: 'New' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'replied', label: 'Replied' },
  { id: 'interested', label: 'Interested' },
  { id: 'prototype_sent', label: 'Prototype sent' },
  { id: 'proposal_sent', label: 'Proposal sent' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
];

export const REPLY_OPTIONS: ReadonlyArray<{ id: ReplyType; label: string }> = [
  { id: 'interested', label: 'Interested' },
  { id: 'not_interested', label: 'Not interested' },
  { id: 'call_me_later', label: 'Call me later' },
  { id: 'asking_for_price', label: 'Asking for price' },
];

export const FOLLOW_UP_CHANNELS: ReadonlyArray<{ id: FollowUpChannel; label: string }> = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'email', label: 'Email' },
  { id: 'call', label: 'Call' },
  { id: 'other', label: 'Other' },
];

export function formatStageLabel(stage: LeadStage | null | undefined): string {
  if (!stage) return 'None';
  return PIPELINE_STAGES.find((item) => item.id === stage)?.label ?? stage;
}

export function formatReplyLabel(reply: ReplyType | null | undefined): string {
  if (!reply) return 'None';
  return REPLY_OPTIONS.find((item) => item.id === reply)?.label ?? reply;
}

export function formatStageReasonLabel(reason: StageChangeReason): string {
  switch (reason) {
    case 'initial':
      return 'Initial';
    case 'sent_message':
      return 'Sent message';
    case 'reply_button':
      return 'Reply button';
    case 'call_outcome':
      return 'Call outcome';
    case 'proposal_status':
      return 'Proposal status';
    case 'manual':
      return 'Manual';
  }
}

export function formatFollowUpChannelLabel(channel: FollowUpChannel): string {
  return FOLLOW_UP_CHANNELS.find((item) => item.id === channel)?.label ?? channel;
}

export function addDaysLocal(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDueDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    return dateKey;
  }
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function getDefaultFollowUpDraft(
  replyType: ReplyType,
  messageChannel?: MessageChannel | null,
): { dueDate: string; channel: FollowUpChannel; reason: string; include: boolean } | null {
  const channel: FollowUpChannel =
    messageChannel === 'email' ? 'email' : messageChannel === 'whatsapp' ? 'whatsapp' : 'whatsapp';

  switch (replyType) {
    case 'call_me_later':
      return {
        dueDate: '',
        channel: 'call',
        reason: 'Call me later',
        include: true,
      };
    case 'asking_for_price':
      return {
        dueDate: addDaysLocal(1),
        channel,
        reason: 'Send price',
        include: true,
      };
    case 'interested':
      return {
        dueDate: addDaysLocal(1),
        channel,
        reason: 'Start prototype',
        include: true,
      };
    case 'not_interested':
      return null;
  }
}
