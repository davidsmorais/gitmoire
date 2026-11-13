import { useEffect, useMemo, useState } from 'react';
import { ArchiveRestore, Archive, History, Pencil, Play } from 'lucide-react';
import type { CliSessionInfo } from '@darkmagicstudios/core';
import { Button, Spinner, cn } from '@darkmagicstudios/design-system';
import { useAgents, type AgentRecent } from './store';
import { AgentIcon } from './AgentIcon';
import { AgentSessionMenu, type AgentMenuEntry } from './AgentSessionMenu';
import { DEFAULT_AGENT_STYLE } from './agentStyle';
import { InlineRename } from './InlineRename';
import { RepoBadge } from './RepoBadge';
import { linkRecents, sessionForRecent } from './sessionResume';

export const AgentsSidebarPrevious = () => {
  const recents = useAgents((s) => s.recents);
  const resumeRecent = useAgents((s) => s.resumeRecent);
  const resumeRecentSession = useAgents((s) => s.resumeRecentSession);
  const renameRecent = useAgents((s) => s.renameRecent);
  const setRecentArchived = useAgents((s) => s.setRecentArchived);
  const [showArchived, setShowArchived] = useState(false);
  const [renamingAt, setRenamingAt] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; recent: AgentRecent } | null>(null);
  const [matches, setMatches] = useState<Map<number, CliSessionInfo>>(new Map());
  const [linking, setLinking] = useState(false);

  useEffect(() => {
    if (recents.length === 0) {
      setMatches(new Map());
      setLinking(false);
      return;
    }
    let cancelled = false;
    setLinking(true);
    void linkRecents(recents)
      .then((linked) => {
        if (!cancelled) setMatches(linked);
      })
      .finally(() => {
        if (!cancelled) setLinking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [recents]);

  const list = useMemo(
    () => recents.filter((r) => (showArchived ? r.archived : !r.archived)),
    [recents, showArchived],
  );

  const archivedCount = recents.filter((r) => r.archived).length;

  const openRecent = (recent: AgentRecent) => {
    const session = sessionForRecent(recent, matches);
    if (session) resumeRecentSession(recent.repoPath, recent, session);
    else resumeRecent(recent.repoPath, recent);
  };

  const menuEntries: AgentMenuEntry[] = menu
    ? [
        {
          label: 'Rename',
          icon: <Pencil />,
          onSelect: () => setRenamingAt(menu.recent.closedAt),
        },
        menu.recent.archived
          ? {
              label: 'Unarchive',
              icon: <ArchiveRestore />,
              onSelect: () => setRecentArchived(menu.recent.closedAt, false),
            }
          : {
              label: 'Archive session',
              icon: <Archive />,
              onSelect: () => setRecentArchived(menu.recent.closedAt, true),
            },
      ]
    : [];

  return (
    <div className="flex flex-col gap-1 px-2 pb-2 pt-1">
      <div className="flex items-center justify-between px-1">
        <span className="flex items-center gap-1.5 text-[10px] text-faint">
          {showArchived ? 'Archived' : 'Latest'}
          {linking && <Spinner className="size-3 text-primary" />}
        </span>
        {archivedCount > 0 && (
          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[10px]" onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? 'Show current' : `Archived (${archivedCount})`}
          </Button>
        )}
      </div>
      {list.length === 0 && (
        <p className="px-2 py-2 text-[11px] leading-relaxed text-faint">
          {showArchived ? 'Nothing archived.' : 'Closed agent sessions show up here.'}
        </p>
      )}
      <div className="max-h-56 overflow-y-auto">
        {list.map((recent) => {
          const session = sessionForRecent(recent, matches);
          const title = recent.customName || recent.name;
          return (
            <div
              key={recent.closedAt}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, recent });
              }}
              className={cn(
                'group mb-0.5 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface-raised/60 hover:text-foreground',
              )}
            >
              <AgentIcon
                color={recent.color || DEFAULT_AGENT_STYLE.color}
                icon={recent.icon || title.trim().charAt(0).toUpperCase() || '›'}
                avatar={recent.avatar}
                commandId={recent.commandId}
                className="size-5 shrink-0 rounded text-[10px]"
              />
              {renamingAt === recent.closedAt ? (
                <InlineRename
                  initial={recent.customName ?? ''}
                  onCommit={(value) => {
                    renameRecent(recent.closedAt, value);
                    setRenamingAt(null);
                  }}
                  onCancel={() => setRenamingAt(null)}
                />
              ) : (
                <button
                  type="button"
                  title={
                    session
                      ? `Resume ${session.title || title} · ${recent.repoPath}`
                      : `${title} · ${recent.repoPath}`
                  }
                  onClick={() => openRecent(recent)}
                  className="flex min-w-0 flex-1 flex-col text-left"
                >
                  <span className="block truncate font-medium">{title}</span>
                  <RepoBadge repoPath={recent.repoPath} />
                </button>
              )}
              {session ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 shrink-0 gap-1 px-1.5 text-[10px] text-primary hover:bg-primary/15 hover:text-primary"
                  title={`Resume ${session.title || title}`}
                  onClick={() => openRecent(recent)}
                >
                  <Play className="size-3" />
                  Resume
                </Button>
              ) : (
                <History className="size-3 shrink-0 text-faint opacity-0 group-hover:opacity-100" aria-hidden />
              )}
            </div>
          );
        })}
      </div>
      {menu && (
        <AgentSessionMenu x={menu.x} y={menu.y} entries={menuEntries} onClose={() => setMenu(null)} />
      )}
    </div>
  );
};
