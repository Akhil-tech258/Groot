import { useEffect, useState, type FormEvent } from 'react';
import { createProposalSendDraft, fetchTemplates } from '../../data/apiClient';
import type {
  MessageChannel,
  MessageTemplate,
  ProposalRecord,
} from '../../data/types';
import { previewTemplateText } from '../../logic/outreachFormatters';
import { formatMinorCurrency, formatProposalDate } from '../../logic/proposalFormatters';

export interface SendProposalModalProps {
  proposal: ProposalRecord;
  isPhoneMode: boolean;
  onClose: () => void;
  onDraftCreated: () => void;
}

export function SendProposalModal({
  proposal,
  isPhoneMode,
  onClose,
  onDraftCreated,
}: SendProposalModalProps) {
  const [channel, setChannel] = useState<MessageChannel>(
    proposal.leadWhatsapp ? 'whatsapp' : proposal.leadEmail ? 'email' : 'whatsapp',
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
      .then((list) => setTemplates(list))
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
      channelTemplates.find((tpl) => tpl.category === 'proposal') ??
      channelTemplates.find((tpl) => tpl.body.includes('{proposal_total}')) ??
      channelTemplates[0];
    setTemplateId((curr) =>
      channelTemplates.some((tpl) => tpl.id === curr) ? curr : preferred.id,
    );
  }, [channel, templates]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedTemplate = channelTemplates.find((tpl) => tpl.id === templateId) ?? null;
  const totalText = formatMinorCurrency(proposal.totalMinor, proposal.currency);
  const advanceText = formatMinorCurrency(proposal.advanceMinor, proposal.currency);
  const validUntilText = formatProposalDate(proposal.validUntil);
  const proposalCtx = {
    title: proposal.title,
    summary: proposal.summary ?? 'Website build as discussed.',
    total: totalText,
    advance: advanceText,
    validUntil: validUntilText,
  };

  const leadPreview = {
    name: proposal.leadName,
    category: proposal.leadCategory,
    area: proposal.leadArea,
    ownerName: null,
    websiteStatus: 'no_website' as const,
  };

  const rawBody = selectedTemplate
    ? previewTemplateText(selectedTemplate.body, leadPreview, null, proposalCtx)
    : '';
  const finalBody =
    rawBody && !rawBody.includes(totalText)
      ? `${rawBody}\n\nProposal: ${proposal.title}\nTotal: ${totalText} (${advanceText} advance)\nValid until: ${validUntilText}`
      : rawBody;

  const missingContact =
    channel === 'whatsapp' ? !proposal.leadWhatsapp?.trim() : !proposal.leadEmail?.trim();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!templateId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await createProposalSendDraft(proposal.id, { channel, templateId });
      if (res.skipped.length > 0 && res.created.length === 0) {
        setError(res.skipped[0].reason);
        return;
      }
      onDraftCreated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not create proposal draft.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="proto-modal-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Send proposal"
      onClick={onClose}
    >
      <form
        className="proto-modal-card"
        onSubmit={(event) => void handleSubmit(event)}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="outreach-pane-header">
          <div>
            <h2 className="outreach-pane-title">Send proposal v{proposal.currentVersion}</h2>
            <p className="leads-section-copy">
              Creates a draft for {proposal.leadName} and opens Outreach Review so you can approve the exact message before sending. Private notes are never included.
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
          {isPhoneMode
            ? 'WhatsApp and email links cannot attach files. Export and attach the PDF from your laptop when sending.'
            : 'After approving in Outreach Review, click Open PDF folder so you can attach the exported PDF manually before sending.'}
        </div>

        {error ? (
          <div className="inline-banner inline-banner--error" role="alert">
            {error}
          </div>
        ) : null}

        <div className="reply-followup-grid">
          <div className="form-field">
            <label className="form-label form-label--subtle" htmlFor="send-proposal-channel">
              Channel
            </label>
            <select
              id="send-proposal-channel"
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
            <label className="form-label form-label--subtle" htmlFor="send-proposal-template">
              Template
            </label>
            <select
              id="send-proposal-template"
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
                {previewTemplateText(selectedTemplate.subject, leadPreview, null, proposalCtx)}
              </p>
            ) : null}
            <p className="lead-history-body" style={{ whiteSpace: 'pre-wrap' }}>
              {finalBody}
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
