import type { FollowUpRepository } from '../data/followUpRepository.ts';
import type { LeadRepository } from '../data/leadRepository.ts';
import { addDaysToDateKey, getLocalDateKey } from './followUpRules.ts';
import type { PipelineRepository } from '../data/pipelineRepository.ts';
import {
  MessageNotFoundError,
  MessageStateError,
  type MessageRepository,
} from '../data/messageRepository.ts';
import type {
  ComposeDraftsResult,
  ComposeSkipEntry,
  DailySendStatus,
  MessageRecord,
} from '../data/outreachTypes.ts';
import {
  TemplateNotFoundError,
  type TemplateRepository,
} from '../data/templateRepository.ts';
import type { MessageChannel } from './approvalPolicy.ts';
import { buildSendUrl, resolveLeadContactForChannel } from './outreachLinks.ts';
import { fillTemplatePlaceholders } from './outreachTemplates.ts';
import { normalizePhoneNumber } from './phoneNormalizer.ts';

const MIN_RECOMMENDED_DELAY_MS = 60_000;

export function getUtcDayBounds(now = new Date()): { startIso: string; endIso: string } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}

export class DailyLimitReachedError extends Error {
  readonly status: DailySendStatus;

  constructor(status: DailySendStatus) {
    super(
      `Daily limit reached (${status.sentToday} of ${status.dailySendLimit} sent today). Confirm explicitly to send past your limit.`,
    );
    this.name = 'DailyLimitReachedError';
    this.status = status;
  }
}

export interface ProposalMessageContext {
  title: string;
  summary: string | null;
  totalText: string;
  advanceText: string;
  validUntilText: string;
}

export class OutreachService {
  private readonly leads: LeadRepository;
  private readonly templates: TemplateRepository;
  private readonly messages: MessageRepository;
  private readonly pipeline: PipelineRepository;
  private readonly followUps?: FollowUpRepository;
  private readonly getDefaultCountryCode: () => string;
  private readonly onProposalMessageSent?: (
    proposalId: string,
    proposalVersion: number | null,
    sentAt: string,
    meta: { channel: MessageChannel; messageId: string },
  ) => void;

  constructor(deps: {
    leads: LeadRepository;
    templates: TemplateRepository;
    messages: MessageRepository;
    pipeline: PipelineRepository;
    followUps?: FollowUpRepository;
    getDefaultCountryCode?: () => string;
    onProposalMessageSent?: (
      proposalId: string,
      proposalVersion: number | null,
      sentAt: string,
      meta: { channel: MessageChannel; messageId: string },
    ) => void;
  }) {
    this.leads = deps.leads;
    this.templates = deps.templates;
    this.messages = deps.messages;
    this.pipeline = deps.pipeline;
    this.followUps = deps.followUps;
    this.getDefaultCountryCode = deps.getDefaultCountryCode ?? (() => '91');
    this.onProposalMessageSent = deps.onProposalMessageSent;
  }

  getDailySendStatus(bounds?: { startIso: string; endIso: string }, now = new Date()): DailySendStatus {
    const window = bounds ?? getUtcDayBounds(now);
    const settings = this.messages.getSettings();
    const sentToday = this.messages.countSentBetween(window.startIso, window.endIso);
    const lastSentAt = this.messages.getLastSentAt();
    let recommendedDelaySeconds = 0;
    if (lastSentAt) {
      const elapsedMs = now.getTime() - Date.parse(lastSentAt);
      if (elapsedMs >= 0 && elapsedMs < MIN_RECOMMENDED_DELAY_MS) {
        recommendedDelaySeconds = Math.ceil((MIN_RECOMMENDED_DELAY_MS - elapsedMs) / 1000);
      }
    }

    return {
      sentToday,
      dailySendLimit: settings.dailySendLimit,
      remainingToday: Math.max(0, settings.dailySendLimit - sentToday),
      limitReached: sentToday >= settings.dailySendLimit,
      lastSentAt,
      recommendedDelaySeconds,
    };
  }

  composeDrafts(input: {
    leadIds: string[];
    templateId: string;
    channel: MessageChannel;
    previewLinkId?: string | null;
    previewUrl?: string | null;
    proposalId?: string | null;
    proposalVersion?: number | null;
    proposalContext?: ProposalMessageContext | null;
  }): ComposeDraftsResult {
    const uniqueLeadIds = Array.from(new Set(input.leadIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueLeadIds.length === 0) {
      throw new Error('Select at least one lead.');
    }

    const template = this.templates.getById(input.templateId);
    if (!template) {
      throw new TemplateNotFoundError(input.templateId);
    }

    const created: MessageRecord[] = [];
    const skipped: ComposeSkipEntry[] = [];
    const alreadyContactedWarnings: Array<{
      leadId: string;
      leadName: string;
      lastSentAt: string;
    }> = [];

    const previousContacts = this.messages.getLastSentByLeadIds(uniqueLeadIds);

    for (const leadId of uniqueLeadIds) {
      const lead = this.leads.getById(leadId);
      if (!lead) {
        skipped.push({
          leadId,
          leadName: 'Unknown lead',
          reason: 'Lead record no longer exists.',
        });
        continue;
      }

      const contact = resolveLeadContactForChannel(
        lead,
        input.channel,
        this.getDefaultCountryCode(),
      );
      if (!contact.ok) {
        skipped.push({
          leadId: lead.id,
          leadName: lead.name,
          reason: contact.reason,
        });
        continue;
      }

      const proposalCtx = input.proposalContext ?? null;
      const bodyWithPlaceholder = fillTemplatePlaceholders(template.body, {
        name: lead.name,
        category: lead.category,
        area: lead.area,
        ownerName: lead.ownerName,
        websiteStatus: lead.websiteStatus,
        rating: lead.rating,
        reviewCount: lead.reviewCount,
        previewLink: input.previewUrl,
        proposalTitle: proposalCtx?.title,
        proposalSummary: proposalCtx?.summary ?? 'Website build as discussed.',
        proposalTotal: proposalCtx?.totalText,
        proposalAdvance: proposalCtx?.advanceText,
        proposalValidUntil: proposalCtx?.validUntilText,
      }).text;

      // Ensure preview link or proposal summary/total are included even if the chosen template omits placeholders.
      let renderedBody =
        input.previewUrl && !bodyWithPlaceholder.includes(input.previewUrl)
          ? `${bodyWithPlaceholder}\n\nPreview link: ${input.previewUrl}`
          : bodyWithPlaceholder;
      if (proposalCtx && !renderedBody.includes(proposalCtx.totalText)) {
        renderedBody = `${renderedBody}\n\nProposal: ${proposalCtx.title}\nTotal: ${proposalCtx.totalText} (${proposalCtx.advanceText} advance)\nValid until: ${proposalCtx.validUntilText}`;
      }

      const renderedSubject =
        input.channel === 'email' && template.subject
          ? fillTemplatePlaceholders(template.subject, {
              name: lead.name,
              category: lead.category,
              area: lead.area,
              ownerName: lead.ownerName,
              websiteStatus: lead.websiteStatus,
              rating: lead.rating,
              reviewCount: lead.reviewCount,
              previewLink: input.previewUrl,
              proposalTitle: proposalCtx?.title,
              proposalSummary: proposalCtx?.summary ?? 'Website build as discussed.',
              proposalTotal: proposalCtx?.totalText,
              proposalAdvance: proposalCtx?.advanceText,
              proposalValidUntil: proposalCtx?.validUntilText,
            }).text
          : null;

      const draft = this.messages.createDraft({
        leadId: lead.id,
        templateId: template.id,
        channel: input.channel,
        recipient: contact.recipient,
        subject: renderedSubject,
        body: renderedBody,
        previewLinkId: input.previewLinkId ?? null,
        proposalId: input.proposalId ?? null,
        proposalVersion: input.proposalVersion ?? null,
      });
      created.push(draft);

      const previousSentAt = previousContacts.get(lead.id);
      if (previousSentAt) {
        alreadyContactedWarnings.push({
          leadId: lead.id,
          leadName: lead.name,
          lastSentAt: previousSentAt,
        });
      }
    }

    return {
      created,
      skipped,
      alreadyContactedWarnings,
    };
  }

  prepareSend(input: {
    messageId: string;
    overrideDailyLimit?: boolean;
    dayBounds?: { startIso: string; endIso: string };
  }): {
    message: MessageRecord;
    url: string;
    dailyStatus: DailySendStatus;
    alreadyContactedAt: string | null;
  } {
    const message = this.messages.assertApprovedForSend(input.messageId);
    if (message.deliveryStatus === 'sent') {
      throw new MessageStateError('This message is already marked as sent.');
    }
    if (message.missingPlaceholders.length > 0) {
      throw new MessageStateError(
        `Missing real value for ${message.missingPlaceholders.join(', ')}. Edit the draft before sending.`,
        409,
      );
    }
    const cc = this.getDefaultCountryCode();
    if (message.channel === 'whatsapp' && cc === '91') {
      const parsed = normalizePhoneNumber(message.recipient, cc);
      if (!parsed.valid || parsed.phoneType !== 'mobile') {
        throw new MessageStateError(
          `"${message.recipient}" is not confirmed as a mobile number. Only mobile numbers can use WhatsApp Send; call or email this lead instead.`,
          409,
        );
      }
    }

    const dailyStatus = this.getDailySendStatus(input.dayBounds);
    if (dailyStatus.limitReached && !input.overrideDailyLimit) {
      throw new DailyLimitReachedError(dailyStatus);
    }

    const url = buildSendUrl({
      channel: message.channel,
      recipient: message.recipient,
      subject: message.subject,
      body: message.body,
      defaultCountryCode: cc,
    });

    return {
      message,
      url,
      dailyStatus,
      alreadyContactedAt: message.leadPreviouslySentAt,
    };
  }

  confirmSent(input: {
    messageId: string;
    overrideDailyLimit?: boolean;
    dayBounds?: { startIso: string; endIso: string };
  }): {
    message: MessageRecord;
    dailyStatus: DailySendStatus;
  } {
    const current = this.messages.getById(input.messageId);
    if (!current) {
      throw new MessageNotFoundError(input.messageId);
    }

    if (current.deliveryStatus === 'sent') {
      return {
        message: current,
        dailyStatus: this.getDailySendStatus(input.dayBounds),
      };
    }

    // Re-check approval gate before checking daily limit so unapproved sends always fail cleanly.
    this.messages.assertApprovedForSend(input.messageId);

    const beforeStatus = this.getDailySendStatus(input.dayBounds);
    if (beforeStatus.limitReached && !input.overrideDailyLimit) {
      throw new DailyLimitReachedError(beforeStatus);
    }

    const updated = this.messages.markSent(input.messageId);
    const sentAt = updated.sentAt ?? new Date().toISOString();

    if (updated.proposalId) {
      // Sending a proposal message transitions Draft -> Sent, moves lead to Proposal sent, and creates a 3-day follow-up.
      if (this.onProposalMessageSent) {
        this.onProposalMessageSent(updated.proposalId, updated.proposalVersion, sentAt, {
          channel: updated.channel,
          messageId: updated.id,
        });
      }
    } else if (updated.previewLinkId) {
      // Sending a preview link moves the lead to Prototype sent and creates a 2-day feedback follow-up.
      this.pipeline.onPreviewSent(updated.leadId, sentAt);
      if (this.followUps) {
        const dueDate = addDaysToDateKey(getLocalDateKey(new Date(sentAt)), 2);
        this.followUps.create({
          leadId: updated.leadId,
          messageId: updated.id,
          dueDate,
          channel: updated.channel,
          reason: 'Check the preview feedback',
        });
      }
    } else {
      // Apply stage rule: marking a regular message sent moves a New lead to Contacted.
      this.pipeline.onMessageSent(updated.leadId, sentAt);
    }
    return {
      message: updated,
      dailyStatus: this.getDailySendStatus(input.dayBounds),
    };
  }
}
