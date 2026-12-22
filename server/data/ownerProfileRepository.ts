import type { DatabaseSync } from 'node:sqlite';
import { isCurrencyCode, type CurrencyCode } from '../logic/proposalMoney.ts';

export interface OwnerProfile {
  ownerName: string;
  businessName: string;
  phone: string;
  email: string;
  defaultCurrency: CurrencyCode;
  updatedAt: string;
}

export class OwnerProfileRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  get(): OwnerProfile {
    const row = this.db
      .prepare('SELECT owner_name, business_name, phone, email, default_currency, updated_at FROM owner_profile WHERE id = 1')
      .get() as
      | {
          owner_name: string;
          business_name: string;
          phone: string;
          email: string;
          default_currency: CurrencyCode;
          updated_at: string;
        }
      | undefined;

    if (!row) {
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO owner_profile (id, owner_name, business_name, phone, email, default_currency, updated_at)
           VALUES (1, '', '', '', '', 'INR', ?)`,
        )
        .run(now);
      return {
        ownerName: '',
        businessName: '',
        phone: '',
        email: '',
        defaultCurrency: 'INR',
        updatedAt: now,
      };
    }

    return {
      ownerName: row.owner_name,
      businessName: row.business_name,
      phone: row.phone,
      email: row.email,
      defaultCurrency: isCurrencyCode(row.default_currency) ? row.default_currency : 'INR',
      updatedAt: row.updated_at,
    };
  }

  update(patch: {
    ownerName?: string;
    businessName?: string;
    phone?: string;
    email?: string;
    defaultCurrency?: CurrencyCode;
  }): OwnerProfile {
    const current = this.get();
    const nextCurrency =
      patch.defaultCurrency !== undefined ? patch.defaultCurrency : current.defaultCurrency;
    if (!isCurrencyCode(nextCurrency)) {
      throw new Error('Choose a supported currency (INR, USD, EUR, or GBP).');
    }

    const next: OwnerProfile = {
      ownerName: (patch.ownerName ?? current.ownerName).trim().slice(0, 120),
      businessName: (patch.businessName ?? current.businessName).trim().slice(0, 160),
      phone: (patch.phone ?? current.phone).trim().slice(0, 60),
      email: (patch.email ?? current.email).trim().slice(0, 160),
      defaultCurrency: nextCurrency,
      updatedAt: new Date().toISOString(),
    };

    this.db
      .prepare(
        `INSERT INTO owner_profile (id, owner_name, business_name, phone, email, default_currency, updated_at)
         VALUES (1, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           owner_name = excluded.owner_name,
           business_name = excluded.business_name,
           phone = excluded.phone,
           email = excluded.email,
           default_currency = excluded.default_currency,
           updated_at = excluded.updated_at`,
      )
      .run(
        next.ownerName,
        next.businessName,
        next.phone,
        next.email,
        next.defaultCurrency,
        next.updatedAt,
      );

    return next;
  }
}
