import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  generateDeviceToken,
  generatePairingCode,
  hashSecret,
  timingSafeEqualHex,
} from '../logic/phoneAuth.ts';

export const PAIRING_CODE_TTL_MS = 2 * 60 * 1000;
export const MAX_PAIRING_ATTEMPTS = 5;
export const PAIRING_LOCKOUT_MS = 5 * 60 * 1000;

export interface PhoneAccessSettings {
  enabled: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  updatedAt: string;
}

export interface PairedDeviceRecord {
  id: string;
  name: string;
  pairedAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
}

export class PairingError extends Error {
  readonly httpStatus: number;
  readonly code: string;

  constructor(code: string, message: string, httpStatus: number) {
    super(message);
    this.name = 'PairingError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export class DeviceNotFoundError extends Error {
  constructor(id: string) {
    super(`Device not found: ${id}`);
    this.name = 'DeviceNotFoundError';
  }
}

export class PhoneAccessRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  getSettings(): PhoneAccessSettings {
    const row = this.db
      .prepare(
        `SELECT enabled, failed_attempts, locked_until, updated_at
         FROM phone_access_settings
         WHERE id = 1`,
      )
      .get() as
      | {
          enabled: number;
          failed_attempts: number;
          locked_until: string | null;
          updated_at: string;
        }
      | undefined;

    if (!row) {
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO phone_access_settings (id, enabled, failed_attempts, locked_until, updated_at)
           VALUES (1, 0, 0, NULL, ?)`,
        )
        .run(now);
      return {
        enabled: false,
        failedAttempts: 0,
        lockedUntil: null,
        updatedAt: now,
      };
    }

    return {
      enabled: row.enabled === 1,
      failedAttempts: row.failed_attempts,
      lockedUntil: row.locked_until,
      updatedAt: row.updated_at,
    };
  }

  setEnabled(enabled: boolean, now = new Date()): PhoneAccessSettings {
    const nowIso = now.toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `INSERT INTO phone_access_settings (id, enabled, failed_attempts, locked_until, updated_at)
           VALUES (1, ?, 0, NULL, ?)
           ON CONFLICT(id) DO UPDATE SET
             enabled = excluded.enabled,
             failed_attempts = CASE WHEN excluded.enabled = 0 THEN 0 ELSE phone_access_settings.failed_attempts END,
             locked_until = CASE WHEN excluded.enabled = 0 THEN NULL ELSE phone_access_settings.locked_until END,
             updated_at = excluded.updated_at`,
        )
        .run(enabled ? 1 : 0, nowIso);

      if (!enabled) {
        // Turning phone connection off immediately disconnects and revokes all paired devices.
        this.db
          .prepare('UPDATE paired_devices SET revoked_at = ? WHERE revoked_at IS NULL')
          .run(nowIso);
        this.db
          .prepare('UPDATE pairing_codes SET used_at = ? WHERE used_at IS NULL')
          .run(nowIso);
      }

      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    return this.getSettings();
  }

  createPairingCode(now = new Date()): { code: string; expiresAt: string; createdAt: string } {
    const settings = this.getSettings();
    if (!settings.enabled) {
      throw new PairingError(
        'PHONE_ACCESS_OFF',
        'Turn on Phone connection before generating a pairing code.',
        409,
      );
    }

    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + PAIRING_CODE_TTL_MS).toISOString();
    const code = generatePairingCode();
    const codeHash = hashSecret(code);
    const id = crypto.randomUUID();

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      // Only one active pairing code exists at a time.
      this.db
        .prepare('UPDATE pairing_codes SET used_at = ? WHERE used_at IS NULL')
        .run(nowIso);
      this.db
        .prepare(
          `INSERT INTO pairing_codes (id, code_sha256, expires_at, used_at, created_at)
           VALUES (?, ?, ?, NULL, ?)`,
        )
        .run(id, codeHash, expiresAt, nowIso);
      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    return { code, expiresAt, createdAt: nowIso };
  }

  pairWithCode(
    rawCode: string,
    rawDeviceName: string,
    now = new Date(),
  ): { token: string; device: PairedDeviceRecord } {
    const settings = this.getSettings();
    if (!settings.enabled) {
      throw new PairingError(
        'PHONE_ACCESS_OFF',
        'Phone connection is turned off on the laptop.',
        403,
      );
    }

    if (settings.lockedUntil && Date.parse(settings.lockedUntil) > now.getTime()) {
      const minutesLeft = Math.max(
        1,
        Math.ceil((Date.parse(settings.lockedUntil) - now.getTime()) / 60_000),
      );
      throw new PairingError(
        'PAIRING_LOCKED',
        `Too many wrong codes. Pairing is locked for ${minutesLeft} minute${minutesLeft === 1 ? '' : 's'}.`,
        429,
      );
    }

    const normalizedCode = rawCode.replace(/\s+/g, '').trim();
    if (!/^\d{6}$/.test(normalizedCode)) {
      return this.recordFailedAttempt('Enter the 6-digit pairing code shown on your laptop.', now);
    }

    const candidateHash = hashSecret(normalizedCode);
    const nowIso = now.toISOString();

    const activeRow = this.db
      .prepare(
        `SELECT id, code_sha256, expires_at
         FROM pairing_codes
         WHERE used_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1`,
      )
      .get() as { id: string; code_sha256: string; expires_at: string } | undefined;

    if (!activeRow) {
      return this.recordFailedAttempt(
        'No active pairing code. Generate a new code on your laptop.',
        now,
      );
    }

    if (Date.parse(activeRow.expires_at) <= now.getTime()) {
      this.db.prepare('UPDATE pairing_codes SET used_at = ? WHERE id = ?').run(nowIso, activeRow.id);
      return this.recordFailedAttempt(
        'That pairing code expired. Generate a new code on your laptop.',
        now,
      );
    }

    if (!timingSafeEqualHex(activeRow.code_sha256, candidateHash)) {
      return this.recordFailedAttempt('Wrong pairing code.', now);
    }

    const deviceName = rawDeviceName.trim().slice(0, 60) || 'Android phone';
    const token = generateDeviceToken();
    const tokenHash = hashSecret(token);
    const deviceId = crypto.randomUUID();

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const updateResult = this.db
        .prepare('UPDATE pairing_codes SET used_at = ? WHERE id = ? AND used_at IS NULL')
        .run(nowIso, activeRow.id);
      if (Number(updateResult.changes) !== 1) {
        throw new PairingError(
          'CODE_ALREADY_USED',
          'That pairing code was already used. Generate a new code on your laptop.',
          401,
        );
      }

      this.db
        .prepare(
          `UPDATE phone_access_settings
           SET failed_attempts = 0, locked_until = NULL, updated_at = ?
           WHERE id = 1`,
        )
        .run(nowIso);

      this.db
        .prepare(
          `INSERT INTO paired_devices (id, name, token_sha256, paired_at, last_seen_at, revoked_at)
           VALUES (?, ?, ?, ?, ?, NULL)`,
        )
        .run(deviceId, deviceName, tokenHash, nowIso, nowIso);

      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    return {
      token,
      device: {
        id: deviceId,
        name: deviceName,
        pairedAt: nowIso,
        lastSeenAt: nowIso,
        revokedAt: null,
      },
    };
  }

  private recordFailedAttempt(baseMessage: string, now: Date): never {
    const nowIso = now.toISOString();
    const current = this.getSettings();
    const resetBase =
      current.lockedUntil && Date.parse(current.lockedUntil) <= now.getTime()
        ? 0
        : current.failedAttempts;
    const nextAttempts = resetBase + 1;

    if (nextAttempts >= MAX_PAIRING_ATTEMPTS) {
      const lockedUntil = new Date(now.getTime() + PAIRING_LOCKOUT_MS).toISOString();
      this.db
        .prepare(
          `UPDATE phone_access_settings
           SET failed_attempts = ?, locked_until = ?, updated_at = ?
           WHERE id = 1`,
        )
        .run(nextAttempts, lockedUntil, nowIso);
      throw new PairingError(
        'PAIRING_LOCKED',
        'Too many wrong codes. Pairing is locked for 5 minutes.',
        429,
      );
    }

    this.db
      .prepare(
        `UPDATE phone_access_settings
         SET failed_attempts = ?, locked_until = NULL, updated_at = ?
         WHERE id = 1`,
      )
      .run(nextAttempts, nowIso);

    const remaining = MAX_PAIRING_ATTEMPTS - nextAttempts;
    throw new PairingError(
      'INVALID_CODE',
      `${baseMessage} ${remaining} attempt${remaining === 1 ? '' : 's'} left before lockout.`,
      401,
    );
  }

  authenticateToken(rawToken: string | null, now = new Date()): PairedDeviceRecord | null {
    if (!rawToken) {
      return null;
    }
    const settings = this.getSettings();
    if (!settings.enabled) {
      return null;
    }
    const tokenHash = hashSecret(rawToken);
    const row = this.db
      .prepare(
        `SELECT id, name, paired_at, last_seen_at, revoked_at
         FROM paired_devices
         WHERE token_sha256 = ? AND revoked_at IS NULL`,
      )
      .get(tokenHash) as
      | {
          id: string;
          name: string;
          paired_at: string;
          last_seen_at: string | null;
          revoked_at: string | null;
        }
      | undefined;

    if (!row) {
      return null;
    }

    const nowIso = now.toISOString();
    this.db
      .prepare('UPDATE paired_devices SET last_seen_at = ? WHERE id = ?')
      .run(nowIso, row.id);

    return {
      id: row.id,
      name: row.name,
      pairedAt: row.paired_at,
      lastSeenAt: nowIso,
      revokedAt: row.revoked_at,
    };
  }

  listDevices(): PairedDeviceRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, paired_at, last_seen_at, revoked_at
         FROM paired_devices
         WHERE revoked_at IS NULL
         ORDER BY paired_at DESC`,
      )
      .all() as Array<{
      id: string;
      name: string;
      paired_at: string;
      last_seen_at: string | null;
      revoked_at: string | null;
    }>;

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      pairedAt: row.paired_at,
      lastSeenAt: row.last_seen_at,
      revokedAt: row.revoked_at,
    }));
  }

  revokeDevice(id: string, now = new Date()): void {
    const result = this.db
      .prepare('UPDATE paired_devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
      .run(now.toISOString(), id);
    if (Number(result.changes) === 0) {
      throw new DeviceNotFoundError(id);
    }
  }
}
