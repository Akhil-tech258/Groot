import { useEffect, useState, type FormEvent } from 'react';
import { createPreviewSendDraft, fetchTemplates } from '../../data/apiClient';
import type {
  Lead,
  MessageChannel,
  MessageTemplate,
  PreviewLinkRecord,
} from '../../data/types';
import { previewTemplateText } from '../../logic/outreachFormatters';

export interface SendPreviewModalProps {
  lead: Lead;
  previewLink: PreviewLinkRecord;
  onClose: () => void;
  onDraftCreated: () => void;
}

export function SendPreviewModal({
  lead,
  previewLink,
  onClose,
  onDraftCreated,
}: SendPreviewModalProps) {
  const [channel, setChannel] = useState<MessageChannel>(
    lead.whatsapp ? 'whatsapp' : lead.email ? 'email' : 'whatsapp',
  );
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchTemplates(undefined, controller.signal)
      .then((list) => {
        setTemplates(list);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Could not load templates.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const channelTemplates = templates.filter((tpl) => tpl.channel === channel);

  useEffect(() => {
    if (channelTemplates.length === 0) {
      setTemplateId('');
      return;
    }
    const preferred =
      channelTemplates.find((tpl) => tpl.category === 'preview') ??
      channelTemplates.find((tpl) => tpl.body.includes('{preview_link}')) ??
      channelTemplates[0];
    setTemplateId((curr) =>
      channelTemplates.some((tpl) => tpl.id === curr) ? curr : preferred.id,
    );
  }, [channel, templates]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedTemplate = channelTemplates.find((tpl) => tpl.id === templateId) ?? null;
  const rawPreview = selectedTemplate
    ? previewTemplateText(selectedTemplate.body, lead, previewLink.url)
    : '';
  const finalPreview =
    rawPreview && !rawPreview.includes(previewLink.url)
      ? `${rawPreview}\n\nPreview link: ${previewLink.url}`
      : rawPreview;

  const missingContact =
    channel === 'whatsapp' ? !lead.whatsapp?.trim() : !lead.email?.trim();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!templateId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await createPreviewSendDraft(previewLink.id, {
        channel,
        templateId,
      });
      if (res.skipped.length > 0 && res.created.length === 0) {
        setError(res.skipped[0].reason);
        return;
      }
      onDraftCreated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not create preview draft.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="proto-modal-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Send preview link"
      onClick={onClose}
    >
      <form
        className="proto-modal-card"
        onSubmit={(event) => void handleSubmit(event)}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="outreach-pane-header">
          <div>
            <h2 className="outreach-pane-title">Send preview link</h2>
            <p className="leads-section-copy">
              Creates a draft for {lead.name} and opens Outreach Review so you can approve the exact message before sending.
            </p>
          </div>
          <button
            type="button"
            className="secondary-button secondary-button--compact tactile-press"
            onClick={onClose}
          >
            Cancel
          </button>
        </div>

        <div className="inline-banner inline-banner--info">
          Unlisted link, not password protected. Anyone with this address can open it until it expires or you revoke it.
        </div>

        {error ? (
          <div className="inline-banner inline-banner--error" role="alert">
            {error}
          </div>
        ) : null}

        <div className="reply-followup-grid">
          <div className="form-field">
            <label className="form-label form-label--subtle" htmlFor="send-preview-channel">
              Channel
            </label>
            <select
              id="send-preview-channel"
              className="select-input"
              value={channel}
              onChange={(event) => setChannel(event.target.value as MessageChannel)}
              disabled={busy}
            >
              <option value="whatsapp">WhatsApp</option>
              <option value="email">Email</option>
            </select>
          </div>

          <div className="form-field">
            <label className="form-label form-label--subtle" htmlFor="send-preview-template">
              Template
            </label>
            <select
              id="send-preview-template"
              className="select-input"
              value={templateId}
              onChange={(event) => setTemplateId(event.target.value)}
              disabled={loading || busy || channelTemplates.length === 0}
            >
              {channelTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {missingContact ? (
          <div className="inline-banner inline-banner--warn">
            {channel === 'whatsapp'
              ? 'This lead has no WhatsApp number saved. Groot will not guess one from the phone field.'
              : 'This lead has no email address saved.'}
          </div>
        ) : null}

        {selectedTemplate ? (
          <div className="proto-publish-panel">
            <span className="form-label form-label--subtle">Draft preview</span>
            {channel === 'email' && selectedTemplate.subject ? (
              <p className="preview-subject">
                <strong>Subject:</strong>{' '}
                {previewTemplateText(selectedTemplate.subject, lead, previewLink.url)}
              </p>
            ) : null}
            <p className="lead-history-body" style={{ whiteSpace: 'pre-wrap' }}>
              {finalPreview}
            </p>
          </div>
        ) : null}

        <div className="template-editor-footer">
          <button
            type="button"
            className="secondary-button tactile-press"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="forest-button tactile-press"
            disabled={busy || loading || !templateId || missingContact}
          >
            {busy ? 'Creating draft...' : 'Create draft for approval'}
          </button>
        </div>
      </form>
    </div>
  );
}
