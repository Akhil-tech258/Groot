import { redactSecret, type HostingConfigStore } from '../hostingConfigStore.ts';
import { HostingError, type HostingProvider } from './types.ts';

export interface NetlifyProviderOptions {
  apiBaseUrl?: string;
  configStore: HostingConfigStore;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const DEFAULT_NETLIFY_API_BASE = 'https://api.netlify.com/api/v1';

function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

export class NetlifyHostingProvider implements HostingProvider {
  readonly id = 'netlify';
  readonly label = 'Netlify';

  private readonly apiBaseUrl: string;
  private readonly configStore: HostingConfigStore;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: NetlifyProviderOptions) {
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_NETLIFY_API_BASE).replace(/\/$/, '');
    this.configStore = options.configStore;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 25_000;
  }

  isConfigured(): boolean {
    return this.configStore.getNetlifyToken() !== null;
  }

  private requireToken(): string {
    const token = this.configStore.getNetlifyToken();
    if (!token) {
      throw new HostingError(
        'HOSTING_NOT_CONFIGURED',
        'Add your Netlify personal access token in Settings before publishing. You can still export a .zip file right now.',
        409,
      );
    }
    return token;
  }

  private async request(url: string, init: RequestInit, token: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      return await this.fetchImpl(url, {
        ...init,
        headers,
        signal: controller.signal,
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw new HostingError(
          'NETLIFY_TIMEOUT',
          'Netlify took too long to respond. Try again or export the .zip file to deploy by hand.',
          504,
        );
      }
      const message = error instanceof Error ? redactSecret(error.message, token) : 'Network failure';
      throw new HostingError(
        'NETLIFY_UNREACHABLE',
        `Could not reach Netlify (${message}). Export the .zip file to deploy by hand.`,
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private throwForStatus(status: number, actionLabel: string): never {
    if (status === 401) {
      throw new HostingError(
        'NETLIFY_UNAUTHORIZED',
        'Netlify rejected your personal access token. Check it in Settings and try again.',
        401,
      );
    }
    if (status === 402 || status === 403) {
      throw new HostingError(
        'NETLIFY_FORBIDDEN',
        `Netlify blocked ${actionLabel} (status ${status}). Check your free-plan credit limit or token scope, or export the .zip file instead.`,
        403,
      );
    }
    if (status === 429) {
      throw new HostingError(
        'NETLIFY_RATE_LIMITED',
        'Netlify asked us to slow down. Wait a moment and try again.',
        429,
      );
    }
    throw new HostingError(
      'NETLIFY_ERROR',
      `Netlify returned status ${status} during ${actionLabel}. You can export the .zip file to deploy by hand.`,
      502,
    );
  }

  async publishStaticSite(input: {
    siteName: string;
    zipBuffer: Buffer;
  }): Promise<{ siteId: string; url: string }> {
    const token = this.requireToken();

    // 1. Create a new empty site with an unguessable random subdomain.
    const createRes = await this.request(
      `${this.apiBaseUrl}/sites`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ name: input.siteName }),
      },
      token,
    );
    if (!createRes.ok) {
      this.throwForStatus(createRes.status, 'site creation');
    }

    const site = (await createRes.json()) as {
      id?: string;
      ssl_url?: string;
      url?: string;
    };
    if (!site.id) {
      throw new HostingError('NETLIFY_INVALID_RESPONSE', 'Netlify did not return a site ID.');
    }

    // 2. Deploy the static zip bundle via POST /api/v1/sites/{site_id}/deploys.
    try {
      const deployRes = await this.request(
        `${this.apiBaseUrl}/sites/${encodeURIComponent(site.id)}/deploys`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/zip',
            Accept: 'application/json',
          },
          body: new Uint8Array(input.zipBuffer),
        },
        token,
      );
      if (!deployRes.ok) {
        this.throwForStatus(deployRes.status, 'site deployment');
      }
      const deployData = (await deployRes.json()) as {
        ssl_url?: string;
        deploy_ssl_url?: string;
        url?: string;
      };
      const url =
        deployData.ssl_url ||
        site.ssl_url ||
        deployData.url ||
        site.url ||
        `https://${input.siteName}.netlify.app`;

      return { siteId: site.id, url };
    } catch (error) {
      // Best-effort cleanup so failed deploys do not leave empty sites behind.
      try {
        await this.request(
          `${this.apiBaseUrl}/sites/${encodeURIComponent(site.id)}`,
          { method: 'DELETE' },
          token,
        );
      } catch {
        // Ignore cleanup failure; report the original deploy error.
      }
      throw error;
    }
  }

  async deleteSite(siteId: string): Promise<void> {
    const token = this.requireToken();
    const res = await this.request(
      `${this.apiBaseUrl}/sites/${encodeURIComponent(siteId)}`,
      { method: 'DELETE' },
      token,
    );
    if (res.status === 204 || res.status === 200 || res.status === 404) {
      return;
    }
    this.throwForStatus(res.status, 'site deletion');
  }
}
