import type { DatabaseSync } from 'node:sqlite';
import { sanitizeCountryCode } from '../logic/phoneNormalizer.ts';

export interface LeadFinderSettings {
  defaultCountryCode: string;
  googleMapsEnabled: boolean;
  googleMapsHeadless: boolean;
  updatedAt: string;
}

export class LeadFinderSettingsRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  get(): LeadFinderSettings {
    const row = this.db
      .prepare(
        `SELECT default_country_code, google_maps_enabled, google_maps_headless, updated_at
         FROM lead_finder_settings
         WHERE id = 1`,
      )
      .get() as
      | {
          default_country_code: string;
          google_maps_enabled: number;
          google_maps_headless: number;
          updated_at: string;
        }
      | undefined;

    if (!row) {
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO lead_finder_settings (id, default_country_code, google_maps_enabled, google_maps_headless, updated_at)
           VALUES (1, '91', 0, 0, ?)`,
        )
        .run(now);
      return {
        defaultCountryCode: '91',
        googleMapsEnabled: false,
        googleMapsHeadless: false,
        updatedAt: now,
      };
    }

    return {
      defaultCountryCode: sanitizeCountryCode(row.default_country_code),
      googleMapsEnabled: row.google_maps_enabled === 1,
      googleMapsHeadless: row.google_maps_headless === 1,
      updatedAt: row.updated_at,
    };
  }

  update(patch: {
    defaultCountryCode?: string;
    googleMapsEnabled?: boolean;
    googleMapsHeadless?: boolean;
  }): LeadFinderSettings {
    const current = this.get();
    let nextCountryCode = current.defaultCountryCode;
    if (patch.defaultCountryCode !== undefined) {
      const digits = patch.defaultCountryCode.replace(/\D/g, '').replace(/^0+/, '');
      if (digits.length < 1 || digits.length > 4) {
        throw new Error('Default country code must be 1 to 4 digits (for example 91).');
      }
      nextCountryCode = digits;
    }

    const next: LeadFinderSettings = {
      defaultCountryCode: nextCountryCode,
      googleMapsEnabled: patch.googleMapsEnabled ?? current.googleMapsEnabled,
      googleMapsHeadless: patch.googleMapsHeadless ?? current.googleMapsHeadless,
      updatedAt: new Date().toISOString(),
    };

    this.db
      .prepare(
        `INSERT INTO lead_finder_settings (id, default_country_code, google_maps_enabled, google_maps_headless, updated_at)
         VALUES (1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           default_country_code = excluded.default_country_code,
           google_maps_enabled = excluded.google_maps_enabled,
           google_maps_headless = excluded.google_maps_headless,
           updated_at = excluded.updated_at`,
      )
      .run(
        next.defaultCountryCode,
        next.googleMapsEnabled ? 1 : 0,
        next.googleMapsHeadless ? 1 : 0,
        next.updatedAt,
      );

    return next;
  }
}
