import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Spinner,
  Textarea,
} from '@darkmagicstudios/design-system';
import type { BatchCommit, WorkUnitFile } from '@darkmagicstudios/core';
import { unassignedUnits } from '@darkmagicstudios/core';

export function AtomicCommitsDialog({
  open,
  onOpenChange,
  plan,
  files,
  busy,
  onApprove,
  onRetry,
  onCancel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: BatchCommit[];
  files: WorkUnitFile[];
  busy: boolean;
  onApprove: (commits: BatchCommit[]) => void;
  onRetry: (note: string) => void;
  onCancel: () => void;
}) {
  const [messages, setMessages] = useState<string[]>([]);
  const [adjusting, setAdjusting] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    setMessages(plan.map((commit) => commit.message));
    setAdjusting(false);
    setNote('');
  }, [plan]);

  const labels = useMemo(() => {
    const map = new Map<string, string>();
    for (const file of files) {
      for (const unit of file.units) {
        map.set(`${file.path}\n${unit.id}`, unit.header ?? 'whole file');
      }
    }
    return map;
  }, [files]);

  const leftover = useMemo(() => unassignedUnits(files, plan), [files, plan]);

  const edited = (): BatchCommit[] =>
    plan.map((commit, index) => ({
      message: (messages[index] ?? commit.message).trim(),
      units: commit.units,
    }));

  const canApprove = !busy && messages.every((message) => message.trim().length > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[85vh] w-[min(44rem,92vw)] max-w-none flex-col"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" /> Atomic commits
          </DialogTitle>
          <DialogDescription>
            {plan.length} commit{plan.length === 1 ? '' : 's'} suggested for your uncommitted changes. Edit
            the messages, then approve to create them.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          <ol className="flex flex-col gap-3">
            {plan.map((commit, index) => (
              <li key={index} className="rounded-lg border border-border-subtle bg-surface-raised/40 p-3">
                <div className="flex items-center gap-2">
                  <span className="w-5 shrink-0 font-mono text-xs tabular-nums text-faint">{index + 1}</span>
                  <Input
                    value={messages[index] ?? commit.message}
                    onChange={(e) =>
                      setMessages((current) => current.map((value, i) => (i === index ? e.target.value : value)))
                    }
                    aria-label={`Commit ${index + 1} message`}
                    spellCheck
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <ul className="mt-2 flex flex-col gap-1 pl-7">
                  {commit.units.map((unit) => (
                    <li key={`${unit.file}-${unit.id}`} className="flex items-center gap-2 text-xs text-muted">
                      <span className="max-w-64 truncate font-mono text-foreground/80">{unit.file}</span>
                      <span className="shrink-0 font-mono text-[10px] text-faint">
                        {labels.get(`${unit.file}\n${unit.id}`) ?? ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>

          {leftover.length > 0 && (
            <p className="mt-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
              {leftover.length} change{leftover.length === 1 ? '' : 's'} were not included in any commit and
              will stay uncommitted.
            </p>
          )}
        </div>

        {adjusting && (
          <div className="mt-4 shrink-0">
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              autoFocus
              aria-label="Adjustments for the AI"
              placeholder="e.g. keep the docs in a separate commit, use scope 'auth'"
            />
          </div>
        )}

        <DialogFooter className="shrink-0 flex-wrap gap-2">
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          {adjusting ? (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !note.trim()}
              onClick={() => onRetry(note.trim())}
            >
              Retry
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setAdjusting(true)}>
              <ChevronDown className="size-3.5" /> Retry with adjustments
            </Button>
          )}
          <Button size="sm" disabled={!canApprove} onClick={() => onApprove(edited())}>
            {busy && <Spinner className="text-primary-foreground" />}
            Approve {plan.length} commit{plan.length === 1 ? '' : 's'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
