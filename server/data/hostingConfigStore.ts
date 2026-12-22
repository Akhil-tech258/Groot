import fs from 'node:fs';
import path from 'node:path';

interface StoredHostingConfig {
  netlifyAccessToken?: string;
  updatedAt?: string;
}

export interface PublicHostingStatus {
  provider: 'netlify';
  configured: boolean;
  tokenLastFour: string | null;
  updatedAt: string | null;
}

// Strips secrets from any log or error text so tokens never leak into DB, logs, or responses.
export function redactSecret(text: string, secret: string | null | undefined): string {
  if (!secret || secret.length < 4) {
    return text;
  }
  return text.split(secret).join('[redacted]');
}

// Stores hosting credentials strictly in a local gitignored JSON file, never in SQLite.
export class HostingConfigStore {
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  private readRaw(): StoredHostingConfig {
    if (!fs.existsSync(this.filePath)) {
      return {};
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {};
      }
      return parsed as StoredHostingConfig;
    } catch {
      return {};
    }
  }

  getNetlifyToken(): string | null {
    const raw = this.readRaw().netlifyAccessToken;
    if (typeof raw !== 'string') {
      return null;
    }
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  getPublicStatus(): PublicHostingStatus {
    const raw = this.readRaw();
    const token = typeof raw.netlifyAccessToken === 'string' ? raw.netlifyAccessToken.trim() : '';
    return {
      provider: 'netlify',
      configured: token.length > 0,
      tokenLastFour: token.length >= 4 ? token.slice(-4) : token.length > 0 ? '****' : null,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    };
  }

  setNetlifyToken(rawToken: string): PublicHostingStatus {
    const token = rawToken.trim();
    if (token.length < 12) {
      throw new Error('Enter a valid Netlify personal access token.');
    }
    const next: StoredHostingConfig = {
      netlifyAccessToken: token,
      updatedAt: new Date().toISOString(),
    };
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, `${JSON.stringify(next, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    return this.getPublicStatus();
  }

  clearNetlifyToken(): PublicHostingStatus {
    if (fs.existsSync(this.filePath)) {
      fs.unlinkSync(this.filePath);
    }
    return this.getPublicStatus();
  }
}
