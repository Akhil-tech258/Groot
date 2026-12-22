import { useCallback, useEffect, useState } from 'react';
import {
  buildPrototypeVersion,
  downloadPrototypeZip,
  fetchDefaultPrototypeSpec,
  fetchHostingStatus,
  fetchLeadWorkspace,
  fetchPrototypeCatalog,
  fetchSavedPrototypeHtml,
  publishPrototypePreview,
  renderPrototypePreviewHtml,
  revokePreviewLink,
} from '../../data/apiClient';
import type {
  ColorPresetId,
  HostingStatus,
  LeadWorkspace,
  PreviewLinkRecord,
  PrototypeBuildSpec,
  PrototypeColorPreset,
  PrototypeMenuItem,
  PrototypeRecord,
  PrototypeTemplateId,
  PrototypeTemplateMeta,
} from '../../data/types';
import {
  formatChannelLabel,
  formatDateTime,
  formatMessageStateLabel,
  getMessageStateKey,
} from '../../logic/outreachFormatters';
import { formatStageLabel } from '../../logic/pipelineFormatters';
import { ActionButton } from '../components/ActionButton';
import { PrototypePreviewModal } from '../components/PrototypePreviewModal';
import { SendPreviewModal } from '../components/SendPreviewModal';
import { SurfaceCard } from '../components/SurfaceCard';

export interface PrototypeBuilderPageProps {
  leadId: string;
  isPhoneMode: boolean;
  onBackToLead: (leadId: string) => void;
  onOpenOutreachReview: () => void;
}

function formatLinkStatusLabel(status: PreviewLinkRecord['status']): string {
  if (status === 'active') return 'Active';
  if (status === 'expired') return 'Expired';
  return 'Revoked';
}

export function PrototypeBuilderPage({
  leadId,
  isPhoneMode,
  onBackToLead,
  onOpenOutreachReview,
}: PrototypeBuilderPageProps) {
  const [workspace, setWorkspace] = useState<LeadWorkspace | null>(null);
  const [templates, setTemplates] = useState<PrototypeTemplateMeta[]>([]);
  const [presets, setPresets] = useState<PrototypeColorPreset[]>([]);
  const [hostingStatus, setHostingStatus] = useState<HostingStatus | null>(null);
  const [spec, setSpec] = useState<PrototypeBuildSpec | null>(null);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewWidth, setPreviewWidth] = useState<'desktop' | 'phone'>('desktop');

  const [loading, setLoading] = useState(true);
  const [building, setBuilding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [publishOpenId, setPublishOpenId] = useState<string | null>(null);
  const [expiryDays, setExpiryDays] = useState('7');
  const [modalPreview, setModalPreview] = useState<{ title: string; html: string } | null>(null);
  const [sendTarget, setSendTarget] = useState<PreviewLinkRecord | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const reloadWorkspace = useCallback(
    async (signal?: AbortSignal) => {
      const ws = await fetchLeadWorkspace(leadId, signal);
      setWorkspace(ws);
      return ws;
    },
    [leadId],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    Promise.all([
      fetchLeadWorkspace(leadId, controller.signal),
      fetchPrototypeCatalog(controller.signal),
      fetchDefaultPrototypeSpec(leadId, undefined, controller.signal),
      isPhoneMode ? Promise.resolve(null) : fetchHostingStatus(controller.signal).catch(() => null),
    ])
      .then(([ws, catalog, defaultSpec, host]) => {
        setWorkspace(ws);
        setTemplates(catalog.templates);
        setPresets(catalog.colorPresets);
        setHostingStatus(host);
        const latest = ws.prototypes[0];
        if (latest) {
          setSpec({
            templateId: latest.templateId,
            colorPreset: latest.colorPreset,
            tagline: latest.tagline,
            aboutText: latest.aboutText,
            items: latest.items.map((item) => ({ ...item })),
            openingHours: latest.openingHours,
          });
        } else {
          setSpec(defaultSpec);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Could not load prototype builder.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [leadId, isPhoneMode]);

  useEffect(() => {
    if (!spec) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      renderPrototypePreviewHtml(leadId, spec, controller.signal)
        .then((html) => {
          setPreviewHtml(html);
        })
        .catch(() => {});
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [leadId, spec]);

  const handleTemplateChange = async (nextId: PrototypeTemplateId) => {
    setError(null);
    try {
      const defaults = await fetchDefaultPrototypeSpec(leadId, nextId);
      setSpec((prev) => ({
        ...defaults,
        colorPreset: prev?.colorPreset ?? defaults.colorPreset,
      }));
      const meta = templates.find((tpl) => tpl.id === nextId);
      setNotice(`Loaded default layout and copy for ${meta?.label ?? nextId}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load template defaults.');
    }
  };

  const handleBuildVersion = async () => {
    if (!spec) return;
    setBuilding(true);
    setError(null);
    setNotice(null);
    try {
      const created = await buildPrototypeVersion(leadId, spec);
      await reloadWorkspace();
      setNotice(`Saved prototype version v${created.version}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not build prototype version.');
    } finally {
      setBuilding(false);
    }
  };

  const handleOpenSaved = async (record: PrototypeRecord) => {
    if (!isPhoneMode) {
      window.open(`/prototype-preview/${encodeURIComponent(record.id)}/index.html`, '_blank', 'noopener,noreferrer');
      return;
    }
    setBusyId(record.id);
    setError(null);
    try {
      const html = await fetchSavedPrototypeHtml(record.id);
      setModalPreview({ title: `Prototype v${record.version}`, html });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not open saved version.');
    } finally {
      setBusyId(null);
    }
  };

  const handleInlinePreview = async (record: PrototypeRecord) => {
    setBusyId(record.id);
    setError(null);
    try {
      const html = await fetchSavedPrototypeHtml(record.id);
      setModalPreview({ title: `Prototype v${record.version}`, html });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load preview snapshot.');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportZip = async (record: PrototypeRecord) => {
    setBusyId(record.id);
    setError(null);
    setNotice(null);
    try {
      const filename = await downloadPrototypeZip(record.id);
      setNotice(`Downloaded ${filename}. You can deploy this zip file anywhere by hand.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not export zip file.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePublish = async (record: PrototypeRecord) => {
    const days = Number(expiryDays);
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      setError('Expiry must be a whole number of days between 1 and 90.');
      return;
    }
    setBusyId(record.id);
    setError(null);
    setNotice(null);
    try {
      const link = await publishPrototypePreview(record.id, days);
      setPublishOpenId(null);
      await reloadWorkspace();
      setNotice(
        `Published v${record.version}. Link expires ${formatDateTime(link.expiresAt)}. Anyone with the address can open it.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not publish preview link.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (link: PreviewLinkRecord) => {
    setBusyId(link.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await revokePreviewLink(link.id);
      await reloadWorkspace();
      if (updated.lastError) {
        setError(`Marked revoked locally, but remote cleanup failed: ${updated.lastError}`);
      } else {
        setNotice('Preview link revoked and remote site deleted.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not revoke preview link.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyLink = async (link: PreviewLinkRecord) => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopiedId(link.id);
      setTimeout(() => setCopiedId((curr) => (curr === link.id ? null : curr)), 1800);
    } catch {
      setError('Could not copy preview link.');
    }
  };

  const updateItem = (index: number, patch: Partial<PrototypeMenuItem>) => {
    setSpec((prev) => {
      if (!prev) return prev;
      const next = prev.items.map((item, i) => (i === index ? { ...item, ...patch } : item));
      return { ...prev, items: next };
    });
  };

  if (loading && !workspace) {
    return (
      <SurfaceCard>
        <p className="leads-state-heading" role="status">Loading prototype builder...</p>
      </SurfaceCard>
    );
  }

  if (!workspace || !spec) {
    return (
      <SurfaceCard>
        <div className="leads-state-box">
          <h2 className="leads-state-heading">Prototype builder unavailable</h2>
          <p className="leads-state-copy">{error ?? 'This lead could not be loaded.'}</p>
          <button
            type="button"
            className="secondary-button tactile-press"
            onClick={() => onBackToLead(leadId)}
          >
            Back to lead
          </button>
        </div>
      </SurfaceCard>
    );
  }

  const { lead, prototypes, previewLinks, messages } = workspace;
  const templateLabel = (id: PrototypeTemplateId) =>
    templates.find((tpl) => tpl.id === id)?.label ?? id;
  const presetLabel = (id: ColorPresetId) =>
    presets.find((preset) => preset.id === id)?.label ?? id;

  return (
    <div className="proto-page">
      <div className="lead-page-nav">
        <button
          type="button"
          className="secondary-button secondary-button--compact tactile-press"
          onClick={() => onBackToLead(lead.id)}
        >
          Back to {lead.name}
        </button>
      </div>

      {notice ? (
        <div className="inline-banner inline-banner--info" role="status">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="inline-banner inline-banner--error" role="alert">
          {error}
        </div>
      ) : null}

      <SurfaceCard className="proto-header-card">
        <div className="outreach-pane-header">
          <div className="detail-title-group">
            <h2 className="leads-section-title">Prototype: {lead.name}</h2>
            <div className="detail-meta-row">
              <span className="stage-badge" data-stage={lead.stage}>
                {formatStageLabel(lead.stage)}
              </span>
              <span className="meta-caption">{lead.category}</span>
              {lead.area ? <span className="meta-caption">{lead.area}</span> : null}
              <span className="meta-caption tabular-nums">
                {prototypes.length} {prototypes.length === 1 ? 'version' : 'versions'}
              </span>
            </div>
          </div>

          <ActionButton
            label={building ? 'Building...' : 'Build version'}
            onClick={() => void handleBuildVersion()}
            disabled={building}
          />
        </div>

        <div className="inline-banner inline-banner--info">
          Only public business details (name, category, area, address, phone, email) go into the prototype. Notes, stage, message history, prices, and your own contact details are never included.
        </div>
      </SurfaceCard>

      <div className="proto-workspace">
        <SurfaceCard className="proto-editor-card">
          <h3 className="outreach-pane-title">Customize site</h3>

          <div className="form-field">
            <label className="form-label form-label--subtle" htmlFor="proto-template">
              Template
            </label>
            <select
              id="proto-template"
              className="select-input"
              value={spec.templateId}
              onChange={(event) => void handleTemplateChange(event.target.value as PrototypeTemplateId)}
              disabled={building}
            >
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.label}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <span className="form-label form-label--subtle">Color preset</span>
            <div className="proto-swatch-row">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="proto-swatch tactile-press"
                  aria-pressed={spec.colorPreset === preset.id}
                  onClick={() => setSpec((prev) => (prev ? { ...prev, colorPreset: preset.id } : prev))}
                >
                  <span
                    className="proto-swatch-dot"
                    style={{ backgroundColor: preset.primary }}
                    aria-hidden="true"
                  />
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="form-field">
            <label className="form-label form-label--subtle" htmlFor="proto-tagline">
              Tagline
            </label>
            <input
              id="proto-tagline"
              type="text"
              className="text-input"
              value={spec.tagline}
              maxLength={240}
              onChange={(event) =>
                setSpec((prev) => (prev ? { ...prev, tagline: event.target.value } : prev))
              }
            />
          </div>

          <div className="form-field">
            <label className="form-label form-label--subtle" htmlFor="proto-about">
              About text
            </label>
            <textarea
              id="proto-about"
              className="textarea-input"
              rows={4}
              value={spec.aboutText}
              maxLength={2000}
              onChange={(event) =>
                setSpec((prev) => (prev ? { ...prev, aboutText: event.target.value } : prev))
              }
            />
          </div>

          <div className="form-field">
            <label className="form-label form-label--subtle" htmlFor="proto-hours">
              Opening hours
            </label>
            <input
              id="proto-hours"
              type="text"
              className="text-input"
              value={spec.openingHours}
              maxLength={400}
              onChange={(event) =>
                setSpec((prev) => (prev ? { ...prev, openingHours: event.target.value } : prev))
              }
            />
          </div>

          <div className="form-field">
            <div className="outreach-pane-header">
              <span className="form-label form-label--subtle">Services or menu items</span>
              <button
                type="button"
                className="secondary-button secondary-button--compact tactile-press"
                onClick={() =>
                  setSpec((prev) =>
                    prev && prev.items.length < 24
                      ? {
                          ...prev,
                          items: [...prev.items, { title: '', detail: '', note: '' }],
                        }
                      : prev,
                  )
                }
                disabled={spec.items.length >= 24}
              >
                Add item
              </button>
            </div>
            <div className="proto-items-editor">
              {spec.items.map((item, idx) => (
                <div key={idx} className="proto-item-box">
                  <div className="proto-item-top">
                    <input
                      type="text"
                      className="text-input"
                      aria-label={`Item ${idx + 1} title`}
                      placeholder="Item title"
                      value={item.title}
                      onChange={(event) => updateItem(idx, { title: event.target.value })}
                    />
                    <input
                      type="text"
                      className="text-input"
                      aria-label={`Item ${idx + 1} note`}
                      placeholder="Short note (optional)"
                      value={item.note}
                      onChange={(event) => updateItem(idx, { note: event.target.value })}
                    />
                    <button
                      type="button"
                      className="ghost-button tactile-press"
                      onClick={() =>
                        setSpec((prev) =>
                          prev
                            ? { ...prev, items: prev.items.filter((_, i) => i !== idx) }
                            : prev,
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    type="text"
                    className="text-input"
                    aria-label={`Item ${idx + 1} detail`}
                    placeholder="Short description"
                    value={item.detail}
                    onChange={(event) => updateItem(idx, { detail: event.target.value })}
                  />
                </div>
              ))}
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard className="proto-preview-card">
          <div className="outreach-pane-header">
            <div>
              <h3 className="outreach-pane-title">Live preview</h3>
              <p className="leads-section-copy">
                Updates as you edit. Click Build version to save a numbered snapshot.
              </p>
            </div>
            <div className="inline-actions">
              <button
                type="button"
                className={
                  previewWidth === 'desktop'
                    ? 'forest-button secondary-button--compact tactile-press'
                    : 'secondary-button secondary-button--compact tactile-press'
                }
                onClick={() => setPreviewWidth('desktop')}
              >
                Desktop
              </button>
              <button
                type="button"
                className={
                  previewWidth === 'phone'
                    ? 'forest-button secondary-button--compact tactile-press'
                    : 'secondary-button secondary-button--compact tactile-press'
                }
                onClick={() => setPreviewWidth('phone')}
              >
                Phone
              </button>
            </div>
          </div>

          <div className="proto-preview-frame-wrap">
            <iframe
              className={
                previewWidth === 'phone'
                  ? 'proto-preview-frame proto-preview-frame--phone'
                  : 'proto-preview-frame'
              }
              title="Live prototype preview"
              srcDoc={previewHtml}
              sandbox="allow-scripts"
            />
          </div>
        </SurfaceCard>
      </div>

      <SurfaceCard className="proto-section-card">
        <div className="outreach-pane-header">
          <h3 className="outreach-pane-title">Saved versions ({prototypes.length})</h3>
        </div>

        {prototypes.length === 0 ? (
          <p className="detail-empty">
            No saved versions yet. Customize the layout above and press Build version.
          </p>
        ) : (
          <div className="proto-versions-list">
            {prototypes.map((record) => {
              const isPublishing = publishOpenId === record.id;
              return (
                <div key={record.id} className="proto-version-row">
                  <div className="proto-row-top">
                    <div className="detail-title-group">
                      <div className="proto-version-title tabular-nums">
                        <span>v{record.version}</span>
                        <span className="meta-tag">{templateLabel(record.templateId)}</span>
                        <span className="meta-caption">{presetLabel(record.colorPreset)}</span>
                      </div>
                      <span className="lead-subline tabular-nums">
                        Built {formatDateTime(record.createdAt)}
                      </span>
                    </div>

                    <div className="inline-actions">
                      <button
                        type="button"
                        className="secondary-button secondary-button--compact tactile-press"
                        disabled={busyId === record.id}
                        onClick={() => void handleOpenSaved(record)}
                      >
                        {isPhoneMode ? 'Preview' : 'Open locally'}
                      </button>
                      {!isPhoneMode ? (
                        <button
                          type="button"
                          className="ghost-button tactile-press"
                          disabled={busyId === record.id}
                          onClick={() => void handleInlinePreview(record)}
                        >
                          Quick view
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="secondary-button secondary-button--compact tactile-press"
                        onClick={() => {
                          setSpec({
                            templateId: record.templateId,
                            colorPreset: record.colorPreset,
                            tagline: record.tagline,
                            aboutText: record.aboutText,
                            items: record.items.map((item) => ({ ...item })),
                            openingHours: record.openingHours,
                          });
                          setNotice(`Loaded v${record.version} into the editor.`);
                        }}
                      >
                        Load in editor
                      </button>
                      <button
                        type="button"
                        className="secondary-button secondary-button--compact tactile-press"
                        disabled={busyId === record.id}
                        onClick={() => void handleExportZip(record)}
                      >
                        Export .zip
                      </button>
                      <button
                        type="button"
                        className="forest-button secondary-button--compact tactile-press"
                        disabled={busyId === record.id}
                        onClick={() => setPublishOpenId((curr) => (curr === record.id ? null : record.id))}
                      >
                        {isPublishing ? 'Cancel' : 'Publish preview'}
                      </button>
                    </div>
                  </div>

                  {isPublishing ? (
                    <div className="proto-publish-panel">
                      <div className="inline-banner inline-banner--warn">
                        This link will be unlisted but not password protected. Anyone who has the address can open it until it expires or you revoke it.
                      </div>
                      {hostingStatus && !hostingStatus.configured ? (
                        <p className="detail-empty">
                          Netlify is not configured yet. Add your personal access token in Settings on the laptop, or use Export .zip to deploy by hand.
                        </p>
                      ) : null}
                      <div className="proto-publish-controls">
                        <div className="form-field">
                          <label
                            className="form-label form-label--subtle"
                            htmlFor={`expiry-${record.id}`}
                          >
                            Expires after (days)
                          </label>
                          <input
                            id={`expiry-${record.id}`}
                            type="number"
                            min={1}
                            max={90}
                            className="text-input tabular-nums"
                            style={{ width: 110 }}
                            value={expiryDays}
                            onChange={(event) => setExpiryDays(event.target.value)}
                          />
                        </div>
                        <button
                          type="button"
                          className="forest-button secondary-button--compact tactile-press"
                          disabled={busyId === record.id}
                          onClick={() => void handlePublish(record)}
                        >
                          {busyId === record.id ? 'Publishing...' : 'Publish to Netlify'}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      <SurfaceCard className="proto-section-card">
        <div className="outreach-pane-header">
          <h3 className="outreach-pane-title">Preview links ({previewLinks.length})</h3>
        </div>
        <div className="inline-banner inline-banner--info">
          Preview links are unlisted and blocked from search engines, but they are not password protected. Anyone with the exact address can open a link while it is active.
        </div>

        {previewLinks.length === 0 ? (
          <p className="detail-empty">
            No preview links published yet. Use Publish preview on a saved version, or export a .zip file to host by hand.
          </p>
        ) : (
          <div className="proto-links-list">
            {previewLinks.map((link) => {
              const linkedVersion = prototypes.find((p) => p.id === link.prototypeId);
              const linkedMessages = messages.filter((msg) => msg.previewLinkId === link.id);
              const isExpiredByClock =
                link.status === 'active' && Date.parse(link.expiresAt) <= Date.now();
              const isActive = link.status === 'active' && !isExpiredByClock;
              return (
                <div key={link.id} className="proto-link-row">
                  <div className="proto-row-top">
                    <div className="detail-title-group">
                      <div className="proto-version-title">
                        <span className="proto-status-pill" data-status={isExpiredByClock ? 'expired' : link.status}>
                          {isExpiredByClock ? 'Expired' : formatLinkStatusLabel(link.status)}
                        </span>
                        {linkedVersion ? (
                          <span className="meta-tag tabular-nums">v{linkedVersion.version}</span>
                        ) : null}
                        <span className="meta-caption tabular-nums">
                          Created {formatDateTime(link.createdAt)}
                        </span>
                        <span className="meta-caption tabular-nums">
                          Expires {formatDateTime(link.expiresAt)}
                        </span>
                      </div>
                      <div className="proto-url-line">
                        <code className="proto-url-code">{link.url}</code>
                        <button
                          type="button"
                          className="secondary-button secondary-button--compact tactile-press"
                          onClick={() => void handleCopyLink(link)}
                        >
                          {copiedId === link.id ? 'Copied' : 'Copy link'}
                        </button>
                      </div>
                    </div>

                    <div className="inline-actions">
                      {isActive ? (
                        <button
                          type="button"
                          className="forest-button secondary-button--compact tactile-press"
                          disabled={busyId === link.id}
                          onClick={() => setSendTarget(link)}
                        >
                          Send preview
                        </button>
                      ) : null}
                      {link.status !== 'revoked' ? (
                        <button
                          type="button"
                          className="secondary-button secondary-button--compact tactile-press"
                          disabled={busyId === link.id}
                          onClick={() => void handleRevoke(link)}
                        >
                          {busyId === link.id ? 'Revoking...' : 'Revoke now'}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {link.lastError ? (
                    <div className="inline-banner inline-banner--warn">
                      Remote delete warning: {link.lastError}
                    </div>
                  ) : null}

                  {linkedMessages.length > 0 ? (
                    <div className="proto-linked-messages">
                      {linkedMessages.map((msg) => (
                        <div key={msg.id} className="proto-linked-msg-item">
                          <span className="channel-badge" data-channel={msg.channel}>
                            {formatChannelLabel(msg.channel)}
                          </span>
                          <span className="msg-state-pill" data-state={getMessageStateKey(msg)}>
                            {formatMessageStateLabel(msg)}
                          </span>
                          <span className="tabular-nums">
                            {msg.sentAt
                              ? `Sent ${formatDateTime(msg.sentAt)}`
                              : `Drafted ${formatDateTime(msg.createdAt)}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      {modalPreview ? (
        <PrototypePreviewModal
          title={modalPreview.title}
          html={modalPreview.html}
          onClose={() => setModalPreview(null)}
        />
      ) : null}

      {sendTarget ? (
        <SendPreviewModal
          lead={lead}
          previewLink={sendTarget}
          onClose={() => setSendTarget(null)}
          onDraftCreated={() => {
            setSendTarget(null);
            onOpenOutreachReview();
          }}
        />
      ) : null}
    </div>
  );
}
