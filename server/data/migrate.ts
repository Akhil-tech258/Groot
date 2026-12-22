import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export interface MigrationSummary {
  appliedVersions: number[];
  newlyAppliedVersions: number[];
  currentVersion: number;
}

interface MigrationFile {
  version: number;
  name: string;
  filePath: string;
  sql: string;
  checksum: string;
}

const MIGRATION_PATTERN = /^(\d+)_([a-z0-9_]+)\.sql$/;

function hashSql(sql: string): string {
  return crypto.createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

function loadMigrationFiles(migrationsDir: string): MigrationFile[] {
  const entries = fs.readdirSync(migrationsDir, { withFileTypes: true });
  const files: MigrationFile[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.sql')) {
      continue;
    }
    const match = MIGRATION_PATTERN.exec(entry.name);
    if (!match) {
      throw new Error(`Invalid migration filename: ${entry.name}. Expected NNN_name.sql.`);
    }
    const version = Number(match[1]);
    const name = match[2];
    const filePath = path.join(migrationsDir, entry.name);
    const sql = fs.readFileSync(filePath, 'utf8');
    files.push({
      version,
      name,
      filePath,
      sql,
      checksum: hashSql(sql),
    });
  }

  files.sort((a, b) => a.version - b.version);

  const seenVersions = new Set<number>();
  for (const file of files) {
    if (seenVersions.has(file.version)) {
      throw new Error(`Duplicate migration version detected: ${file.version}`);
    }
    seenVersions.add(file.version);
  }

  return files;
}

export function runMigrations(db: DatabaseSync, migrationsDir: string): MigrationSummary {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  const appliedRows = db
    .prepare('SELECT version, name, checksum FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number; name: string; checksum: string }>;

  const appliedByVersion = new Map(appliedRows.map((row) => [row.version, row]));
  const files = loadMigrationFiles(migrationsDir);
  const newlyAppliedVersions: number[] = [];

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?)',
  );

  for (const file of files) {
    const existing = appliedByVersion.get(file.version);
    if (existing) {
      if (existing.checksum !== file.checksum) {
        throw new Error(
          `Migration ${file.version}_${file.name} checksum mismatch. Applied migrations must not be edited; add a new migration file instead.`,
        );
      }
      continue;
    }

    // Disable FK enforcement outside the transaction so SQLite table-rebuild migrations run safely.
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(file.sql);
      const fkIssues = db.prepare('PRAGMA foreign_key_check;').all() as Array<unknown>;
      if (fkIssues.length > 0) {
        throw new Error(
          `Migration ${file.version}_${file.name} left ${fkIssues.length} foreign key violation(s).`,
        );
      }
      insertMigration.run(file.version, file.name, file.checksum);
      db.exec('COMMIT;');
      newlyAppliedVersions.push(file.version);
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const finalRows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number }>;
  const appliedVersions = finalRows.map((row) => row.version);

  return {
    appliedVersions,
    newlyAppliedVersions,
    currentVersion: appliedVersions.length > 0 ? appliedVersions[appliedVersions.length - 1] : 0,
  };
}
