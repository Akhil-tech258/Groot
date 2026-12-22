import { useCallback, useEffect, useState } from 'react';
import { fetchDashboardSummary } from '../../data/apiClient';
import type { DashboardSummary, PageId } from '../../data/types';
import { ActionButton } from '../components/ActionButton';
import { SurfaceCard } from '../components/SurfaceCard';

export interface DashboardPageProps {
  syncTick: number;
  onNavigate: (page: PageId) => void;
}

export function DashboardPage({ syncTick, onNavigate }: DashboardPageProps) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const data = await fetchDashboardSummary(signal);
      setSummary(data);
    } catch (err: unknown) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : 'Could not load dashboard summary.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, syncTick]);

  return (
    <div className="dashboard-page">
      <div className="outreach-topbar">
        <div>
          <h2 className="leads-section-title">Today</h2>
          <p className="leads-section-copy">
            Counts update live from the local database on your laptop.
          </p>
        </div>

        <ActionButton label="Find leads" onClick={() => onNavigate('leads')} />
      </div>

      {error ? (
        <div className="inline-banner inline-banner--error" role="alert">
          <span>{error}</span>
          <button type="button" className="inline-link-button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : null}

      <SurfaceCard className="dashboard-summary-card">
        {loading && !summary ? (
          <p className="leads-state-heading" role="status">Loading summary...</p>
        ) : summary ? (
          <div className="summary-rows">
            <button
              type="button"
              className="summary-row tactile-press"
              onClick={() => onNavigate('leads')}
            >
              <div className="summary-row-copy">
                <span className="summary-row-label">Leads</span>
                <span className="summary-row-note tabular-nums">
                  {summary.noWebsiteCount} confirmed no website, {summary.notVerifiedCount} not verified
                </span>
              </div>
              <span className="summary-row-value tabular-nums">{summary.leadsCount}</span>
            </button>

            <button
              type="button"
              className="summary-row tactile-press"
              onClick={() => onNavigate('outreach')}
            >
              <div className="summary-row-copy">
                <span className="summary-row-label">Messages sent today</span>
                <span className="summary-row-note tabular-nums">
                  Daily limit: {summary.dailySendLimit}
                </span>
              </div>
              <span className="summary-row-value tabular-nums">{summary.sentToday}</span>
            </button>

            <button
              type="button"
              className="summary-row tactile-press"
              onClick={() => onNavigate('leads')}
            >
              <div className="summary-row-copy">
                <span className="summary-row-label">Replies</span>
                <span className="summary-row-note tabular-nums">
                  {summary.interestedCount} interested
                </span>
              </div>
              <span className="summary-row-value tabular-nums">{summary.repliesCount}</span>
            </button>

            <button
              type="button"
              className="summary-row tactile-press"
              onClick={() => onNavigate('follow-ups')}
            >
              <div className="summary-row-copy">
                <span className="summary-row-label">Follow-ups due</span>
                <span className="summary-row-note tabular-nums">
                  {summary.overdueCount} overdue, {summary.callsDueCount} calls due
                </span>
              </div>
              <span className="summary-row-value tabular-nums">{summary.followUpsDueCount}</span>
            </button>
          </div>
        ) : null}
      </SurfaceCard>
    </div>
  );
}
