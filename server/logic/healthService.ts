import type { DatabaseSync } from 'node:sqlite';
import { listUserTables } from '../data/database.ts';
import type { MigrationSummary } from '../data/migrate.ts';

export interface HealthSnapshot {
  status: 'ok';
  database: 'ready';
  schemaVersion: number;
  migrationsApplied: number;
  tables: string[];
  approvalRequiredForSend: true;
}

const DOMAIN_TABLES = new Set([
  'leads',
  'messages',
  'follow_ups',
  'proposals',
  'templates',
]);

export function getHealthSnapshot(db: DatabaseSync, migrations: MigrationSummary): HealthSnapshot {
  const allTables = listUserTables(db);
  const tables = allTables.filter((name) => DOMAIN_TABLES.has(name));

  return {
    status: 'ok',
    database: 'ready',
    schemaVersion: migrations.currentVersion,
    migrationsApplied: migrations.appliedVersions.length,
    tables,
    approvalRequiredForSend: true,
  };
}
