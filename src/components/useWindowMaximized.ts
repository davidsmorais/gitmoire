import { useEffect, useState } from 'react';
import { subscribeWindowMaximized } from '@/core/ipc';
import { runWindowMaximizedSubscription } from '@/components/windowMaximizedSubscribe';

export const useWindowMaximized = (enabled: boolean) => {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void runWindowMaximizedSubscription(
      setMaximized,
      () => cancelled,
      subscribeWindowMaximized,
    ).then((stop) => {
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
};