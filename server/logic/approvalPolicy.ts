import crypto from 'node:crypto';

export type MessageChannel = 'whatsapp' | 'email';
export type MessageApprovalStatus = 'pending' | 'approved' | 'rejected';
export type MessageDeliveryStatus = 'draft' | 'queued' | 'sent' | 'failed' | 'received';

export interface OutboundMessageSnapshot {
  channel: MessageChannel;
  recipient: string;
  subject: string | null;
  body: string;
}

export interface ApprovableOutboundMessage extends OutboundMessageSnapshot {
  direction: 'outbound' | 'inbound';
  approvalStatus: MessageApprovalStatus;
  approvedAt: string | null;
  approvedBodySha256: string | null;
}

// Computes the canonical SHA-256 hash binding owner approval to one exact message payload.
export function computeMessageDigest(message: OutboundMessageSnapshot): string {
  const payload = JSON.stringify({
    channel: message.channel,
    recipient: message.recipient.trim(),
    subject: message.subject ?? '',
    body: message.body,
  });
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

// Guards every future send pathway: nothing leaves Groot without exact owner approval.
export function assertCanSendOutboundMessage(message: ApprovableOutboundMessage): void {
  if (message.direction !== 'outbound') {
    throw new Error('Only outbound messages can be sent.');
  }
  if (message.approvalStatus !== 'approved' || !message.approvedAt) {
    throw new Error('Blocked send: owner approval is required before sending this message.');
  }
  const currentDigest = computeMessageDigest(message);
  if (message.approvedBodySha256 !== currentDigest) {
    throw new Error(
      'Blocked send: message content changed after approval. Owner must approve the updated text.',
    );
  }
}
