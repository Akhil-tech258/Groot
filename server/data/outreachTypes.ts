import type {
  MessageApprovalStatus,
  MessageChannel,
  MessageDeliveryStatus,
} from '../logic/approvalPolicy.ts';

export interface TemplateRecord {
  id: string;
  name: string;
  channel: MessageChannel;
  category: string | null;
  subject: string | null;
  body: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateWriteInput {
  name: string;
  channel: MessageChannel;
  category?: string | null;
  subject?: string | null;
  body: string;
}

export interface TemplatePatchInput {
  name?: string;
  channel?: MessageChannel;
  category?: string | null;
  subject?: string | null;
  body?: string;
}

export interface MessageRecord {
  id: string;
  leadId: string;
  leadName: string;
  leadCategory: string;
  leadArea: string | null;
  templateId: string | null;
  channel: MessageChannel;
  direction: 'outbound' | 'inbound';
  recipient: string;
  subject: string | null;
  body: string;
  bodySha256: string;
  approvalStatus: MessageApprovalStatus;
  approvedAt: string | null;
  approvedBodySha256: string | null;
  deliveryStatus: MessageDeliveryStatus;
  sentAt: string | null;
  receivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  leadPreviouslySentAt: string | null;
  latestReply: 'interested' | 'not_interested' | 'call_me_later' | 'asking_for_price' | null;
  latestReplyAt: string | null;
  previewLinkId: string | null;
  proposalId: string | null;
  proposalVersion: number | null;
  missingPlaceholders: string[];
}

export interface OutreachSettings {
  dailySendLimit: number;
  updatedAt: string;
}

export interface DailySendStatus {
  sentToday: number;
  dailySendLimit: number;
  remainingToday: number;
  limitReached: boolean;
  lastSentAt: string | null;
  recommendedDelaySeconds: number;
}

export interface ComposeSkipEntry {
  leadId: string;
  leadName: string;
  reason: string;
}

export interface ComposeDraftsResult {
  created: MessageRecord[];
  skipped: ComposeSkipEntry[];
  alreadyContactedWarnings: Array<{
    leadId: string;
    leadName: string;
    lastSentAt: string;
  }>;
}
