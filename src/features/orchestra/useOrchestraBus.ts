import { useEffect } from 'react';
import { ipc, listen } from '@/core/ipc';
import { handleOrchestraMessage } from './engine';
import type { OrchestraMessage } from './types';

/** Subscribes to the orchestration log tailed by the Rust side. Mount once, app-wide. */
export function useOrchestraBus(): void {
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen('orchestra-message', (payload) => {
      handleOrchestraMessage(payload as OrchestraMessage);
    })
      .then(async (fn) => {
        if (cancelled) {
          fn();
          return;
        }
        unlisten = fn;
        const backlog = await ipc.orchestraDrain();
        if (!cancelled) backlog.forEach(handleOrchestraMessage);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
}
