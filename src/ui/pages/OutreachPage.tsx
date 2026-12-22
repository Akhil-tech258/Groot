import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  fetchLeads,
  fetchMessages,
  fetchOutreachStatus,
  fetchTemplates,
  updateDailySendLimit,
} from '../../data/apiClient';
import type {
  ComposeDraftsResult,
  DailySendStatus,
  Lead,
  MessageTemplate,
  OutreachMessage,
} from '../../data/types';
import { ComposeView } from '../components/outreach/ComposeView';
import { HistoryView } from '../components/outreach/HistoryView';
import { ReviewView } from '../components/outreach/ReviewView';
import { TemplatesView } from '../components/outreach/TemplatesView';
import { SurfaceCard } from '../components/SurfaceCard';

export type OutreachTab = 'review' | 'compose' | 'templates' | 'history';

export interface OutreachPageProps {
  syncTick: number;
  initialLeadIds: string[];
  initialTab?: OutreachTab;
  isPhoneMode?: boolean;
  onConsumeHandoff: () => void;
  onOpenLead: (leadId: string) => void;
}

const DEFAULT_DAILY_STATUS: DailySendStatus = {
  sentToday: 0,
  dailySendLimit: 10,
  remainingToday: 10,
  limitReached: false,
  lastSentAt: null,
  recommendedDelaySeconds: 0,
};

export function OutreachPage({
  syncTick,
  initialLeadIds,
  initialTab,
  isPhoneMode = false,
  onConsumeHandoff,
  onOpenLead,
}: OutreachPageProps) {
  const [tab, setTab] = useState<OutreachTab>(() =>
    initialLeadIds.length > 0 ? 'compose' : initialTab ?? 'review',
  );
  const [leads, setLeads] = useState<Lead[]>([]);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [messages, setMessages] = useState<OutreachMessage[]>([]);
  const [dailyStatus, setDailyStatus] = useState<DailySendStatus>(DEFAULT_DAILY_STATUS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [editingLimit, setEditingLimit] = useState(false);
  const [limitInput, setLimitInput] = useState('10');

  useEffect(() => {
    if (initialLeadIds.length > 0) {
      setTab('compose');
    } else if (initialTab) {
      setTab(initialTab);
    }
  }, [initialLeadIds, initialTab]);

  const reloadAll = useCallback(async (signal?: AbortSignal) => {
    setLoadError(null);
    try {
      const [leadsRes, templatesRes, messagesRes, statusRes] = await Promise.all([
        fetchLeads({ includeExcluded: false }, signal),
        fetchTemplates(undefined, signal),
        fetchMessages({}, signal),
        fetchOutreachStatus(signal),
      ]);
      setLeads(leadsRes.leads);
      setTemplates(templatesRes);
      setMessages(messagesRes);
      setDailyStatus(statusRes);
      setLimitInput(String(statusRes.dailySendLimit));
    } catch (err: unknown) {
      if (signal?.aborted) {
        return;
      }
      setLoadError(err instanceof Error ? err.message : 'Could not load outreach data.');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void reloadAll(controller.signal);
    return () => controller.abort();
  }, [reloadAll]);

  useEffect(() => {
    if (syncTick === 0 || editingLimit) {
      return;
    }
    const controller = new AbortController();
    void reloadAll(controller.signal);
    return () => controller.abort();
  }, [syncTick, editingLimit, reloadAll]);

  const handleSaveLimit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = Number(limitInput);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
      setNotice({ kind: 'error', text: 'Daily limit must be a whole number between 1 and 500.' });
      return;
    }
    try {
      const res = await updateDailySendLimit(parsed);
      setDailyStatus(res.status);
      setEditingLimit(false);
      setNotice({ kind: 'info', text: `Daily send limit set to ${res.status.dailySendLimit}.` });
    } catch (err: unknown) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not update daily limit.',
      });
    }
  };

  const handleDraftsCreated = async (result: ComposeDraftsResult) => {
    await reloadAll();
    const skippedText =
      result.skipped.length > 0
        ? ` Skipped ${result.skipped.length}: ${result.skipped
            .map((item) => `${item.leadName} (${item.reason})`)
            .join('; ')}`
        : '';
    const contactedText =
      result.alreadyContactedWarnings.length > 0
        ? ` Already contacted before: ${result.alreadyContactedWarnings
            .map((item) => item.leadName)
            .join(', ')}.`
        : '';

    setNotice({
      kind: result.created.length > 0 ? 'info' : 'error',
      text:
        result.created.length > 0
          ? `Created ${result.created.length} draft${result.created.length === 1 ? '' : 's'} for review.${skippedText}${contactedText}`
          : `No drafts created.${skippedText}`,
    });
    if (result.created.length > 0) {
      setTab('review');
    }
  };

  const pendingCount = messages.filter((msg) => msg.deliveryStatus !== 'sent').length;

  return (
    <div className="outreach-page">
      <div className="outreach-topbar">
        <div className="outreach-tabs" role="tablist" aria-label="Outreach sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'review'}
            className="outreach-tab tactile-press"
            onClick={() => {
              setTab('review');
              setNotice(null);
            }}
          >
            <span>Review</span>
            {pendingCount > 0 ? (
              <span className="filter-chip-count tabular-nums">{pendingCount}</span>
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'compose'}
            className="outreach-tab tactile-press"
            onClick={() => {
              setTab('compose');
              setNotice(null);
            }}
          >
            Compose
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'templates'}
            className="outreach-tab tactile-press"
            onClick={() => {
              setTab('templates');
              setNotice(null);
            }}
          >
            Templates
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            className="outreach-tab tactile-press"
            onClick={() => {
              setTab('history');
              setNotice(null);
            }}
          >
            History
          </button>
        </div>

        <div className="daily-counter-bar" data-reached={dailyStatus.limitReached ? 'true' : 'false'}>
          <span className="daily-counter-text tabular-nums">
            Sent today: <strong>{dailyStatus.sentToday}</strong> / {dailyStatus.dailySendLimit}
          </span>
          {editingLimit ? (
            <form className="daily-limit-form" onSubmit={(e) => void handleSaveLimit(e)}>
              <input
                type="number"
                min={1}
                max={500}
                className="limit-input tabular-nums"
                value={limitInput}
                onChange={(e) => setLimitInput(e.target.value)}
                aria-label="Daily send limit"
              />
              <button type="submit" className="ghost-button tactile-press">Save</button>
              <button
                type="button"
                className="ghost-button tactile-press"
                onClick={() => {
                  setEditingLimit(false);
                  setLimitInput(String(dailyStatus.dailySendLimit));
                }}
              >
                Cancel
              </button>
            </form>
          ) : (
            <button
              type="button"
              className="ghost-button tactile-press"
              onClick={() => setEditingLimit(true)}
            >
              Set limit
            </button>
          )}
        </div>
      </div>

      {notice ? (
        <div
          className={`inline-banner ${
            notice.kind === 'error' ? 'inline-banner--error' : 'inline-banner--info'
          }`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      ) : null}

      {loadError ? (
        <SurfaceCard>
          <div className="leads-state-box">
            <h2 className="leads-state-heading">Could not load Outreach</h2>
            <p className="leads-state-copy">{loadError}</p>
            <button
              type="button"
              className="secondary-button tactile-press"
              onClick={() => void reloadAll()}
            >
              Try again
            </button>
          </div>
        </SurfaceCard>
      ) : loading ? (
        <SurfaceCard>
          <p className="leads-state-heading" role="status">Loading outreach...</p>
        </SurfaceCard>
      ) : tab === 'review' ? (
        <ReviewView
          messages={messages}
          dailyStatus={dailyStatus}
          isPhoneMode={isPhoneMode}
          onRefresh={() => reloadAll()}
          onOpenCompose={() => setTab('compose')}
          onNotice={setNotice}
        />
      ) : tab === 'compose' ? (
        <ComposeView
          leads={leads}
          templates={templates}
          messages={messages}
          initialLeadIds={initialLeadIds}
          onClearInitialLeadIds={onConsumeHandoff}
          onDraftsCreated={(result) => void handleDraftsCreated(result)}
          onNotice={setNotice}
        />
      ) : tab === 'templates' ? (
        <TemplatesView
          templates={templates}
          leads={leads}
          onReload={() => reloadAll()}
          onNotice={setNotice}
        />
      ) : (
        <HistoryView
          messages={messages}
          onOpenCompose={() => setTab('compose')}
          onRefresh={() => reloadAll()}
          onOpenLead={onOpenLead}
          onNotice={setNotice}
        />
      )}
    </div>
  );
}
