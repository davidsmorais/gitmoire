import { useEffect, useState } from 'react';
import { subscribeWindowMaximized } from '@/core/ipc';
import { shouldApplyMaximized } from '@/shared/windowMaximized';

export function useWindowMaximized(enabled: boolean) {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void subscribeWindowMaximized((value) => {
      const next = shouldApplyMaximized(cancelled, value);
      if (next !== null) setMaximized(next);
    }).then((stop) => {
      if (cancelled) {
        stop();
        return;
      }
      unlisten = stop;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [enabled]);
  return maximized;
}