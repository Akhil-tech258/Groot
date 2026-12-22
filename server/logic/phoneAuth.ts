import crypto from 'node:crypto';
import os from 'node:os';

export function hashSecret(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generatePairingCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function generateDeviceToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) {
    return null;
  }
  const match = /^Bearer\s+([A-Za-z0-9\-_]+)$/.exec(authorizationHeader.trim());
  return match ? match[1] : null;
}

export function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

export interface LanInterfaceInfo {
  name: string;
  address: string;
  priority: number;
}

// Lists private RFC1918 IPv4 interfaces, favoring Wi-Fi / LAN adapters over virtual bridges.
export function listPrivateLanInterfaces(): LanInterfaceInfo[] {
  const raw = os.networkInterfaces();
  const candidates: LanInterfaceInfo[] = [];

  for (const [name, entries] of Object.entries(raw)) {
    if (!entries) continue;
    const lowerName = name.toLowerCase();
    const isLikelyVirtual =
      lowerName.includes('vethernet') ||
      lowerName.includes('wsl') ||
      lowerName.includes('hyper-v') ||
      lowerName.includes('virtualbox') ||
      lowerName.includes('vmware') ||
      lowerName.includes('docker');
    const isWifi = lowerName.includes('wi-fi') || lowerName.includes('wifi') || lowerName.includes('wlan');

    for (const entry of entries) {
      const family = entry.family as string | number;
      if ((family !== 'IPv4' && family !== 4) || entry.internal) {
        continue;
      }
      if (!isPrivateIpv4(entry.address)) {
        continue;
      }
      let priority = 2;
      if (isWifi) priority = 0;
      else if (!isLikelyVirtual && entry.address.startsWith('192.168.')) priority = 1;
      else if (isLikelyVirtual) priority = 4;

      candidates.push({
        name,
        address: entry.address,
        priority,
      });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority || a.address.localeCompare(b.address));

  const seen = new Set<string>();
  return candidates.filter((item) => {
    if (seen.has(item.address)) return false;
    seen.add(item.address);
    return true;
  });
}

// Strictly validates request Origin / Sec-Fetch-Site against expected local or LAN origins.
export function isRequestOriginAllowed(input: {
  origin: string | undefined;
  secFetchSite: string | undefined;
  allowedOrigins: Set<string>;
}): boolean {
  if (input.secFetchSite && input.secFetchSite.toLowerCase() === 'cross-site') {
    return false;
  }
  if (!input.origin) {
    return true;
  }
  try {
    const parsed = new URL(input.origin);
    return input.allowedOrigins.has(parsed.origin);
  } catch {
    return false;
  }
}
