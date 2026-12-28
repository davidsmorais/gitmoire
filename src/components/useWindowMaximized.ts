import { useEffect, useState } from 'react';
import { subscribeWindowMaximized } from '@/core/ipc';

export const useWindowMaximized = (enabled: boolean) => {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      const stop = await subscribeWindowMaximized((v) => {
        if (!cancelled) setMaximized(v);
      });
      if (cancelled) {
        stop();
        return;
      }
      unlisten = stop;
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [enabled]);
  return maximized;
};
