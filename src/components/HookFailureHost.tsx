import { useEffect, useState } from 'react';
import { listen } from '@/core/ipc';
import { HookFailedDialog } from './HookFailedDialog';

export function HookFailureHost() {
  const [failures, setFailures] = useState<{ output: string; operation: 'push' | 'post-operation' }[]>([]);

  useEffect(() => {
    const onPush = (event: Event) => {
      setFailures((current) => [...current, { output: (event as CustomEvent<string>).detail, operation: 'push' }]);
    };
    let disposed = false;
    const unlisten = listen('git-hook-failed', (output) => {
      if (!disposed) setFailures((current) => [...current, { output: String(output), operation: 'post-operation' }]);
    });
    window.addEventListener('git-pre-push-failed', onPush);
    return () => {
      disposed = true;
      window.removeEventListener('git-pre-push-failed', onPush);
      void unlisten.then((stop) => stop());
    };
  }, []);

  const failure = failures[0];
  return <HookFailedDialog open={!!failure} output={failure?.output ?? ''} operation={failure?.operation ?? 'push'} onClose={() => setFailures((current) => current.slice(1))} />;
}
