import { useEffect, useState } from 'react';
import { fetchDatabaseHealth } from '../data/apiClient';

export interface LiveConnectionState {
  reachable: boolean;
  schemaVersion: number | null;
  tick: number;
}

// Lightweight polling for live desktop/phone sync and clear laptop-unreachable status.
export function useLiveSync(enabled: boolean, intervalMs = 4000): LiveConnectionState {
  const [reachable, setReachable] = useState(true);
  const [schemaVersion, setSchemaVersion] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let cancelled = false;
    const ping = async () => {
      if (document.visibilityState === 'hidden') {
        return;
      }
      try {
        const health = await fetchDatabaseHealth();
        if (cancelled) return;
        setReachable(true);
        setSchemaVersion(health.schemaVersion);
        setTick((prev) => prev + 1);
      } catch {
        if (cancelled) return;
        setReachable(false);
      }
    };

    void ping();
    const timer = setInterval(() => {
      void ping();
    }, intervalMs);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void ping();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enabled, intervalMs]);

  return { reachable, schemaVersion, tick };
}
