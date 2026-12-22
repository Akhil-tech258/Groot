import { useEffect, useState, type FormEvent } from 'react';
import {
  createTemplate,
  deleteTemplate,
  duplicateTemplate,
  updateTemplate,
} from '../../../data/apiClient';
import type {
  Lead,
  MessageChannel,
  MessageTemplate,
  TemplateDraftInput,
} from '../../../data/types';
import {
  formatChannelLabel,
  PLACEHOLDER_CHIPS,
  previewTemplateText,
} from '../../../logic/outreachFormatters';
import { ActionButton } from '../ActionButton';
import { SurfaceCard } from '../SurfaceCard';

export interface TemplatesViewProps {
  templates: MessageTemplate[];
  leads: Lead[];
  onReload: () => Promise<void>;
  onNotice: (notice: { kind: 'info' | 'error'; text: string } | null) => void;
}

function emptyTemplate(channel: MessageChannel = 'whatsapp'): TemplateDraftInput {
  return {
    name: '',
    channel,
    subject: '',
    body: '',
  };
}

export function TemplatesView({
  templates,
  leads,
  onReload,
  onNotice,
}: TemplatesViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(() => templates[0]?.id ?? null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [draft, setDraft] = useState<TemplateDraftInput>(() =>
    templates[0]
      ? {
          name: templates[0].name,
          channel: templates[0].channel,
          subject: templates[0].subject ?? '',
          body: templates[0].body,
        }
      : emptyTemplate(),
  );
  const [previewLeadId, setPreviewLeadId] = useState<string>(() => leads[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!previewLeadId && leads.length > 0) {
      setPreviewLeadId(leads[0].id);
    }
  }, [leads, previewLeadId]);

  useEffect(() => {
    if (creatingNew) {
      return;
    }
    const found = templates.find((item) => item.id === selectedId) ?? templates[0] ?? null;
    if (found && found.id !== selectedId) {
      setSelectedId(found.id);
    }
    if (found) {
      setDraft({
        name: found.name,
        channel: found.channel,
        subject: found.subject ?? '',
        body: found.body,
      });
    } else if (templates.length === 0) {
      setSelectedId(null);
    }
  }, [templates, selectedId, creatingNew]);

  const activeTemplate = !creatingNew
    ? templates.find((item) => item.id === selectedId) ?? null
    : null;
  const previewLead = leads.find((lead) => lead.id === previewLeadId) ?? leads[0] ?? null;

  const isDirty = creatingNew
    ? Boolean(draft.name.trim() || draft.body.trim() || (draft.subject ?? '').trim())
    : activeTemplate
      ? draft.name !== activeTemplate.name ||
        draft.channel !== activeTemplate.channel ||
        (draft.subject ?? '') !== (activeTemplate.subject ?? '') ||
        draft.body !== activeTemplate.body
      : false;

  const handleStartNew = () => {
    setCreatingNew(true);
    setSelectedId(null);
    setConfirmDeleteId(null);
    setFormError(null);
    setDraft(emptyTemplate('whatsapp'));
  };

  const handleSelectTemplate = (template: MessageTemplate) => {
    setCreatingNew(false);
    setSelectedId(template.id);
    setConfirmDeleteId(null);
    setFormError(null);
    setDraft({
      name: template.name,
      channel: template.channel,
      subject: template.subject ?? '',
      body: template.body,
    });
  };

  const handleInsertPlaceholder = (token: string) => {
    setDraft((current) => ({
      ...current,
      body: current.body ? `${current.body}${current.body.endsWith(' ') || current.body.endsWith('\n') ? '' : ' '}${token}` : token,
    }));
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    onNotice(null);

    if (!draft.name.trim() || !draft.body.trim()) {
      setFormError('Template name and body are required.');
      return;
    }

    setBusy(true);
    try {
      const payload: TemplateDraftInput = {
        name: draft.name.trim(),
        channel: draft.channel,
        subject: draft.channel === 'email' ? (draft.subject ?? '').trim() || null : null,
        body: draft.body.trim(),
      };

      if (creatingNew || !activeTemplate) {
        const created = await createTemplate(payload);
        await onReload();
        setCreatingNew(false);
        setSelectedId(created.id);
        onNotice({ kind: 'info', text: `Saved template "${created.name}".` });
      } else {
        const updated = await updateTemplate(activeTemplate.id, payload);
        await onReload();
        setSelectedId(updated.id);
        onNotice({ kind: 'info', text: `Updated template "${updated.name}".` });
      }
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not save template.');
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async () => {
    if (!activeTemplate) return;
    setBusy(true);
    setFormError(null);
    onNotice(null);
    try {
      const copy = await duplicateTemplate(activeTemplate.id);
      await onReload();
      setCreatingNew(false);
      setSelectedId(copy.id);
      onNotice({ kind: 'info', text: `Duplicated as "${copy.name}".` });
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not duplicate template.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    setFormError(null);
    onNotice(null);
    try {
      await deleteTemplate(id);
      setConfirmDeleteId(null);
      setSelectedId(null);
      setCreatingNew(false);
      await onReload();
      onNotice({ kind: 'info', text: 'Template deleted.' });
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not delete template.');
    } finally {
      setBusy(false);
    }
  };

  const showEditor = creatingNew || activeTemplate !== null;

  return (
    <div className="outreach-split">
      <SurfaceCard className="outreach-list-card">
        <div className="outreach-pane-header">
          <h2 className="outreach-pane-title">Templates</h2>
          {isDirty ? (
            <button
              type="button"
              className="secondary-button secondary-button--compact tactile-press"
              onClick={handleStartNew}
              disabled={busy}
            >
              New template
            </button>
          ) : (
            <ActionButton
              label="New template"
              onClick={handleStartNew}
              disabled={busy}
              className="action-button--compact"
            />
          )}
        </div>

        {templates.length === 0 && !creatingNew ? (
          <div className="outreach-empty-compact">
            <p className="leads-state-heading">No templates yet</p>
            <p className="leads-state-copy">Create a WhatsApp or email template to personalize outreach.</p>
          </div>
        ) : (
          <div className="template-items">
            {templates.map((template) => {
              const isActive = !creatingNew && template.id === selectedId;
              return (
                <button
                  key={template.id}
                  type="button"
                  className="template-list-item tactile-press"
                  data-active={isActive ? 'true' : 'false'}
                  onClick={() => handleSelectTemplate(template)}
                >
                  <span className="template-item-name">{template.name}</span>
                  <span className="template-item-meta">
                    <span className="channel-badge" data-channel={template.channel}>
                      {formatChannelLabel(template.channel)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      <SurfaceCard className="outreach-detail-card">
        {!showEditor ? (
          <div className="outreach-empty-compact">
            <p className="leads-state-heading">Select or create a template</p>
            <p className="leads-state-copy">
              Templates support business name, category, area, owner name, and website status placeholders.
            </p>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSave(e)} className="template-editor-form">
            <div className="outreach-pane-header">
              <h2 className="outreach-pane-title">
                {creatingNew ? 'New template' : 'Edit template'}
              </h2>
              {!creatingNew && activeTemplate ? (
                <div className="inline-actions">
                  <button
                    type="button"
                    className="secondary-button secondary-button--compact tactile-press"
                    onClick={() => void handleDuplicate()}
                    disabled={busy}
                  >
                    Duplicate
                  </button>
                  {confirmDeleteId === activeTemplate.id ? (
                    <>
                      <button
                        type="button"
                        className="danger-button secondary-button--compact tactile-press"
                        onClick={() => void handleDelete(activeTemplate.id)}
                        disabled={busy}
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        className="ghost-button tactile-press"
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={busy}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="ghost-button tactile-press"
                      onClick={() => setConfirmDeleteId(activeTemplate.id)}
                      disabled={busy}
                    >
                      Delete
                    </button>
                  )}
                </div>
              ) : null}
            </div>

            {formError ? (
              <div className="inline-banner inline-banner--error" role="alert">
                {formError}
              </div>
            ) : null}

            <div className="lead-form-grid">
              <div className="form-field">
                <label htmlFor="tpl-name" className="form-label">Template name</label>
                <input
                  id="tpl-name"
                  type="text"
                  className="text-input"
                  value={draft.name}
                  onChange={(e) => setDraft((curr) => ({ ...curr, name: e.target.value }))}
                  placeholder="No website intro"
                  disabled={busy}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="tpl-channel" className="form-label">Channel</label>
                <select
                  id="tpl-channel"
                  className="select-input"
                  value={draft.channel}
                  onChange={(e) =>
                    setDraft((curr) => ({
                      ...curr,
                      channel: e.target.value as MessageChannel,
                    }))
                  }
                  disabled={busy}
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">Email</option>
                </select>
              </div>

              {draft.channel === 'email' ? (
                <div className="form-field form-field--span-2">
                  <label htmlFor="tpl-subject" className="form-label">Email subject</label>
                  <input
                    id="tpl-subject"
                    type="text"
                    className="text-input"
                    value={draft.subject ?? ''}
                    onChange={(e) => setDraft((curr) => ({ ...curr, subject: e.target.value }))}
                    placeholder="Simple website idea for {business_name}"
                    disabled={busy}
                  />
                </div>
              ) : null}

              <div className="form-field form-field--span-2">
                <label htmlFor="tpl-body" className="form-label">Message body</label>
                <div className="placeholder-row" role="group" aria-label="Insert placeholder">
                  {PLACEHOLDER_CHIPS.map((chip) => (
                    <button
                      key={chip.token}
                      type="button"
                      className="placeholder-chip tactile-press"
                      onClick={() => handleInsertPlaceholder(chip.token)}
                      disabled={busy}
                      title={`Insert ${chip.label}`}
                    >
                      {chip.token}
                    </button>
                  ))}
                </div>
                <textarea
                  id="tpl-body"
                  className="textarea-input"
                  rows={6}
                  value={draft.body}
                  onChange={(e) => setDraft((curr) => ({ ...curr, body: e.target.value }))}
                  placeholder="Write a concise, personal message..."
                  disabled={busy}
                  required
                />
              </div>
            </div>

            <div className="preview-box">
              <div className="preview-header">
                <span className="preview-title">Live preview</span>
                {leads.length > 0 ? (
                  <select
                    className="select-input select-input--compact"
                    aria-label="Preview lead"
                    value={previewLead?.id ?? ''}
                    onChange={(e) => setPreviewLeadId(e.target.value)}
                  >
                    {leads.map((lead) => (
                      <option key={lead.id} value={lead.id}>
                        {lead.name}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>

              {previewLead ? (
                <div className="preview-content">
                  {draft.channel === 'email' && (draft.subject ?? '').trim() ? (
                    <p className="preview-subject">
                      <strong>Subject:</strong> {previewTemplateText(draft.subject ?? '', previewLead)}
                    </p>
                  ) : null}
                  <p className="preview-body">
                    {draft.body.trim()
                      ? previewTemplateText(draft.body, previewLead)
                      : 'Start typing a message body to see the preview.'}
                  </p>
                </div>
              ) : (
                <p className="detail-empty">
                  Add a lead on the Leads page to preview placeholders with real details.
                </p>
              )}
            </div>

            <div className="template-editor-footer">
              {creatingNew ? (
                <button
                  type="button"
                  className="secondary-button tactile-press"
                  onClick={() => {
                    setCreatingNew(false);
                    setFormError(null);
                  }}
                  disabled={busy}
                >
                  Cancel
                </button>
              ) : null}

              {isDirty ? (
                <ActionButton
                  type="submit"
                  label={busy ? 'Saving...' : 'Save template'}
                  disabled={busy}
                />
              ) : (
                <button
                  type="submit"
                  className="forest-button tactile-press"
                  disabled={busy || !isDirty}
                >
                  Saved
                </button>
              )}
            </div>
          </form>
        )}
      </SurfaceCard>
    </div>
  );
}
