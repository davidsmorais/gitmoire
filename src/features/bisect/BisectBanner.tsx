import { useCallback } from 'react';
import { toast } from 'sonner';
import { Check, Copy, Crosshair, RotateCcw, SkipForward, X } from 'lucide-react';
import { Badge, Button, Hint } from '@darkmagicstudios/design-system';
import { failToast } from '@/shared/copy';
import { useBisect } from './store';

const shortOf = (oid: string) => oid.slice(0, 7);

export function BisectBanner({ path }: { path: string }) {
  const bisect = useBisect((s) => s.bisect);
  const loading = useBisect((s) => s.loading);
  const pendingBad = useBisect((s) => s.pendingBad);

  const run = useCallback(
    async (label: string, op: () => Promise<unknown>) => {
      try {
        await op();
        toast.success(`${label} done`);
      } catch (error) {
        failToast(label, error);
      }
    },
    [],
  );

  if (!bisect?.active && !pendingBad) return null;
  const state = useBisect.getState();

  if (bisect?.active && bisect.resultOid) {
    const result = bisect.resultOid;
    return (
      <div
        className="flex shrink-0 items-center gap-2 border-b border-danger/30 bg-danger/10 px-3 py-1.5 text-xs text-danger"
        role="status"
        aria-label={`Bisect finished — first bad commit ${shortOf(result)}`}
      >
        <Badge tone="danger" className="shrink-0">
          First bad
        </Badge>
        <button
          type="button"
          className="min-w-0 flex-1 truncate text-left font-mono underline underline-offset-2"
          title="Jump to the first bad commit"
          onClick={() =>
            void import('@/features/graph/store').then(({ useGraph }) =>
              useGraph.getState().revealCommit(path, result),
            )
          }
        >
          {shortOf(result)}
        </button>
        <Hint label="Jump to the first bad commit">
          <Button
            variant="ghost"
            size="icon-sm"
            className="h-6 w-6"
            aria-label="Jump to the first bad commit"
            onClick={() =>
              void import('@/features/graph/store').then(({ useGraph }) =>
                useGraph.getState().revealCommit(path, result),
              )
            }
          >
            <Crosshair className="size-3.5" />
          </Button>
        </Hint>
        <Hint label="Copy commit hash">
          <Button
            variant="ghost"
            size="icon-sm"
            className="h-6 w-6"
            aria-label="Copy commit hash"
            onClick={() => {
              void navigator.clipboard.writeText(result);
              toast.success('Commit hash copied');
            }}
          >
            <Copy className="size-3.5" />
          </Button>
        </Hint>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 text-xs"
          disabled={loading}
          onClick={() => void run('Reset bisect', () => state.reset(path))}
        >
          <RotateCcw className="size-3.5" />
          Reset bisect
        </Button>
      </div>
    );
  }

  return (
    <div
      className="flex shrink-0 items-center gap-2 border-b border-warning/30 bg-warning/10 px-3 py-1.5 text-xs text-warning"
      role="status"
      aria-label={
        bisect?.active
          ? `Bisect in progress — ${bisect.stepsDone} ${bisect.stepsDone === 1 ? 'step' : 'steps'}`
          : 'Bisect armed — pick a known-good commit'
      }
    >
      <Badge tone="info" className="shrink-0 border-warning/30 bg-warning/15 text-warning">
        Bisect
      </Badge>
      <span className="min-w-0 flex-1 truncate">
        {bisect?.active ? (
          <>
            Bisect in progress — {bisect.stepsDone} {bisect.stepsDone === 1 ? 'step' : 'steps'}
            {bisect.currentOid ? (
              <>
                {' · testing '}
                <span className="font-mono">{shortOf(bisect.currentOid)}</span>
              </>
            ) : null}
          </>
        ) : (
          <>
            Bad marked at <span className="font-mono">{pendingBad ? shortOf(pendingBad) : ''}</span>
            {' — right-click a known-good commit and mark it good'}
          </>
        )}
      </span>
      {bisect?.active && (
        <>
          <Hint label="The current commit works">
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-xs"
              disabled={loading}
              onClick={() => void run('Mark good', () => state.mark(path, 'good'))}
            >
              <Check className="size-3.5" />
              Good
            </Button>
          </Hint>
          <Hint label="The current commit is broken">
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-xs"
              disabled={loading}
              onClick={() => void run('Mark bad', () => state.mark(path, 'bad'))}
            >
              <X className="size-3.5" />
              Bad
            </Button>
          </Hint>
          <Hint label="Skip the current commit">
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-xs"
              disabled={loading}
              onClick={() => void run('Skip commit', () => state.mark(path, 'skip'))}
            >
              <SkipForward className="size-3.5" />
              Skip
            </Button>
          </Hint>
        </>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="h-6 text-xs"
        disabled={loading}
        onClick={() => void run('Reset bisect', () => state.reset(path))}
      >
        <RotateCcw className="size-3.5" />
        Reset
      </Button>
    </div>
  );
}
