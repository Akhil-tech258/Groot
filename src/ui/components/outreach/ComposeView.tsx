import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { composeOutreachDrafts } from '../../../data/apiClient';
import type {
  ComposeDraftsResult,
  Lead,
  MessageChannel,
  MessageTemplate,
  OutreachMessage,
} from '../../../data/types';
import { formatChannelLabel, formatDateTime } from '../../../logic/outreachFormatters';
import { ActionButton } from '../ActionButton';
import { SurfaceCard } from '../SurfaceCard';

export interface ComposeViewProps {
  leads: Lead[];
  templates: MessageTemplate[];
  messages: OutreachMessage[];
  initialLeadIds: string[];
  onClearInitialLeadIds: () => void;
  onDraftsCreated: (result: ComposeDraftsResult) => void;
  onNotice: (notice: { kind: 'info' | 'error'; text: string } | null) => void;
}

function getContactCheck(lead: Lead, channel: MessageChannel): { ok: boolean; label: string } {
  if (channel === 'whatsapp') {
    const wa = lead.whatsapp?.trim();
    if (!wa) {
      if (lead.phone?.trim()) {
        return { ok: false, label: 'Missing WhatsApp (phone listed, verify first)' };
      }
      return { ok: false, label: 'Missing WhatsApp number' };
    }
    const digits = wa.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      return { ok: false, label: 'Invalid WhatsApp number' };
    }
    return { ok: true, label: wa };
  }

  const email = lead.email?.trim();
  if (!email) {
    return { ok: false, label: 'Missing email address' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, label: 'Invalid email address' };
  }
  return { ok: true, label: email };
}

export function ComposeView({
  leads,
  templates,
  messages,
  initialLeadIds,
  onClearInitialLeadIds,
  onDraftsCreated,
  onNotice,
}: ComposeViewProps) {
  const [channel, setChannel] = useState<MessageChannel>('whatsapp');
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(
    () => new Set(initialLeadIds),
  );
  const [templateId, setTemplateId] = useState<string>('');
  const [filterText, setFilterText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialLeadIds.length > 0) {
      setSelectedLeadIds(new Set(initialLeadIds));
      onClearInitialLeadIds();
    }
  }, [initialLeadIds, onClearInitialLeadIds]);

  const channelTemplates = useMemo(
    () => templates.filter((tpl) => tpl.channel === channel),
    [templates, channel],
  );

  useEffect(() => {
    if (!channelTemplates.some((tpl) => tpl.id === templateId)) {
      setTemplateId(channelTemplates[0]?.id ?? '');
    }
  }, [channelTemplates, templateId]);

  const lastSentByLead = useMemo(() => {
    const map = new Map<string, string>();
    for (const msg of messages) {
      if (msg.deliveryStatus === 'sent' && msg.sentAt) {
        const existing = map.get(msg.leadId);
        if (!existing || msg.sentAt > existing) {
          map.set(msg.leadId, msg.sentAt);
        }
      }
    }
    return map;
  }, [messages]);

  const visibleLeads = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter(
      (lead) =>
        lead.name.toLowerCase().includes(q) ||
        lead.category.toLowerCase().includes(q) ||
        (lead.area ?? '').toLowerCase().includes(q),
    );
  }, [leads, filterText]);

  const selectedSummary = useMemo(() => {
    let eligible = 0;
    let skipped = 0;
    let previouslyContacted = 0;
    for (const lead of leads) {
      if (!selectedLeadIds.has(lead.id)) continue;
      if (getContactCheck(lead, channel).ok) {
        eligible += 1;
        if (lastSentByLead.has(lead.id)) {
          previouslyContacted += 1;
        }
      } else {
        skipped += 1;
      }
    }
    return { eligible, skipped, previouslyContacted };
  }, [leads, selectedLeadIds, channel, lastSentByLead]);

  const toggleLead = (id: string) => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    onNotice(null);

    if (selectedLeadIds.size === 0) {
      setError('Pick at least one lead first.');
      return;
    }
    if (!templateId) {
      setError(`Create or select a ${formatChannelLabel(channel)} template first.`);
      return;
    }

    setBusy(true);
    try {
      const result = await composeOutreachDrafts({
        leadIds: Array.from(selectedLeadIds),
        templateId,
        channel,
      });
      setSelectedLeadIds(new Set());
      onDraftsCreated(result);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not build drafts.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="compose-layout" onSubmit={(e) => void handleSubmit(e)}>
      <SurfaceCard className="outreach-detail-card">
        <div className="outreach-pane-header">
          <div>
            <h2 className="outreach-pane-title">Compose personalized drafts</h2>
            <p className="leads-section-copy">
              Drafts save in Needs approval status. Nothing is sent until you approve and open each message yourself.
            </p>
          </div>
        </div>

        {error ? (
          <div className="inline-banner inline-banner--error" role="alert">
            {error}
          </div>
        ) : null}

        <div className="compose-controls">
          <div className="form-field">
            <span className="form-label">Channel</span>
            <div className="channel-toggle" role="radiogroup" aria-label="Outreach channel">
              <button
                type="button"
                role="radio"
                aria-checked={channel === 'whatsapp'}
                className="channel-toggle-btn tactile-press"
                onClick={() => setChannel('whatsapp')}
              >
                WhatsApp
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={channel === 'email'}
                className="channel-toggle-btn tactile-press"
                onClick={() => setChannel('email')}
              >
                Email
              </button>
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="compose-template" className="form-label">Template</label>
            <select
              id="compose-template"
              className="select-input"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              disabled={busy || channelTemplates.length === 0}
            >
              {channelTemplates.length === 0 ? (
                <option value="">No {formatChannelLabel(channel)} templates yet</option>
              ) : (
                channelTemplates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="compose-submit-wrap">
            <ActionButton
              type="submit"
              label={busy ? 'Creating...' : 'Create drafts'}
              disabled={busy || selectedSummary.eligible === 0 || !templateId}
            />
          </div>
        </div>

        {selectedLeadIds.size > 0 ? (
          <div className="compose-summary-strip">
            <span className="tabular-nums">
              {selectedSummary.eligible} ready for {formatChannelLabel(channel)}
            </span>
            {selectedSummary.skipped > 0 ? (
              <span className="warn-text tabular-nums">
                {selectedSummary.skipped} missing contact detail (will be skipped)
              </span>
            ) : null}
            {selectedSummary.previouslyContacted > 0 ? (
              <span className="warn-text tabular-nums">
                {selectedSummary.previouslyContacted} already contacted before
              </span>
            ) : null}
          </div>
        ) : null}
      </SurfaceCard>

      <SurfaceCard className="leads-table-card">
        <div className="compose-list-header">
          <h3 className="detail-section-heading compose-list-title">
            Choose leads ({selectedLeadIds.size} selected)
          </h3>
          <input
            type="search"
            className="text-input text-input--compact"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter leads"
            aria-label="Filter leads for compose"
          />
        </div>

        {leads.length === 0 ? (
          <div className="leads-state-box">
            <p className="leads-state-heading">No leads available</p>
            <p className="leads-state-copy">
              Add or find leads on the Leads page before composing outreach drafts.
            </p>
          </div>
        ) : visibleLeads.length === 0 ? (
          <div className="leads-state-box">
            <p className="leads-state-heading">No leads match this filter</p>
          </div>
        ) : (
          <div className="compose-leads-list">
            {visibleLeads.map((lead) => {
              const check = getContactCheck(lead, channel);
              const isSelected = selectedLeadIds.has(lead.id);
              const lastSentAt = lastSentByLead.get(lead.id);

              return (
                <label
                  key={lead.id}
                  className="compose-lead-row"
                  data-selected={isSelected ? 'true' : 'false'}
                  data-missing={check.ok ? 'false' : 'true'}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleLead(lead.id)}
                  />
                  <span className="compose-lead-main">
                    <span className="compose-lead-name">{lead.name}</span>
                    <span className="compose-lead-meta">
                      {lead.category}
                      {lead.area ? ` in ${lead.area}` : ''}
                    </span>
                  </span>
                  <span className="compose-lead-status">
                    {lastSentAt ? (
                      <span className="warn-pill">
                        Contacted {formatDateTime(lastSentAt)}
                      </span>
                    ) : null}
                    <span className={check.ok ? 'contact-ok tabular-nums' : 'contact-missing'}>
                      {check.label}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </SurfaceCard>
    </form>
  );
}
