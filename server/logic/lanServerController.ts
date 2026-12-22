import http, { type RequestListener } from 'node:http';
import { listPrivateLanInterfaces } from './phoneAuth.ts';

export interface RemoteTransportState {
  running: boolean;
  addresses: string[];
  urls: string[];
  error: string | null;
}

// Local Wi-Fi LAN listener kept separate from loopback so future online relays can plug in alongside it.
export class LanServerController {
  private readonly port: number;
  private readonly createHandler: (allowedOrigins: Set<string>) => RequestListener;
  private servers: http.Server[] = [];
  private state: RemoteTransportState = {
    running: false,
    addresses: [],
    urls: [],
    error: null,
  };

  constructor(deps: {
    port: number;
    createHandler: (allowedOrigins: Set<string>) => RequestListener;
  }) {
    this.port = deps.port;
    this.createHandler = deps.createHandler;
  }

  getState(): RemoteTransportState {
    return {
      running: this.state.running,
      addresses: [...this.state.addresses],
      urls: [...this.state.urls],
      error: this.state.error,
    };
  }

  async start(): Promise<RemoteTransportState> {
    if (this.servers.length > 0) {
      return this.getState();
    }

    const interfaces = listPrivateLanInterfaces();
    if (interfaces.length === 0) {
      this.state = {
        running: false,
        addresses: [],
        urls: [],
        error: 'No private Wi-Fi or local network IPv4 address was detected on this laptop.',
      };
      return this.getState();
    }

    const primary = interfaces[0];
    const urls = [`http://${primary.address}:${this.port}`];
    const allowedOrigins = new Set<string>(urls);
    const handler = this.createHandler(allowedOrigins);

    const server = http.createServer(handler);
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(this.port, primary.address, () => {
          server.removeListener('error', reject);
          resolve();
        });
      });
      this.servers.push(server);
      this.state = {
        running: true,
        addresses: [primary.address],
        urls,
        error: null,
      };
    } catch (error) {
      this.state = {
        running: false,
        addresses: [],
        urls: [],
        error:
          error instanceof Error
            ? `Could not open local network port ${this.port} on ${primary.address}: ${error.message}`
            : 'Could not start local network listener.',
      };
    }

    return this.getState();
  }

  async stop(): Promise<RemoteTransportState> {
    const active = this.servers;
    this.servers = [];
    for (const server of active) {
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
    this.state = {
      running: false,
      addresses: [],
      urls: [],
      error: null,
    };
    return this.getState();
  }
}
