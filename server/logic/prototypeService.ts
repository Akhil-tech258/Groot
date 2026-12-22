import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { HostingProvider } from '../data/hosting/types.ts';
import type { LeadRepository } from '../data/leadRepository.ts';
import {
  PreviewLinkNotFoundError,
  PrototypeNotFoundError,
  type PreviewLinkRecord,
  type PrototypeRecord,
  type PrototypeRepository,
} from '../data/prototypeRepository.ts';
import { renderInlinePreviewHtml, renderPrototypeBundle, type PrototypeBuildSpec } from './prototypeRenderer.ts';
import {
  getTemplateMeta,
  suggestTemplateForCategory,
  type ColorPresetId,
  type PrototypeMenuItem,
  type PrototypeTemplateId,
} from './prototypeTemplates.ts';
import { buildZipBuffer } from './zipBuilder.ts';

export class PrototypeService {
  private readonly prototypesRoot: string;
  private readonly leads: LeadRepository;
  private readonly prototypes: PrototypeRepository;
  private readonly hosting: HostingProvider;

  constructor(deps: {
    prototypesRoot: string;
    leads: LeadRepository;
    prototypes: PrototypeRepository;
    hosting: HostingProvider;
  }) {
    this.prototypesRoot = deps.prototypesRoot;
    this.leads = deps.leads;
    this.prototypes = deps.prototypes;
    this.hosting = deps.hosting;
  }

  getDefaultSpecForLead(leadId: string, requestedTemplateId?: PrototypeTemplateId): PrototypeBuildSpec {
    const lead = this.leads.getById(leadId);
    if (!lead) {
      throw new Error('Lead not found.');
    }
    const templateId = requestedTemplateId ?? suggestTemplateForCategory(lead.category);
    const tpl = getTemplateMeta(templateId);
    const area = lead.area?.trim() ?? '';
    return {
      templateId,
      colorPreset: 'forest',
      tagline: tpl.defaultTagline(lead.name, area),
      aboutText: tpl.defaultAbout(lead.name, area),
      items: tpl.defaultItems.map((item) => ({ ...item })),
      openingHours: tpl.defaultHours,
    };
  }

  buildLivePreviewHtml(leadId: string, spec: PrototypeBuildSpec): string {
    const lead = this.leads.getById(leadId);
    if (!lead) {
      throw new Error('Lead not found.');
    }
    // Strictly pass only public business fields; never include notes, stage, messages, or owner data.
    return renderInlinePreviewHtml(
      {
        name: lead.name,
        category: lead.category,
        area: lead.area,
        address: lead.address,
        phone: lead.phone,
        email: lead.email,
      },
      spec,
    );
  }

  buildAndSaveVersion(input: {
    leadId: string;
    templateId: PrototypeTemplateId;
    colorPreset: ColorPresetId;
    tagline: string;
    aboutText: string;
    items: PrototypeMenuItem[];
    openingHours: string;
  }): PrototypeRecord {
    const lead = this.leads.getById(input.leadId);
    if (!lead) {
      throw new Error('Lead not found.');
    }

    const version = this.prototypes.getNextVersion(lead.id);
    const relFolder = path.posix.join('prototypes', lead.id, `v${version}`);
    const absFolder = path.join(this.prototypesRoot, lead.id, `v${version}`);

    const bundle = renderPrototypeBundle(
      {
        name: lead.name,
        category: lead.category,
        area: lead.area,
        address: lead.address,
        phone: lead.phone,
        email: lead.email,
      },
      {
        templateId: input.templateId,
        colorPreset: input.colorPreset,
        tagline: input.tagline,
        aboutText: input.aboutText,
        items: input.items,
        openingHours: input.openingHours,
      },
    );

    fs.mkdirSync(absFolder, { recursive: true });
    fs.writeFileSync(path.join(absFolder, 'index.html'), bundle.indexHtml, 'utf8');
    fs.writeFileSync(path.join(absFolder, 'styles.css'), bundle.stylesCss, 'utf8');
    fs.writeFileSync(path.join(absFolder, 'script.js'), bundle.scriptJs, 'utf8');
    fs.writeFileSync(path.join(absFolder, 'robots.txt'), bundle.robotsTxt, 'utf8');

    return this.prototypes.create({
      leadId: lead.id,
      version,
      templateId: input.templateId,
      colorPreset: input.colorPreset,
      tagline: input.tagline.trim(),
      aboutText: input.aboutText.trim(),
      items: input.items.map((item) => ({
        title: item.title.trim(),
        detail: item.detail.trim(),
        note: item.note.trim(),
      })),
      openingHours: input.openingHours.trim(),
      folderPath: relFolder,
    });
  }

  getPrototypeFolderAbs(prototypeId: string): { record: PrototypeRecord; absFolder: string } {
    const record = this.prototypes.getById(prototypeId);
    if (!record) {
      throw new PrototypeNotFoundError(prototypeId);
    }
    const absFolder = path.join(this.prototypesRoot, record.leadId, `v${record.version}`);
    if (!absFolder.startsWith(path.resolve(this.prototypesRoot))) {
      throw new Error('Invalid prototype path.');
    }
    return { record, absFolder };
  }

  exportZip(prototypeId: string): { filename: string; buffer: Buffer } {
    const { record, absFolder } = this.getPrototypeFolderAbs(prototypeId);
    const lead = this.leads.getById(record.leadId);
    const slug = (lead?.name ?? 'prototype')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'prototype';

    const fileNames = ['index.html', 'styles.css', 'script.js', 'robots.txt'];
    const entries = fileNames.map((name) => {
      const fullPath = path.join(absFolder, name);
      if (!fs.existsSync(fullPath)) {
        throw new Error(`Prototype file missing on disk: ${name}`);
      }
      return { name, content: fs.readFileSync(fullPath) };
    });

    return {
      filename: `${slug}-v${record.version}.zip`,
      buffer: buildZipBuffer(entries),
    };
  }

  async publishPreview(input: {
    prototypeId: string;
    expiryDays?: number;
    now?: Date;
  }): Promise<PreviewLinkRecord> {
    const record = this.prototypes.getById(input.prototypeId);
    if (!record) {
      throw new PrototypeNotFoundError(input.prototypeId);
    }

    const expiryDays = input.expiryDays ?? 7;
    if (!Number.isInteger(expiryDays) || expiryDays < 1 || expiryDays > 90) {
      throw new Error('Expiry must be a whole number of days between 1 and 90.');
    }

    const { buffer } = this.exportZip(input.prototypeId);
    const siteName = `groot-${crypto.randomBytes(10).toString('hex')}`;
    const published = await this.hosting.publishStaticSite({
      siteName,
      zipBuffer: buffer,
    });

    const now = input.now ?? new Date();
    const expiresAt = new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000).toISOString();

    return this.prototypes.createPreviewLink({
      prototypeId: record.id,
      leadId: record.leadId,
      provider: this.hosting.id,
      siteId: published.siteId,
      siteName,
      url: published.url,
      expiresAt,
    });
  }

  async revokePreviewLink(linkId: string): Promise<PreviewLinkRecord> {
    const link = this.prototypes.getPreviewLinkById(linkId);
    if (!link) {
      throw new PreviewLinkNotFoundError(linkId);
    }
    if (link.status === 'revoked' && link.deletedRemoteAt) {
      return link;
    }

    try {
      await this.hosting.deleteSite(link.siteId);
      return this.prototypes.markRevoked(link.id, new Date().toISOString(), null);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to delete remote site.';
      return this.prototypes.markRevoked(link.id, null, msg);
    }
  }

  async checkExpiredLinks(now = new Date()): Promise<{
    checked: number;
    expiredCount: number;
    deletedRemoteCount: number;
  }> {
    const due = this.prototypes.listDueForExpiry(now.toISOString());
    let deletedRemoteCount = 0;

    for (const link of due) {
      try {
        await this.hosting.deleteSite(link.siteId);
        this.prototypes.markExpired(link.id, now.toISOString(), null);
        deletedRemoteCount += 1;
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Could not delete expired remote site.';
        this.prototypes.markExpired(link.id, null, msg);
      }
    }

    return {
      checked: due.length,
      expiredCount: due.length,
      deletedRemoteCount,
    };
  }
}
