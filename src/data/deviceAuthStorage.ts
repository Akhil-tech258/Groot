const DEVICE_TOKEN_KEY = 'groot.deviceToken';
const DEVICE_NAME_KEY = 'groot.deviceName';

export type UnauthorizedListener = (message: string) => void;

const unauthorizedListeners = new Set<UnauthorizedListener>();

export function readDeviceToken(): string | null {
  try {
    const value = window.localStorage.getItem(DEVICE_TOKEN_KEY);
    return value && value.trim().length > 0 ? value.trim() : null;
  } catch {
    return null;
  }
}

export function writeDeviceToken(token: string, deviceName?: string): void {
  try {
    window.localStorage.setItem(DEVICE_TOKEN_KEY, token);
    if (deviceName) {
      window.localStorage.setItem(DEVICE_NAME_KEY, deviceName);
    }
  } catch {
    // Ignore storage failures in restricted browsing modes.
  }
}

export function clearDeviceToken(): void {
  try {
    window.localStorage.removeItem(DEVICE_TOKEN_KEY);
    window.localStorage.removeItem(DEVICE_NAME_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function onDeviceUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export function notifyDeviceUnauthorized(message: string): void {
  clearDeviceToken();
  for (const listener of unauthorizedListeners) {
    listener(message);
  }
}
