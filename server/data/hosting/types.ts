export class HostingError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 502) {
    super(message);
    this.name = 'HostingError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface HostingProvider {
  readonly id: string;
  readonly label: string;
  isConfigured(): boolean;
  publishStaticSite(input: {
    siteName: string;
    zipBuffer: Buffer;
  }): Promise<{ siteId: string; url: string }>;
  deleteSite(siteId: string): Promise<void>;
}
