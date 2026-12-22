import http from 'node:http';
import { CallRepository } from './data/callRepository.ts';
import { openDatabase } from './data/database.ts';
import { FollowUpRepository } from './data/followUpRepository.ts';
import { NetlifyHostingProvider } from './data/hosting/netlifyProvider.ts';
import { HostingConfigStore } from './data/hostingConfigStore.ts';
import { LeadFinderSettingsRepository } from './data/leadFinderSettingsRepository.ts';
import { LeadRepository } from './data/leadRepository.ts';
import { MessageRepository } from './data/messageRepository.ts';
import { runMigrations } from './data/migrate.ts';
import { OwnerProfileRepository } from './data/ownerProfileRepository.ts';
import { PhoneAccessRepository } from './data/phoneAccessRepository.ts';
import { PipelineRepository } from './data/pipelineRepository.ts';
import { ProposalRepository } from './data/proposalRepository.ts';
import { PrototypeRepository } from './data/prototypeRepository.ts';
import { TemplateRepository } from './data/templateRepository.ts';
import { GoogleMapsSource } from './data/sources/googleMapsSource.ts';
import { OpenStreetMapSource } from './data/sources/openStreetMapSource.ts';
import { SearchCacheRepository } from './data/sources/searchCacheRepository.ts';
import { loadConfig } from './logic/config.ts';
import { getDashboardSummary } from './logic/dashboardService.ts';
import { getHealthSnapshot } from './logic/healthService.ts';
import { LanServerController } from './logic/lanServerController.ts';
import { LeadFinderService } from './logic/leadFinderService.ts';
import { OutreachService } from './logic/outreachService.ts';
import { ProposalService } from './logic/proposalService.ts';
import { PrototypeService } from './logic/prototypeService.ts';
import { createRequestHandler } from './api/router.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(config.dbPath);
  const migrations = runMigrations(db, config.migrationsDir);

  const leadFinderSettingsRepository = new LeadFinderSettingsRepository(db);
  const leadRepository = new LeadRepository(db, {
    getDefaultCountryCode: () => leadFinderSettingsRepository.get().defaultCountryCode,
  });
  const templateRepository = new TemplateRepository(db);
  const messageRepository = new MessageRepository(db);
  const pipelineRepository = new PipelineRepository(db);
  const followUpRepository = new FollowUpRepository(db);
  const callRepository = new CallRepository(db);
  const phoneAccessRepository = new PhoneAccessRepository(db);
  const ownerProfileRepository = new OwnerProfileRepository(db);
  const proposalRepository = new ProposalRepository(db);
  const hostingConfigStore = new HostingConfigStore(config.hostingConfigPath);
  const hostingProvider = new NetlifyHostingProvider({ configStore: hostingConfigStore });
  const prototypeRepository = new PrototypeRepository(db);
  const searchCache = new SearchCacheRepository(db);
  const osmSource = new OpenStreetMapSource();
  const googleMapsSource = new GoogleMapsSource({ settings: leadFinderSettingsRepository });
  const leadFinder = new LeadFinderService({
    sources: [osmSource, googleMapsSource],
    defaultSourceId: 'openstreetmap',
    cache: searchCache,
    leads: leadRepository,
  });
  const proposalService = new ProposalService({
    proposalsRoot: config.proposalsDir,
    proposals: proposalRepository,
    pipeline: pipelineRepository,
    ownerProfile: ownerProfileRepository,
    followUps: followUpRepository,
  });
  const outreach = new OutreachService({
    leads: leadRepository,
    templates: templateRepository,
    messages: messageRepository,
    pipeline: pipelineRepository,
    followUps: followUpRepository,
    getDefaultCountryCode: () => leadFinderSettingsRepository.get().defaultCountryCode,
    onProposalMessageSent: (proposalId, proposalVersion, sentAt, meta) => {
      proposalService.onProposalMessageSent(proposalId, proposalVersion, sentAt, meta);
    },
  });
  const prototypeService = new PrototypeService({
    prototypesRoot: config.prototypesDir,
    leads: leadRepository,
    prototypes: prototypeRepository,
    hosting: hostingProvider,
  });

  const sharedDeps = {
    staticDir: config.staticDir,
    getHealth: () => getHealthSnapshot(db, migrations),
    leads: leadRepository,
    leadFinder,
    leadFinderSettings: leadFinderSettingsRepository,
    templates: templateRepository,
    messages: messageRepository,
    outreach,
    pipeline: pipelineRepository,
    followUps: followUpRepository,
    calls: callRepository,
    phoneAccess: phoneAccessRepository,
    prototypes: prototypeRepository,
    prototypeService,
    hostingConfig: hostingConfigStore,
    ownerProfile: ownerProfileRepository,
    proposals: proposalRepository,
    proposalService,
    getDashboardSummary: ({
      todayKey,
      dayBounds,
    }: {
      todayKey: string;
      dayBounds?: { startIso: string; endIso: string };
    }) =>
      getDashboardSummary({
        db,
        leads: leadRepository,
        followUps: followUpRepository,
        outreach,
        todayKey,
        dayBounds,
      }),
  };

  const lanController: LanServerController = new LanServerController({
    port: config.port,
    createHandler: (allowedOrigins): http.RequestListener =>
      createRequestHandler({
        ...sharedDeps,
        getLanState: () => lanController.getState(),
        setLanEnabled: (enabled) => (enabled ? lanController.start() : lanController.stop()),
        accessMode: 'lan',
        allowedOrigins,
      }),
  });

  const localAllowedOrigins = new Set<string>([
    `http://127.0.0.1:${config.port}`,
    `http://localhost:${config.port}`,
    'http://127.0.0.1:5173',
    'http://localhost:5173',
  ]);

  const primaryServer = http.createServer(
    createRequestHandler({
      ...sharedDeps,
      getLanState: () => lanController.getState(),
      setLanEnabled: (enabled) => (enabled ? lanController.start() : lanController.stop()),
      accessMode: 'local',
      allowedOrigins: localAllowedOrigins,
    }),
  );

  // Restore LAN listener only if the owner previously left Phone connection turned on.
  if (phoneAccessRepository.getSettings().enabled) {
    await lanController.start();
  }

  // Check expired preview links and 14-day no-response proposals on startup and every hour.
  const runHourlyMaintenance = () => {
    void prototypeService.checkExpiredLinks().catch((error) => {
      const message = error instanceof Error ? error.message : 'Preview expiry check failed.';
      console.error(`[prototypes] ${message}`);
    });
    try {
      proposalService.checkNoResponseAndAutoArchive();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Proposal archive check failed.';
      console.error(`[proposals] ${message}`);
    }
  };
  runHourlyMaintenance();
  const expiryTimer = setInterval(runHourlyMaintenance, 60 * 60 * 1000);
  expiryTimer.unref();

  primaryServer.listen(config.port, config.host, () => {
    const lanState = lanController.getState();
    const lanNote = lanState.running ? ` | LAN: ${lanState.urls.join(', ')}` : ' | LAN: off';
    console.log(
      `Groot server listening at http://${config.host}:${config.port}${lanNote} (schema v${migrations.currentVersion}, db: ${config.dbPath})`,
    );
  });

  const shutdown = () => {
    clearInterval(expiryTimer);
    void lanController.stop().finally(() => {
      primaryServer.close(() => {
        db.close();
        process.exit(0);
      });
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
