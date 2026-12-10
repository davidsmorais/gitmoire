import { ChevronRight, SquareTerminal, X } from 'lucide-react';
import { Button, Hint, cn } from '@darkmagicstudios/design-system';
import { useUi } from '@/features/ui/store';
import { paneKeyFor as dockPaneKeyFor } from '@/features/terminal/sessions';
import { dockPaneLabel, useTerminalDock } from '@/features/terminal/store';

export function DockTerminalsGroup({
  repoPath,
  selectedPaneId,
  onSelect,
  onClose,
}: {
  repoPath: string | null;
  selectedPaneId: string | null;
  onSelect: (paneId: string) => void;
  onClose: (paneId: string) => void;
}) {
  const open = useUi((s) => s.dockTerminalsGroupOpen);
  const toggle = useUi((s) => s.toggleDockTerminalsGroup);
  const panes = useTerminalDock((s) => (repoPath ? s.panesByRepo[repoPath] : undefined));
  const spawnByPane = useTerminalDock((s) => s.spawnByPane);

  if (!repoPath || !panes || panes.length === 0) return null;

  return (
    <div className="flex min-w-0 shrink-0 items-center">
      <Hint label={open ? 'Collapse repo terminals' : 'Expand repo terminals'}>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-label={open ? 'Collapse repo terminals' : 'Expand repo terminals'}
          className="h-6 shrink-0 px-1.5"
          onClick={toggle}
        >
          <SquareTerminal className="size-3.5 shrink-0" />
          <span className="text-[11px] font-medium">Terminals</span>
          <span className="rounded-sm bg-primary/15 px-1 font-mono text-[10px] text-primary">
            {panes.length}
          </span>
          <ChevronRight
            className={cn('size-3 shrink-0 opacity-60 transition-transform duration-150', open && 'rotate-90')}
          />
        </Button>
      </Hint>
      {open && (
        <div className="scrollbar-none flex max-w-72 min-w-0 items-center gap-0.5 overflow-x-auto rounded-md border border-border-subtle bg-surface-raised/40 py-0.5 pl-0.5 pr-1">
          {panes.map((paneId, index) => {
            const label = dockPaneLabel(index, spawnByPane[dockPaneKeyFor(repoPath, paneId)]);
            const selected = paneId === selectedPaneId;
            return (
              <span
                key={paneId}
                className={cn(
                  'group flex min-w-0 shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] transition-colors',
                  selected
                    ? 'bg-primary/15 text-foreground'
                    : 'text-muted hover:bg-surface-raised hover:text-foreground',
                )}
              >
                <button
                  type="button"
                  title={`${label} — ${repoPath}`}
                  aria-pressed={selected}
                  onClick={() => onSelect(paneId)}
                  className="min-w-0 truncate"
                >
                  {label}
                </button>
                <button
                  type="button"
                  aria-label={`Close ${label}`}
                  title={`Close ${label}`}
                  className="shrink-0 rounded p-0.5 text-faint opacity-0 hover:bg-surface hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose(paneId);
                  }}
                >
                  <X className="size-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
