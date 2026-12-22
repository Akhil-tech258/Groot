import { useCallback, useEffect, useState } from 'react';
import { fetchSession } from '../data/apiClient';
import { onDeviceUnauthorized } from '../data/deviceAuthStorage';
import type { PageId, SessionInfo } from '../data/types';
import { getNavItem, NAV_ITEMS } from '../logic/navigation';
import { useDatabaseStatus } from '../logic/useDatabaseStatus';
import { useLiveSync } from '../logic/useLiveSync';
import { useTheme } from '../logic/useTheme';
import { AppShell } from './components/AppShell';
import { SurfaceCard } from './components/SurfaceCard';
import { CallPrepPage } from './pages/CallPrepPage';
import { DashboardPage } from './pages/DashboardPage';
import { FollowUpsPage } from './pages/FollowUpsPage';
import { LeadPage } from './pages/LeadPage';
import { LeadsPage } from './pages/LeadsPage';
import { OutreachPage, type OutreachTab } from './pages/OutreachPage';
import { PairPhonePage } from './pages/PairPhonePage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { ProposalBuilderPage } from './pages/ProposalBuilderPage';
import { ProposalsPage } from './pages/ProposalsPage';
import { PrototypeBuilderPage } from './pages/PrototypeBuilderPage';
import { SettingsPage } from './pages/SettingsPage';

interface RouteState {
  page: PageId;
  leadId: string | null;
  proposalId: string | null;
  callPrep: boolean;
  prototypeBuilder: boolean;
  linkedFollowUpId: string | null;
}

function parseHash(): RouteState {
  const raw = window.location.hash.replace(/^#/, '').trim();
  const [pathPart, queryPart] = raw.split('?');
  const params = new URLSearchParams(queryPart ?? '');
  const proposalMatch = /^proposals\/([^/]+)$/.exec(pathPart);
  if (proposalMatch) {
    return {
      page: 'proposals',
      leadId: null,
      proposalId: decodeURIComponent(proposalMatch[1]),
      callPrep: false,
      prototypeBuilder: false,
      linkedFollowUpId: null,
    };
  }
  const protoMatch = /^leads\/([^/]+)\/prototype$/.exec(pathPart);
  if (protoMatch) {
    return {
      page: 'leads',
      leadId: decodeURIComponent(protoMatch[1]),
      proposalId: null,
      callPrep: false,
      prototypeBuilder: true,
      linkedFollowUpId: null,
    };
  }
  const callMatch = /^leads\/([^/]+)\/call$/.exec(pathPart);
  if (callMatch) {
    return {
      page: 'leads',
      leadId: decodeURIComponent(callMatch[1]),
      proposalId: null,
      callPrep: true,
      prototypeBuilder: false,
      linkedFollowUpId: params.get('followUpId'),
    };
  }
  const leadMatch = /^leads\/([^/]+)$/.exec(pathPart);
  if (leadMatch) {
    return {
      page: 'leads',
      leadId: decodeURIComponent(leadMatch[1]),
      proposalId: null,
      callPrep: false,
      prototypeBuilder: false,
      linkedFollowUpId: null,
    };
  }
  const match = NAV_ITEMS.find((item) => item.id === pathPart);
  return {
    page: match ? match.id : 'dashboard',
    leadId: null,
    proposalId: null,
    callPrep: false,
    prototypeBuilder: false,
    linkedFollowUpId: null,
  };
}

export function App() {
  const { theme, setTheme } = useTheme();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const loadSession = useCallback(async () => {
    setSessionError(null);
    try {
      const info = await fetchSession();
      setSession(info);
    } catch (err: unknown) {
      setSessionError(
        err instanceof Error ? err.message : 'Could not reach the Groot server on your laptop.',
      );
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    return onDeviceUnauthorized((message) => {
      setAuthNotice(message);
      setSession((prev) =>
        prev && prev.mode === 'lan'
          ? { ...prev, authenticated: false, deviceName: null }
          : prev,
      );
    });
  }, []);

  const isReady = Boolean(session?.authenticated);
  const dbStatus = useDatabaseStatus();
  const liveSync = useLiveSync(isReady);

  const [route, setRoute] = useState<RouteState>(() => parseHash());
  const [composeLeadIds, setComposeLeadIds] = useState<string[]>([]);
  const [outreachInitialTab, setOutreachInitialTab] = useState<OutreachTab | undefined>(undefined);
  const [proposalLeadId, setProposalLeadId] = useState<string | null>(null);

  useEffect(() => {
    const handleHashChange = () => {
      setRoute(parseHash());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleSelectPage = (pageId: PageId) => {
    setRoute({
      page: pageId,
      leadId: null,
      proposalId: null,
      callPrep: false,
      prototypeBuilder: false,
      linkedFollowUpId: null,
    });
    const nextHash = `#${pageId}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  };

  const handleOpenLead = (leadId: string) => {
    setRoute({
      page: 'leads',
      leadId,
      proposalId: null,
      callPrep: false,
      prototypeBuilder: false,
      linkedFollowUpId: null,
    });
    const nextHash = `#leads/${encodeURIComponent(leadId)}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  };

  const handlePrepareCall = (leadId: string, followUpId?: string | null) => {
    const linked = followUpId ?? null;
    setRoute({
      page: 'leads',
      leadId,
      proposalId: null,
      callPrep: true,
      prototypeBuilder: false,
      linkedFollowUpId: linked,
    });
    const suffix = linked ? `?followUpId=${encodeURIComponent(linked)}` : '';
    const nextHash = `#leads/${encodeURIComponent(leadId)}/call${suffix}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  };

  const handleBuildPrototype = (leadId: string) => {
    setRoute({
      page: 'leads',
      leadId,
      proposalId: null,
      callPrep: false,
      prototypeBuilder: true,
      linkedFollowUpId: null,
    });
    const nextHash = `#leads/${encodeURIComponent(leadId)}/prototype`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  };

  const handleOpenProposal = (proposalId: string) => {
    setRoute({
      page: 'proposals',
      leadId: null,
      proposalId,
      callPrep: false,
      prototypeBuilder: false,
      linkedFollowUpId: null,
    });
    const nextHash = `#proposals/${encodeURIComponent(proposalId)}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  };

  const handleNewProposalForLead = (leadId: string) => {
    setProposalLeadId(leadId);
    handleSelectPage('proposals');
  };

  const handleConsumeProposalLead = useCallback(() => {
    setProposalLeadId(null);
  }, []);

  const handleOpenOutreachReview = () => {
    setComposeLeadIds([]);
    setOutreachInitialTab('review');
    handleSelectPage('outreach');
  };

  const handleComposeLeads = (leadIds: string[]) => {
    setOutreachInitialTab(undefined);
    setComposeLeadIds(leadIds);
    handleSelectPage('outreach');
  };

  const handleConsumeHandoff = useCallback(() => {
    setComposeLeadIds([]);
  }, []);

  if (!session) {
    return (
      <div className="pair-shell">
        <main className="pair-main">
          <SurfaceCard className="pair-card">
            {sessionError ? (
              <>
                <h1 className="leads-section-title">Laptop unreachable</h1>
                <p className="leads-section-copy">{sessionError}</p>
                <button
                  type="button"
                  className="forest-button tactile-press"
                  onClick={() => void loadSession()}
                >
                  Try again
                </button>
              </>
            ) : (
              <p className="leads-state-heading" role="status">Connecting to Groot...</p>
            )}
          </SurfaceCard>
        </main>
      </div>
    );
  }

  if (session.mode === 'lan' && !session.authenticated) {
    return (
      <PairPhonePage
        theme={theme}
        onThemeChange={setTheme}
        initialMessage={authNotice}
        phoneConnectionEnabled={session.phoneConnectionEnabled}
        onPaired={(deviceName) => {
          setAuthNotice(null);
          setSession({ ...session, authenticated: true, deviceName });
        }}
      />
    );
  }

  const currentItem = getNavItem(route.page);

  return (
    <AppShell
      activePage={route.page}
      onSelectPage={handleSelectPage}
      theme={theme}
      onThemeChange={setTheme}
      dbStatus={dbStatus}
      connectionOnline={liveSync.reachable}
      isPhoneMode={session.mode === 'lan'}
    >
      {route.page === 'dashboard' ? (
        <DashboardPage syncTick={liveSync.tick} onNavigate={handleSelectPage} />
      ) : route.page === 'settings' ? (
        <SettingsPage
          theme={theme}
          onThemeChange={setTheme}
          session={session}
          onDisconnectedPhone={() => {
            setAuthNotice('Disconnected from laptop.');
            setSession({ ...session, authenticated: false, deviceName: null });
          }}
        />
      ) : route.page === 'leads' && route.leadId && route.prototypeBuilder ? (
        <PrototypeBuilderPage
          leadId={route.leadId}
          isPhoneMode={session.mode === 'lan'}
          onBackToLead={(id) => handleOpenLead(id)}
          onOpenOutreachReview={handleOpenOutreachReview}
        />
      ) : route.page === 'leads' && route.leadId && route.callPrep ? (
        <CallPrepPage
          leadId={route.leadId}
          linkedFollowUpId={route.linkedFollowUpId}
          onBackToLead={(id) => handleOpenLead(id)}
        />
      ) : route.page === 'leads' && route.leadId ? (
        <LeadPage
          leadId={route.leadId}
          syncTick={liveSync.tick}
          isPhoneMode={session.mode === 'lan'}
          onBack={() => handleSelectPage('leads')}
          onComposeOutreach={(leadId) => handleComposeLeads([leadId])}
          onPrepareCall={handlePrepareCall}
          onBuildPrototype={handleBuildPrototype}
          onNewProposal={handleNewProposalForLead}
          onOpenProposal={handleOpenProposal}
          onOpenOutreachReview={handleOpenOutreachReview}
        />
      ) : route.page === 'leads' ? (
        <LeadsPage
          syncTick={liveSync.tick}
          onComposeLeads={handleComposeLeads}
          onOpenLead={handleOpenLead}
        />
      ) : route.page === 'outreach' ? (
        <OutreachPage
          syncTick={liveSync.tick}
          initialLeadIds={composeLeadIds}
          initialTab={outreachInitialTab}
          isPhoneMode={session.mode === 'lan'}
          onConsumeHandoff={handleConsumeHandoff}
          onOpenLead={handleOpenLead}
        />
      ) : route.page === 'follow-ups' ? (
        <FollowUpsPage
          syncTick={liveSync.tick}
          onOpenLead={handleOpenLead}
          onPrepareCall={(leadId, followUpId) => handlePrepareCall(leadId, followUpId)}
          onOpenProposal={handleOpenProposal}
        />
      ) : route.page === 'proposals' && route.proposalId ? (
        <ProposalBuilderPage
          proposalId={route.proposalId}
          isPhoneMode={session.mode === 'lan'}
          onBackToProposals={() => handleSelectPage('proposals')}
          onOpenLead={handleOpenLead}
          onOpenOutreachReview={handleOpenOutreachReview}
        />
      ) : route.page === 'proposals' ? (
        <ProposalsPage
          syncTick={liveSync.tick}
          initialLeadId={proposalLeadId}
          onConsumeInitialLead={handleConsumeProposalLead}
          onOpenProposal={handleOpenProposal}
          onOpenLead={handleOpenLead}
        />
      ) : (
        <PlaceholderPage
          heading={currentItem.placeholderHeading}
          description={currentItem.placeholderCopy}
        />
      )}
    </AppShell>
  );
}
