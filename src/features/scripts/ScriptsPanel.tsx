import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Play, RefreshCw, Search } from 'lucide-react';
import { Button, Hint, Input, Spinner, cn } from '@darkmagicstudios/design-system';
import { toast } from 'sonner';
import { ipc } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { isWindows } from '@/shared/utils';
import { openTerminalTab } from '@/features/terminal/openTab';
import { SCRIPT_MANIFESTS, detectScripts, type DetectedScript } from './detect';

export function runDetectedScript(repoPath: string, script: DetectedScript): void {
  openTerminalTab(repoPath, {
    cwd: script.cwdRel ? `${repoPath}/${script.cwdRel}` : repoPath,
    program: script.program,
    args: script.args,
  });
}

export function ScriptsPanel() {
  const repoPath = useRepo((s) => s.repo?.path ?? '');
  const explorerVersion = useRepo((s) => s.explorerVersion);
  const open = useUi((s) => s.inspectorSections.scripts ?? true);
  const [scripts, setScripts] = useState<DetectedScript[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [query, setQuery] = useState('');
  const requestRef = useRef(0);

  useEffect(() => {
    if (!repoPath) {
      setScripts([]);
      return;
    }
    if (!open) return;
    const token = ++requestRef.current;
    setError(null);
    void (async () => {
      try {
        const files = await ipc.repoWorktreeFiles(repoPath);
        if (requestRef.current !== token) return;
        const wanted = SCRIPT_MANIFESTS.filter((name) => files.includes(name));
        const entries = await Promise.all(
          wanted.map(async (name) => {
            try {
              return [name, await ipc.readFile(repoPath, name)] as const;
            } catch {
              return [name, ''] as const;
            }
          }),
        );
        if (requestRef.current !== token) return;
        const contents: Record<string, string> = {};
        for (const [name, text] of entries) contents[name] = text;
        setScripts(detectScripts(files, contents, { isWindows }));
      } catch (err) {
        if (requestRef.current !== token) return;
        setScripts([]);
        setError(String((err as { message?: string }).message ?? err));
      }
    })();
  }, [repoPath, explorerVersion, reloadSeq, open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!scripts || !q) return scripts ?? [];
    return scripts.filter(
      (script) =>
        script.label.toLowerCase().includes(q) ||
        script.detail.toLowerCase().includes(q) ||
        script.group.toLowerCase().includes(q),
    );
  }, [scripts, query]);

  const groups = useMemo(() => {
    const map = new Map<string, DetectedScript[]>();
    for (const script of filtered) {
      const list = map.get(script.group) ?? [];
      list.push(script);
      map.set(script.group, list);
    }
    return [...map.entries()];
  }, [filtered]);

  if (!repoPath) return null;

  return (
    <div className="shrink-0 border-t border-border-subtle">
      <div className="group flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted hover:bg-surface-raised">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5"
          aria-expanded={open}
          onClick={() => useUi.getState().setInspectorSection('scripts', !open)}
        >
          <ChevronRight
            className={cn('size-3.5 shrink-0 transition-transform duration-150', open && 'rotate-90')}
          />
          <span className="truncate">Scripts</span>
          {scripts !== null && <span className="text-faint">{scripts.length}</span>}
        </button>
        <Hint label="Refresh scripts">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Refresh scripts"
            onClick={() => setReloadSeq((n) => n + 1)}
          >
            <RefreshCw className="size-3.5" />
          </Button>
        </Hint>
      </div>

      {open && (
        <div className="flex flex-col pb-1">
          {(scripts?.length ?? 0) > 6 && (
            <div className="relative px-2 pb-1">
              <Search className="absolute left-4 top-1/2 size-3.5 -translate-y-[calc(50%+2px)] text-faint" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter scripts…"
                aria-label="Filter scripts"
                className="h-6 pl-7 text-xs"
              />
            </div>
          )}
          <div className="max-h-60 min-h-0 overflow-y-auto px-1" role="group" aria-label="Detected scripts">
            {scripts === null ? (
              <div className="flex items-center justify-center py-4">
                <Spinner className="size-4" />
              </div>
            ) : error !== null ? (
              <p className="px-2 py-2 text-xs leading-snug text-danger [overflow-wrap:anywhere]">
                Could not detect scripts: {error}
              </p>
            ) : scripts.length === 0 ? (
              <p className="px-2 py-2 text-xs text-faint">No scripts detected.</p>
            ) : filtered.length === 0 ? (
              <p className="px-2 py-2 text-xs text-faint">No scripts match “{query.trim()}”.</p>
            ) : (
              groups.map(([group, groupScripts]) => (
                <div key={group} className="pb-1">
                  <div className="px-2 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-faint">
                    {group}
                  </div>
                  {groupScripts.map((script) => (
                    <button
                      key={script.id}
                      type="button"
                      aria-label={`Run ${script.label} in a new terminal tab`}
                      title={`${script.invocation}\n${script.detail}`}
                      onClick={() => {
                        runDetectedScript(repoPath, script);
                        toast.success(`Running ${script.label}`, { description: script.invocation });
                      }}
                      className="group flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-surface-raised focus-visible:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
                    >
                      <Play className="size-3 shrink-0 text-faint group-hover:text-primary" />
                      <span className="min-w-0 shrink truncate font-medium text-foreground">{script.label}</span>
                      <span className="min-w-0 flex-1 truncate text-right font-mono text-[10px] text-faint">
                        {script.invocation}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
