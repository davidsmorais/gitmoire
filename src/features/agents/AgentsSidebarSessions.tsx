import { useState } from 'react';
import { Archive, Pencil, X } from 'lucide-react';
import { Button, cn } from '@darkmagicstudios/design-system';
import { displayTitle, useAgents } from './store';
import { activateAgentTab } from './agentRepoNav';
import { AgentIcon } from './AgentIcon';
import { AgentSessionMenu, type AgentMenuEntry } from './AgentSessionMenu';
import { DEFAULT_AGENT_STYLE } from './agentStyle';
import { InlineRename } from './InlineRename';
import { RepoBadge } from './RepoBadge';
import { RowLineStat } from './RowLineStat';
import { AgentRunBadge } from './AgentRunBadge';
import { statusKey, useOrchestra } from '@/features/orchestra/store';

export const AgentsSidebarSessions = () => {
  const allTabs = useAgents((s) => s.tabs);
  const launchPath = useAgents((s) => s.launchPath);
  const activeId = useAgents((s) => s.activeId);
  const closeAgent = useAgents((s) => s.closeAgent);
  const archiveAgent = useAgents((s) => s.archiveAgent);
  const renameAgent = useAgents((s) => s.renameAgent);
  const runStatuses = useOrchestra((s) => s.statuses);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const tabs = launchPath ? allTabs.filter((t) => t.repoPath === launchPath) : [];

  if (tabs.length === 0) {
    return (
      <p className="px-3 py-3 text-[11px] leading-relaxed text-faint">
        {launchPath ? 'No running sessions in this repository. Use Add agent below.' : 'Select a repository to see its sessions.'}
      </p>
    );
  }

  const menuTab = menu ? tabs.find((t) => t.id === menu.id) : undefined;
  const menuEntries: AgentMenuEntry[] = menuTab
    ? [
        {
          label: 'Rename',
          icon: <Pencil />,
          onSelect: () => setRenamingId(menuTab.id),
        },
        {
          label: 'Archive session',
          icon: <Archive />,
          onSelect: () => archiveAgent(menuTab.id),
        },
        'separator',
        {
          label: 'Close session',
          icon: <X />,
          danger: true,
          onSelect: () => closeAgent(menuTab.id),
        },
      ]
    : [];

  return (
    <div className="max-h-44 overflow-y-auto px-2 pb-2 pt-1">
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeId;
        const needsAttention = tab.status === 'attention' && !isActive;
        const exited = tab.status === 'exited';
        const color = tab.color || DEFAULT_AGENT_STYLE.color;
        const title = displayTitle(tab);
        const icon = tab.icon || title.trim().charAt(0).toUpperCase() || '›';
        const runStatus =
          tab.callsign && tab.runId ? runStatuses[statusKey(tab.runId, tab.callsign)] : undefined;
        return (
          <div
            key={tab.id}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, id: tab.id });
            }}
            className={cn(
              'group mb-0.5 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors',
              isActive
                ? 'bg-primary/15 text-foreground'
                : needsAttention
                  ? 'bg-warning/15 text-foreground'
                  : exited
                    ? 'text-muted hover:bg-surface-raised/60'
                    : 'text-muted hover:bg-surface-raised/60 hover:text-foreground',
            )}
          >
            <AgentIcon
              color={color}
              icon={icon}
              avatar={tab.avatar}
              commandId={tab.commandId}
              className="size-5 shrink-0 rounded text-[10px]"
            />
            {renamingId === tab.id ? (
              <InlineRename
                initial={tab.customName ?? ''}
                onCommit={(value) => {
                  renameAgent(tab.id, value);
                  setRenamingId(null);
                }}
                onCancel={() => setRenamingId(null)}
              />
            ) : (
              <button
                type="button"
                onClick={() => activateAgentTab(tab.id)}
                title={`${title} · ${tab.repoPath}`}
                className="min-w-0 flex-1 text-left"
              >
                <span className="block truncate font-medium">{title}</span>
                <RepoBadge repoPath={tab.repoPath} />
              </button>
            )}
            <RowLineStat path={tab.repoPath} />
            <AgentRunBadge state={runStatus?.state} text={runStatus?.text} />
            {needsAttention && (
              <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-warning" aria-hidden />
            )}
            {index < 9 && (
              <span className="hidden shrink-0 font-mono text-[9px] text-faint group-hover:inline">⌥{index + 1}</span>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-6 shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              aria-label={`Close ${title}`}
              onClick={() => closeAgent(tab.id)}
            >
              <X className="size-3" />
            </Button>
          </div>
        );
      })}
      {menu && menuTab && (
        <AgentSessionMenu x={menu.x} y={menu.y} entries={menuEntries} onClose={() => setMenu(null)} />
      )}
    </div>
  );
};
