import type { DatabaseSync } from 'node:sqlite';
import type { FollowUpRepository } from '../data/followUpRepository.ts';
import type { LeadRepository } from '../data/leadRepository.ts';
import type { OutreachService } from './outreachService.ts';

export interface DashboardSummary {
  leadsCount: number;
  noWebsiteCount: number;
  notVerifiedCount: number;
  sentToday: number;
  dailySendLimit: number;
  repliesCount: number;
  interestedCount: number;
  followUpsDueCount: number;
  overdueCount: number;
  callsDueCount: number;
}

export function getDashboardSummary(deps: {
  db: DatabaseSync;
  leads: LeadRepository;
  followUps: FollowUpRepository;
  outreach: OutreachService;
  todayKey: string;
  dayBounds?: { startIso: string; endIso: string };
}): DashboardSummary {
  const leadSummary = deps.leads.countSummary();
  const daily = deps.outreach.getDailySendStatus(deps.dayBounds);
  const board = deps.followUps.listBoard(deps.todayKey);

  const repliesRow = deps.db
    .prepare('SELECT COUNT(*) AS count FROM lead_replies')
    .get() as { count: number };
  const interestedRow = deps.db
    .prepare(`SELECT COUNT(*) AS count FROM leads WHERE excluded = 0 AND stage = 'interested'`)
    .get() as { count: number };

  const callsDueCount = board.calls.filter((item) => item.dueAt <= deps.todayKey).length;

  return {
    leadsCount: leadSummary.total,
    noWebsiteCount: leadSummary.noWebsite,
    notVerifiedCount: leadSummary.notVerified,
    sentToday: daily.sentToday,
    dailySendLimit: daily.dailySendLimit,
    repliesCount: repliesRow.count,
    interestedCount: interestedRow.count,
    followUpsDueCount: board.overdue.length + board.dueToday.length,
    overdueCount: board.overdue.length,
    callsDueCount,
  };
}
