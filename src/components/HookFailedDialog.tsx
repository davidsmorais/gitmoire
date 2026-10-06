import { RotateCcw, ShieldOff } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@darkmagicstudios/design-system';

export function HookFailedDialog({
  open,
  output,
  onRetry,
  onSkip,
  onClose,
}: {
  open: boolean;
  output: string;
  onRetry: () => void;
  onSkip: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg" data-hook-failed>
        <DialogHeader>
          <DialogTitle>A git hook stopped the commit</DialogTitle>
          <DialogDescription>
            A hook rejected this commit. Review its output, then retry or skip hooks for this commit.
          </DialogDescription>
        </DialogHeader>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-surface-raised p-3 font-mono text-xs text-foreground">
          {output}
        </pre>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="flex items-start gap-3 rounded-md border border-border bg-surface px-3 py-2.5 text-left transition-colors hover:border-primary/60 hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            onClick={onRetry}
            autoFocus
          >
            <RotateCcw className="mt-0.5 size-4 shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">Retry</span>
              <span className="block text-xs text-muted">
                Fix the working copy or the hook, then run the commit again with hooks enabled.
              </span>
            </span>
          </button>
          <button
            type="button"
            className="flex items-start gap-3 rounded-md border border-border bg-surface px-3 py-2.5 text-left transition-colors hover:border-danger/60 hover:bg-danger/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/60"
            onClick={onSkip}
          >
            <ShieldOff className="mt-0.5 size-4 shrink-0 text-danger" />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">Skip hooks and retry</span>
              <span className="block text-xs text-muted">
                Commit without running hooks (<span className="font-mono">--no-verify</span>). Use when
                you have already verified the change yourself.
              </span>
            </span>
          </button>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
