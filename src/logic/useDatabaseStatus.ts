import { useEffect, useState } from 'react';
import { fetchDatabaseHealth } from '../data/apiClient';
import type { DatabaseConnectionState } from '../data/types';

export function useDatabaseStatus(): DatabaseConnectionState {
  const [status, setStatus] = useState<DatabaseConnectionState>({ state: 'connecting' });

  useEffect(() => {
    const controller = new AbortController();
    fetchDatabaseHealth(controller.signal)
      .then((health) => {
        setStatus({ state: 'ready', health });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        const message = error instanceof Error ? error.message : 'Unable to reach local server';
        setStatus({ state: 'error', message });
      });

    return () => {
      controller.abort();
    };
  }, []);

  return status;
}
