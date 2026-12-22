import fs from 'node:fs';
import path from 'node:path';
import type { FollowUpRepository } from '../data/followUpRepository.ts';
import type { OwnerProfileRepository } from '../data/ownerProfileRepository.ts';
import type { PipelineRepository } from '../data/pipelineRepository.ts';
import {
  ProposalNotFoundError,
  type ProposalRecord,
  type ProposalRepository,
  type ProposalVersionRecord,
} from '../data/proposalRepository.ts';
import { addDaysToDateKey, getLocalDateKey } from './followUpRules.ts';
import { buildProposalPdf } from './pdfBuilder.ts';
import {
  renderProposalDocumentHtml,
  type ProposalDocumentInput,
} from './proposalDocument.ts';
import {
  resolveLeadStageForProposalStatus,
  type ProposalStatus,
} from './proposalRules.ts';

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 42) || 'proposal'
  );
}

export class ProposalService {
  private readonly proposalsRoot: string;
  private readonly proposals: ProposalRepository;
  private readonly pipeline: PipelineRepository;
  private readonly ownerProfile: OwnerProfileRepository;
  private readonly followUps?: FollowUpRepository;

  constructor(deps: {
    proposalsRoot: string;
    proposals: ProposalRepository;
    pipeline: PipelineRepository;
    ownerProfile: OwnerProfileRepository;
    followUps?: FollowUpRepository;
  }) {
    this.proposalsRoot = deps.proposalsRoot;
    this.proposals = deps.proposals;
    this.pipeline = deps.pipeline;
    this.ownerProfile = deps.ownerProfile;
    this.followUps = deps.followUps;
  }

  private buildDocumentInput(
    proposal: ProposalRecord,
    versionRecord?: ProposalVersionRecord,
  ): ProposalDocumentInput {
    const owner = this.ownerProfile.get();
    if (versionRecord) {
      return {
        title: versionRecord.title,
        version: versionRecord.version,
        summary: versionRecord.summary,
        currency: versionRecord.currency,
        deliverables: versionRecord.deliverables.map((d) => ({
          name: d.name,
          description: d.description,
          unitPriceMinor: d.unitPriceMinor,
        })),
        totalMinor: versionRecord.totalMinor,
        advancePercent: versionRecord.advancePercent,
        advanceMinor: versionRecord.advanceMinor,
        balanceMinor: versionRecord.balanceMinor,
        timelineDays: versionRecord.timelineDays,
        milestones: versionRecord.milestones,
        paymentTermsNote: versionRecord.paymentTermsNote,
        validUntil: versionRecord.validUntil,
        clientNotes: versionRecord.clientNotes,
        createdAt: versionRecord.createdAt,
        client: {
          name: proposal.leadName,
          category: proposal.leadCategory,
          area: proposal.leadArea,
          address: proposal.leadAddress,
          phone: proposal.leadPhone,
          email: proposal.leadEmail,
        },
        owner: {
          ownerName: owner.ownerName,
          businessName: owner.businessName,
          phone: owner.phone,
          email: owner.email,
        },
      };
    }

    // Explicitly omit privateNotes so it can never enter HTML or PDF output.
    return {
      title: proposal.title,
      version: proposal.currentVersion,
      summary: proposal.summary,
      currency: proposal.currency,
      deliverables: proposal.deliverables.map((d) => ({
        name: d.name,
        description: d.description,
        unitPriceMinor: d.unitPriceMinor,
      })),
      totalMinor: proposal.totalMinor,
      advancePercent: proposal.advancePercent,
      advanceMinor: proposal.advanceMinor,
      balanceMinor: proposal.balanceMinor,
      timelineDays: proposal.timelineDays,
      milestones: proposal.milestones,
      paymentTermsNote: proposal.paymentTermsNote,
      validUntil: proposal.validUntil,
      clientNotes: proposal.clientNotes,
      createdAt: proposal.createdAt,
      client: {
        name: proposal.leadName,
        category: proposal.leadCategory,
        area: proposal.leadArea,
        address: proposal.leadAddress,
        phone: proposal.leadPhone,
        email: proposal.leadEmail,
      },
      owner: {
        ownerName: owner.ownerName,
        businessName: owner.businessName,
        phone: owner.phone,
        email: owner.email,
      },
    };
  }

  renderDocumentHtml(
    proposalId: string,
    opts: { version?: number; includeToolbar?: boolean } = {},
  ): string {
    const proposal = this.proposals.getById(proposalId);
    if (!proposal) throw new ProposalNotFoundError(proposalId);
    const versionRecord = opts.version
      ? this.proposals.listVersions(proposalId).find((v) => v.version === opts.version)
      : undefined;
    return renderProposalDocumentHtml(this.buildDocumentInput(proposal, versionRecord), {
      includeToolbar: opts.includeToolbar,
    });
  }

  exportPdfToDisk(
    proposalId: string,
    version?: number,
  ): { filename: string; absPath: string; relPath: string; buffer: Buffer } {
    const proposal = this.proposals.getById(proposalId);
    if (!proposal) throw new ProposalNotFoundError(proposalId);
    const versionRecord = version
      ? this.proposals.listVersions(proposalId).find((v) => v.version === version)
      : undefined;
    const docInput = this.buildDocumentInput(proposal, versionRecord);
    const buffer = buildProposalPdf(docInput);

    const filename = `${slugify(proposal.leadName)}-proposal-v${docInput.version}.pdf`;
    const folderAbs = path.resolve(this.proposalsRoot, proposal.id);
    if (!folderAbs.startsWith(path.resolve(this.proposalsRoot))) {
      throw new Error('Invalid proposal folder path.');
    }
    fs.mkdirSync(folderAbs, { recursive: true });
    const absPath = path.join(folderAbs, filename);
    fs.writeFileSync(absPath, buffer);
    const relPath = path.posix.join('proposals', proposal.id, filename);
    this.proposals.setPdfPath(proposal.id, relPath);

    return { filename, absPath, relPath, buffer };
  }

  changeStatus(
    proposalId: string,
    targetStatus: ProposalStatus,
    reason = 'Updated manually',
    now = new Date(),
  ): { proposal: ProposalRecord; leadStageChangedTo: string | null } {
    const updated = this.proposals.transitionStatus(proposalId, targetStatus, reason, now);
    const hasOtherOpen = this.proposals.hasOtherOpenProposal(updated.leadId, updated.id);
    const targetLeadStage = resolveLeadStageForProposalStatus({
      newStatus: targetStatus,
      hasOtherOpenProposal: hasOtherOpen,
    });

    let leadStageChangedTo: string | null = null;
    if (targetLeadStage) {
      const log = this.pipeline.onProposalStatusChanged({
        leadId: updated.leadId,
        toStage: targetLeadStage,
        detail: `Proposal ${targetStatus.replace(/_/g, ' ')}: ${updated.title}`,
        changedAt: now.toISOString(),
      });
      if (log) leadStageChangedTo = log.toStage;
    }

    return { proposal: updated, leadStageChangedTo };
  }

  onProposalMessageSent(
    proposalId: string,
    proposalVersion: number | null,
    sentAt: string,
    meta?: { channel?: 'whatsapp' | 'email'; messageId?: string | null },
  ): void {
    const updated = this.proposals.markVersionSent(proposalId, proposalVersion, sentAt);
    this.pipeline.onProposalStatusChanged({
      leadId: updated.leadId,
      toStage: 'proposal_sent',
      detail: `Proposal sent: ${updated.title}`,
      changedAt: sentAt,
    });
    if (this.followUps) {
      const dueDate = addDaysToDateKey(getLocalDateKey(new Date(sentAt)), 3);
      this.followUps.create({
        leadId: updated.leadId,
        messageId: meta?.messageId ?? null,
        dueDate,
        channel: meta?.channel ?? (updated.leadWhatsapp ? 'whatsapp' : updated.leadEmail ? 'email' : 'call'),
        reason: 'Check the proposal reply',
      });
    }
  }

  checkNoResponseAndAutoArchive(now = new Date()): {
    archivedCount: number;
    archivedIds: string[];
    reminderCount: number;
  } {
    const due = this.proposals.listDueForAutoArchive(now);
    const archivedIds: string[] = [];
    for (const proposal of due) {
      this.proposals.transitionStatus(
        proposal.id,
        'archived',
        'Auto-archived after 14 days with no response',
        now,
      );
      archivedIds.push(proposal.id);
    }
    const reminders = this.proposals.listNoResponseReminders(now);
    return {
      archivedCount: archivedIds.length,
      archivedIds,
      reminderCount: reminders.length,
    };
  }
}
