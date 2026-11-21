import { Bot, FolderGit2, SquareTerminal, Swords, X } from 'lucide-react';
import { Button, Hint, Kbd, cn } from '@darkmagicstudios/design-system';
import { formatCombo } from '@/shared/keymap';
import { basename } from '@/shared/utils';
import { useUi } from '@/features/ui/store';
import { agentsShellLaunch } from './openAgentsShell';
import { useAgents, type AgentTab } from './store';

function Caps({ combo }: { combo: string }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {formatCombo(combo).map((cap) => (
        <Kbd key={cap}>{cap}</Kbd>
      ))}
    </span>
  );
}

function NewTabCard({
  icon,
  title,
  description,
  combo,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  combo: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex items-center gap-3 rounded-lg border border-border-subtle bg-surface-raised/40 p-3 text-left transition-colors hover:border-border disabled:opacity-50"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-surface text-foreground [&_svg]:size-4">
        {icon}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-sm font-medium text-foreground">{title}</span>
        <span className="block text-[11px] text-muted">{description}</span>
      </span>
      <Caps combo={combo} />
    </button>
  );
}

export function NewTabPage({ tab }: { tab: AgentTab }) {
  const launchPath = useAgents((s) => s.launchPath);
  const closeAgent = useAgents((s) => s.closeAgent);
  const ready = !!launchPath;
  const repoName = launchPath ? basename(launchPath) : null;

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-4">
      <div className="flex w-full max-w-sm flex-col gap-3">
        <div className="flex flex-col gap-1 px-1">
          <h2 className="text-sm font-semibold text-foreground">New tab</h2>
          {ready && launchPath ? (
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
              <FolderGit2 className="size-3.5 shrink-0 text-faint" />
              <span className="truncate font-mono" title={launchPath}>
                {launchPath}
              </span>
            </p>
          ) : (
            <p className="text-xs text-muted">Choose a repository in the sidebar first.</p>
          )}
          {ready && repoName && (
            <p className="text-[11px] text-faint">
              {repoName} is the selected folder — switching it in the sidebar changes where this tab
              starts.
            </p>
          )}
        </div>
        <NewTabCard
          icon={<Bot />}
          title="Start an agent"
          description="Pick an installed agent and launch it in this tab."
          combo="alt+t"
          disabled={!ready}
          onClick={() => useUi.getState().openDialog('addAgent', { replaceTabId: tab.id })}
        />
        <NewTabCard
          icon={<SquareTerminal />}
          title="Start a terminal"
          description="A plain shell in the selected repository."
          combo="ctrl+`"
          disabled={!ready}
          onClick={() => {
            if (!launchPath) return;
            useAgents.getState().replaceTab(tab.id, launchPath, agentsShellLaunch());
          }}
        />
        <NewTabCard
          icon={<Swords />}
          title="Plan with the orchestrator"
          description="Split a task into battleplans and dispatch agents."
          combo="alt+o"
          onClick={() => useUi.getState().openDialog('orchestrator')}
        />
        <div className={cn('flex justify-end px-1', !ready && 'invisible')}>
          <Hint label="Close this tab">
            <Button variant="ghost" size="sm" className="text-muted" onClick={() => closeAgent(tab.id)}>
              <X className="size-3.5" /> Close tab
            </Button>
          </Hint>
        </div>
      </div>
    </div>
  );
}
