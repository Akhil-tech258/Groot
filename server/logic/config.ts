import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ServerConfig {
  rootDir: string;
  host: string;
  port: number;
  dbPath: string;
  migrationsDir: string;
  staticDir: string;
  prototypesDir: string;
  proposalsDir: string;
  hostingConfigPath: string;
}

const serverLogicDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(serverLogicDir, '..', '..');

export function loadConfig(): ServerConfig {
  const port = Number(process.env.GROOT_PORT ?? 4321);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid GROOT_PORT value: ${process.env.GROOT_PORT}`);
  }

  return {
    rootDir,
    // Bind strictly to loopback so Groot stays local and private by default.
    host: process.env.GROOT_HOST ?? '127.0.0.1',
    port,
    dbPath: process.env.GROOT_DB_PATH ?? path.join(rootDir, 'data', 'groot.db'),
    migrationsDir: path.join(rootDir, 'server', 'data', 'migrations'),
    staticDir: path.join(rootDir, 'dist'),
    prototypesDir: process.env.GROOT_PROTOTYPES_DIR ?? path.join(rootDir, 'prototypes'),
    proposalsDir: process.env.GROOT_PROPOSALS_DIR ?? path.join(rootDir, 'proposals'),
    hostingConfigPath:
      process.env.GROOT_HOSTING_CONFIG_PATH ?? path.join(rootDir, 'data', 'hosting.config.json'),
  };
}
