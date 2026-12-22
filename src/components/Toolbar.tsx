import { failToast, EMPTY } from '@/shared/copy';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { toastOutcome } from '@/shared/toastOutcome';
import { PushRejectedDialog } from './PushRejectedDialog';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  Code,
  Command,
  Crosshair,
  FolderGit2,
  FolderOpen,
  GitBranchPlus,
  History,
  PanelLeft,
  Redo2,
  RefreshCw,
  RotateCcw,
  Undo2,
  Settings,
  SkipForward,
  SquareTerminal,
  Tag,
  Archive,
  ArchiveRestore,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Hint,
  Kbd,
  Logo,
  Separator,
  cn,
} from '@darkmagicstudios/design-system';
import { ipc, pickDirectory } from '@/core/ipc';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import { MenuShortcut } from '@/components/MenuShortcut';
import { RunesLoader } from '@/components/RunesLoader';
import { confirmDialog } from '@/components/confirm';
import { useRepo } from '@/features/repository/store';
import { abortMergeFlow, abortRebaseFlow } from '@/features/repository/merge';
import { useCommitDraft } from '@/features/commit/draftStore';
import { sidebarVisible, useUi } from '@/features/ui/store';
import { useUndo } from '@/features/history/undoStore';
import { useBisect } from '@/features/bisect/store';
import { useReflog } from '@/features/reflog/store';
import { useSettings, type IdentityProfile } from '@/features/settings/store';
import { applyProfileToRepo } from '@/features/settings/profiles';
import { askForcePushChoice, runPushOp, runSyncOp, pullWithPreview } from '@/features/repository/syncActions';
import { yoloAmend } from '@/features/commit/workingCopyActions';
import { openInEditor, preferredEditor, useEditors } from '@/features/settings/editors';
import { capCount, modKey } from '@/shared/utils';
import { repoSyncLabel, repoSyncTone, REPO_SYNC_TEXT } from '@/shared/repoSync';
import { RepoGroupsToolbarMenu } from '@/features/repository/RepoGroupsToolbarMenu';
import { AgentsCommandsMenu } from '@/components/AgentsCommandsMenu';
import { AgentTabsGroup } from '@/features/agents/AgentTabsGroup';

function RepoSwitcher() {
  const repo = useRepo((s) => s.repo);
  const status = useRepo((s) => s.status);
  const recents = useRepo((s) => s.recents);
  const busy = useRepo((s) => s.busy);
  const open = useRepo((s) => s.open);
  const openDialog = useUi((s) => s.openDialog);
  const profiles = useSettings((s) => s.profiles);
  const profileId = useRepo((s) => s.profileId);
  const [activeEmail, setActiveEmail] = useState('');
  const amending = useCommitDraft((s) => !!repo && s.amendFor === repo.path);

  useEffect(() => {
    if (!repo?.path) return;
    void ipc.configGet(repo.path, 'user.email').then((email) => setActiveEmail(email ?? ''));
  }, [repo?.path]);

  const assignProfile = async (profile: IdentityProfile) => {
    if (!repo) return;
    try {
      await applyProfileToRepo(repo.path, profile);
      setActiveEmail(profile.email);
      toast.success(`${repo.name} now uses the "${profile.label}" profile`);
    } catch (error) {
      toast.error(`Could not switch profile: ${(error as { message?: string }).message ?? error}`);
    }
  };

  if (!repo) return null;

  const assignedProfile =
    profiles.find((p) => p.id === profileId) ??
    (profileId ? undefined : profiles.find((p) => p.email === activeEmail));

  const switchTo = async (path: string) => {
    if (path === repo.path) return;
    try {
      await open(path);
      toast.success(`Switched to ${path.split('/').pop()}`);
    } catch (error) {
      toast.error(`Could not open repository: ${(error as { message?: string }).message ?? error}`);
    }
  };

  const tone = repoSyncTone(repo, status);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={cn(
            'mx-1 flex min-w-0 max-w-56 items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-surface-raised',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
          )}
          disabled={!!busy}
          aria-label="Switch repository"
        >
          <Hint label={amending ? 'Amending the last commit' : repoSyncLabel(tone)}>
            <Logo size={22} className={cn('shrink-0', amending ? 'text-warning' : REPO_SYNC_TEXT[tone])} />
          </Hint>
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="flex min-w-0 items-center gap-1 text-sm font-semibold">
              <span className="min-w-0 truncate">{repo.name}</span>
              <ChevronDown className="size-3 shrink-0 text-faint" />
            </span>
            <span className="block truncate font-mono text-[10px] text-faint">
              {repo.isDetached ? 'detached HEAD' : repo.headBranch ?? 'no branch'}
              {repo.isWorktree ? ' · worktree' : ''}
              {assignedProfile ? ` · ${assignedProfile.label}` : ''}
            </span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="flex max-h-[min(70vh,var(--radix-dropdown-menu-content-available-height))] min-w-72 flex-col"
      >
        <DropdownMenuLabel>Repositories</DropdownMenuLabel>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {recents.map((recent) => {
            const isCurrent = recent.path === repo.path;
            return (
              <DropdownMenuItem key={recent.path} onClick={() => void switchTo(recent.path)}>
                {isCurrent ? <Check className="text-primary" /> : <FolderGit2 />}
                <span className="min-w-0 flex-1">
                  <span className={cn('block truncate', isCurrent && 'text-primary')}>{recent.name}</span>
                  <span className="block truncate font-mono text-[10px] text-faint">{recent.path}</span>
                </span>
              </DropdownMenuItem>
            );
          })}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() =>
            void (async () => {
              const dir = await pickDirectory('Open a Git repository');
              if (dir) await switchTo(dir);
            })()
          }
        >
          <FolderOpen /> <ShortcutLabel text="Open repository…" shortcutKey="o" />
          <MenuShortcut id="repo.openRepo" />
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => openDialog('clone')}>
          <GitBranchPlus /> <ShortcutLabel text="Clone repository…" shortcutKey="c" />
        </DropdownMenuItem>
        {profiles.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <UserRound /> Profile
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {profiles.map((profile) => {
                  const active = assignedProfile?.id === profile.id;
                  return (
                    <DropdownMenuItem key={profile.id} onClick={() => void assignProfile(profile)}>
                      {active ? <Check className="text-primary" /> : <UserRound />}
                      <span className="min-w-0 flex-1">
                        <span className="block">{profile.label}</span>
                        <span className="block truncate text-[10px] text-faint">{profile.email}</span>
                      </span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const STATE_LABELS: Record<string, string> = {
  rebase: 'Rebase in progress',
  merge: 'Merge in progress',
  cherrypick: 'Cherry-pick in progress',
  revert: 'Revert in progress',
  bisect: 'Bisect in progress',
};

function StateActions({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const repo = useRepo((s) => s.repo);
  if (!repo || repo.state === 'clean') return null;
  const path = repo.path;
  const state = repo.state;

  const finish = () => void onRefresh();

  const continueRebase = () =>
    void (async () => {
      try {
        const paused = await ipc.interactiveRebasePausedState(path);
        const outcome = await ipc.rebaseContinue(path);
        if (outcome.status === 'ok' && paused) {
          const afterInfo = await ipc.repoInfo(path);
          useUndo.getState().recordHeadUndo(
            path,
            'rebase',
            'Rebase',
            {
              headRef: afterInfo.headBranch ?? null,
              headOid: paused.startOid,
              detached: afterInfo.isDetached,
            },
            {
              headRef: afterInfo.headBranch ?? null,
              headOid: afterInfo.headOid ?? null,
              detached: afterInfo.isDetached,
            },
          );
        }
        toastOutcome(outcome, 'Rebase continued');
      } catch (error) {
        failToast('Continue', error);
      }
      finish();
    })();

  const abortRebase = () => void abortRebaseFlow(path);

  const abortMerge = () => void abortMergeFlow(path);

  const clearState = () =>
    void (async () => {
      const ok = await confirmDialog({
        title: `Clear ${state} state?`,
        description:
          `Git still marks this repository as mid-${state}. Clearing removes that marker and keeps every file and commit exactly as it is now. Use this when the ${state} is already finished.`,
        confirmLabel: 'Clear state',
      });
      if (!ok) return;
      try {
        await ipc.stateCleanup(path);
        toast.success('State cleared');
      } catch (error) {
        failToast('Clear', error);
      }
      finish();
    })();

  return (
    <DropdownMenu>
      <Hint label={STATE_LABELS[state] ?? state}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              'flex items-center gap-1 rounded-md border border-danger/40 bg-danger/10 px-2 py-1',
              'font-mono text-[11px] text-danger hover:bg-danger/20',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/60',
            )}
            aria-label={`${state} in progress — actions`}
          >
            {state}
            <ChevronDown className="size-3" />
          </button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuLabel>{STATE_LABELS[state] ?? state}</DropdownMenuLabel>
        {state === 'rebase' && (
          <>
            <DropdownMenuItem onClick={continueRebase}>
              <Redo2 /> <ShortcutLabel text="Continue rebase" shortcutKey="c" />
            </DropdownMenuItem>
            <DropdownMenuItem destructive onClick={abortRebase}>
              <Undo2 /> <ShortcutLabel text="Abort rebase" shortcutKey="a" />
            </DropdownMenuItem>
          </>
        )}
        {state === 'merge' && (
          <DropdownMenuItem destructive onClick={abortMerge}>
            <Undo2 /> Abort <ShortcutLabel text="merge" shortcutKey="m" />
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={clearState}>
          <Check /> <ShortcutLabel text="Clear state, keep everything as is" shortcutKey="l" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UndoRedoButtons({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const repo = useRepo((s) => s.repo);
  const undoStack = useUndo((s) => s.undoStack);
  const redoStack = useUndo((s) => s.redoStack);
  const path = repo?.path ?? '';

  const nextUndo = [...undoStack].reverse().find((e) => e.repoPath === path);
  const nextRedo = [...redoStack].reverse().find((e) => e.repoPath === path);

  const run = (direction: 'undo' | 'redo') => {
    const fn = direction === 'undo' ? useUndo.getState().undo : useUndo.getState().redo;
    void fn(path).then((ok) => {
      if (ok) void onRefresh();
    });
  };

  return (
    <>
      <Hint
        label={
          nextUndo ? (
            <span className="flex items-center gap-1">
              Undo: {nextUndo.label} <Kbd>{modKey()}</Kbd>
              <Kbd>Z</Kbd>
            </span>
          ) : (
            EMPTY.undo
          )
        }
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label="Undo"
          disabled={!nextUndo}
          onClick={() => run('undo')}
        >
          <Undo2 />
        </Button>
      </Hint>
      <Hint
        label={
          nextRedo ? (
            <span className="flex items-center gap-1">
              Redo: {nextRedo.label} <Kbd>{modKey()}</Kbd>
              <Kbd>⇧</Kbd>
              <Kbd>Z</Kbd>
            </span>
          ) : (
            EMPTY.redo
          )
        }
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label="Redo"
          disabled={!nextRedo}
          onClick={() => run('redo')}
        >
          <Redo2 />
        </Button>
      </Hint>
    </>
  );
}

function isNonFastForward(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === 'non_fast_forward' || /non-fast-?forward/i.test(e?.message ?? '');
}

export function Toolbar({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const repo = useRepo((s) => s.repo);
  const status = useRepo((s) => s.status);
  const remotes = useRepo((s) => s.remotes);
  const stashes = useRepo((s) => s.stashes);
  const busy = useRepo((s) => s.busy);
  const toggleTerminal = useUi((s) => s.toggleTerminal);
  const toggleSidebar = useUi((s) => s.toggleSidebar);
  const sidebarOpen = useUi(sidebarVisible);
  const openDialog = useUi((s) => s.openDialog);
  const setPaletteOpen = useUi((s) => s.setPaletteOpen);
  const [spinning, setSpinning] = useState(false);
  const [pushRejected, setPushRejected] = useState(false);
  const bisectActive = useBisect((s) => s.bisect?.active ?? false);
  const bisectPending = useBisect((s) => s.pendingBad);
  const bisectBusy = useBisect((s) => s.loading);

  if (!repo) return null;
  const remote = remotes[0]?.name ?? 'origin';
  const latestStash = stashes[0];

  const editorId = useSettings((s) => s.editorId);
  const { editors } = useEditors();
  const editor = preferredEditor(editors, editorId);

  const run = (label: string, op: () => Promise<{ status: string; message: string } | void>) =>
    void runSyncOp(label, op, onRefresh);

  const runPush = (
    label: string,
    op: () => Promise<{ status: string; message: string } | void>,
    onError?: (error: unknown) => boolean,
  ) => void runPushOp(label, op, repo.path, onRefresh, onError);

  const handlePushError = (error: unknown) => {
    if (isNonFastForward(error)) {
      setPushRejected(true);
      return true;
    }
    return false;
  };

  const startBisectFromToolbar = () => {
    void (async () => {
      const [{ useGraph }] = await Promise.all([import('@/features/graph/store')]);
      const state = useBisect.getState();
      const bad = state.pendingBad ?? useRepo.getState().repo?.headOid ?? null;
      const good = useGraph.getState().selectedOid;
      if (!bad) {
        toast.info('No commits to bisect yet');
        return;
      }
      if (!good || good === bad) {
        toast.info('Select a known-good commit on the graph, then start the bisect');
        return;
      }
      try {
        await state.start(repo.path, bad, good);
        toast.success('Bisect started');
      } catch (error) {
        failToast('Start bisect', error);
      }
      await onRefresh();
    })();
  };

  const markBisectFromToolbar = (action: 'good' | 'bad' | 'skip') => {
    void (async () => {
      try {
        await useBisect.getState().mark(repo.path, action);
        toast.success(action === 'skip' ? 'Commit skipped' : `Marked as ${action}`);
      } catch (error) {
        failToast(`Mark ${action}`, error);
      }
      await onRefresh();
    })();
  };

  const resetBisectFromToolbar = () => {
    void (async () => {
      try {
        await useBisect.getState().reset(repo.path);
        toast.success('Bisect reset');
      } catch (error) {
        failToast('Reset bisect', error);
      }
      await onRefresh();
    })();
  };

  return (
    <header className="glass-chrome flex h-12 shrink-0 items-center gap-1 border-b border-border-subtle px-2">
      <Hint
        label={
          <span className="flex items-center gap-1">
            {sidebarOpen ? 'Hide sidebar' : 'Show sidebar'} <Kbd>{modKey()}</Kbd>
            <Kbd>B</Kbd>
          </span>
        }
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
          className={!sidebarOpen ? 'text-primary' : undefined}
          onClick={toggleSidebar}
        >
          <PanelLeft />
        </Button>
      </Hint>
      <RepoSwitcher />
      <RepoGroupsToolbarMenu />
      <StateActions onRefresh={onRefresh} />

      <UndoRedoButtons onRefresh={onRefresh} />

      <PushRejectedDialog
        open={pushRejected}
        remote={remote}
        branch={repo.headBranch ?? null}
        onClose={() => setPushRejected(false)}
        onPullRebase={() => {
          setPushRejected(false);
          void pullWithPreview(onRefresh, 'rebase');
        }}
        onForcePush={() => {
          setPushRejected(false);
          runPush('Push (force)', () => ipc.push(repo.path, remote, true, false, true));
        }}
      />

      <Separator orientation="vertical" className="mx-2 h-6" />

      <Hint
        label={
          <span className="flex items-center gap-1">
            {remotes.length > 1 ? `Fetch all remotes (${remotes.map((r) => r.name).join(', ')})` : `Fetch ${remote}`}
            <Kbd>F</Kbd>
          </span>
        }
      >
        <Button
          variant="ghost"
          size="sm"
          disabled={!!busy}
          aria-keyshortcuts="f"
          onClick={() =>
            void run('Fetch', async () => {
              for (const r of remotes.length > 0 ? remotes : [{ name: remote }]) await ipc.fetch(repo.path, r.name, true, true);
            })
          }
        >
          <RefreshCw className={busy === 'Fetch' ? 'animate-spin' : ''} />
          <ShortcutLabel text="Fetch" shortcutKey="f" />
        </Button>
      </Hint>
      <div className="flex items-center">
        <Hint
          label={
            <span className="flex items-center gap-1">
              {`Pull from ${remote}${status?.behind ? ` (${status.behind} behind)` : ''} · merge or rebase per pull.rebase`}
              <Kbd>L</Kbd>
            </span>
          }
        >
          <Button
            variant="ghost"
            size="sm"
            className="rounded-r-none"
            disabled={!!busy}
            aria-keyshortcuts="l"
            onClick={() => void pullWithPreview(onRefresh)}
          >
            <ArrowDownToLine />
            <ShortcutLabel text="Pull" shortcutKey="l" />
            {status && status.behind > 0 && <Badge tone="info">{capCount(status.behind)}</Badge>}
          </Button>
        </Hint>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="rounded-l-none" aria-label="Pull options" disabled={!!busy}>
              <ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={() => void pullWithPreview(onRefresh, 'merge')}>
              Pull with <ShortcutLabel text="merge" shortcutKey="m" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void pullWithPreview(onRefresh, 'rebase')}>
              Pull with <ShortcutLabel text="rebase" shortcutKey="r" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex items-center">
        <Hint
          label={
            <span className="flex items-center gap-1">
              {`Push to ${remote}${status?.ahead ? ` (${status.ahead} ahead)` : ''}`}
              <Kbd>P</Kbd>
            </span>
          }
        >
          <Button
            variant="ghost"
            size="sm"
            className="rounded-r-none"
            disabled={!!busy}
            aria-keyshortcuts="Control+p"
            onClick={() => runPush('Push', () => ipc.push(repo.path, remote, false, false, true), handlePushError)}
          >
            <ArrowUpFromLine />
            <ShortcutLabel text="Push" shortcutKey="p" />
            {status && status.ahead > 0 && <Badge tone="primary">{capCount(status.ahead)}</Badge>}
          </Button>
        </Hint>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="rounded-l-none" aria-label="Push options" disabled={!!busy}>
              <ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-56">
            <DropdownMenuItem
              onClick={() =>
                void askForcePushChoice(remote, repo.headBranch ?? null).then((choice) => {
                  if (choice === 'cancel') return;
                  runPush(
                    choice === 'anyway' ? 'Push (force anyway)' : 'Push (force)',
                    () => ipc.push(repo.path, remote, true, false, true, undefined, choice === 'anyway'),
                  );
                })
              }
              destructive
            >
              <ShortcutLabel text="Force push" shortcutKey="f" />
              <MenuShortcut id="git.forcePush" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => runPush('Push with tags', () => ipc.push(repo.path, remote, false, true, true))}>
              <ShortcutLabel text="Push with tags" shortcutKey="t" />
              <MenuShortcut id="git.pushTags" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void run('Fetch tags', () => ipc.fetch(repo.path, remote, true, false))}>
              <ShortcutLabel text="Fetch tags" shortcutKey="e" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <Hint
        label={
          <span className="flex items-center gap-1">
            Amend HEAD keeping the message, skipping hooks <Kbd>Y</Kbd>
          </span>
        }
      >
        <Button
          variant="ghost"
          size="sm"
          disabled={!!busy}
          aria-keyshortcuts="y"
          onClick={() => void yoloAmend(onRefresh)}
        >
          <Zap />
          <ShortcutLabel text="Yolo" shortcutKey="y" />
        </Button>
      </Hint>
      <AgentsCommandsMenu />

      <Separator orientation="vertical" className="mx-2 h-6" />

      <Hint label="Create branch">
        <Button variant="ghost" size="icon" aria-label="Create branch" onClick={() => openDialog('createBranch')}>
          <GitBranchPlus />
        </Button>
      </Hint>
      <Hint label="Create tag">
        <Button variant="ghost" size="icon" aria-label="Create tag" onClick={() => openDialog('createTag')}>
          <Tag />
        </Button>
      </Hint>
      <Hint label="Stash changes">
        <Button variant="ghost" size="icon" aria-label="Stash changes" onClick={() => openDialog('createStash')}>
          <Archive />
        </Button>
      </Hint>
      <Hint label={latestStash ? `Pop latest stash: ${latestStash.message}` : 'Pop latest stash (nothing stashed)'}>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Pop latest stash"
          disabled={!latestStash || !!busy}
          onClick={() => void run('Pop stash', () => ipc.stashPop(repo.path, 0))}
        >
          <ArchiveRestore />
        </Button>
      </Hint>
      <div className="flex items-center">
        <Hint
          label={
            bisectActive
              ? 'Bisect in progress — mark good, bad, skip, or reset'
              : bisectPending
                ? 'Bisect armed — pick a known-good commit on the graph, then start'
                : 'Start bisect — select a known-good commit on the graph first'
          }
        >
          <Button
            variant="ghost"
            size="icon"
            className={`rounded-r-none ${bisectActive ? 'text-warning' : bisectPending ? 'text-primary' : undefined}`}
            aria-label={bisectActive ? 'Bisect actions' : 'Start bisect'}
            disabled={bisectBusy || !!busy}
            onClick={startBisectFromToolbar}
          >
            <Crosshair />
          </Button>
        </Hint>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className={`rounded-l-none ${bisectActive ? 'text-warning' : undefined}`}
              aria-label="Bisect options"
              disabled={bisectBusy || !!busy}
            >
              <ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-56">
            <DropdownMenuLabel>{bisectActive ? 'Bisect in progress' : 'Bisect'}</DropdownMenuLabel>
            {!bisectActive && (
              <DropdownMenuItem onClick={startBisectFromToolbar}>
                <Crosshair /> Start bisect…
              </DropdownMenuItem>
            )}
            {bisectActive && (
              <>
                <DropdownMenuItem onClick={() => markBisectFromToolbar('good')}>
                  <Check /> Mark current commit good
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => markBisectFromToolbar('bad')}>
                  <X /> Mark current commit bad
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => markBisectFromToolbar('skip')}>
                  <SkipForward /> Skip current commit
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onClick={resetBisectFromToolbar}>
              <RotateCcw /> Reset bisect
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <Hint label="Open Time Machine">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Open Time Machine"
          onClick={() => useReflog.getState().openDialog()}
        >
          <History />
        </Button>
      </Hint>

      <Separator orientation="vertical" className="mx-2 h-6" />

      <div className="flex items-center">
        <Hint label={editor ? `Open in ${editor.label}` : 'Open in editor (none detected, see Settings → Git)'}>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-r-none"
            aria-label={editor ? `Open in ${editor.label}` : 'Open in editor'}
            disabled={!editor}
            onClick={() => editor && void openInEditor(editor.id, repo.path)}
          >
            <Code />
          </Button>
        </Hint>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="rounded-l-none"
              aria-label="Editor options"
              disabled={editors.length === 0}
            >
              <ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {editors.map((candidate) => (
                <DropdownMenuItem key={candidate.id} onClick={() => void openInEditor(candidate.id, repo.path)}>
                {candidate.id === editor?.id ? <Check /> : <Code />} <ShortcutLabel text="Open in" shortcutKey="o" /> {candidate.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <AgentTabsGroup />

      <div className="ml-auto flex items-center gap-1">
        {busy && <RunesLoader size={14} label={`${busy}…`} className="mr-1" />}
        <Hint
          label={
            <span className="flex items-center gap-1">
              Command palette <Kbd>{modKey()}</Kbd>
              <Kbd>K</Kbd>
            </span>
          }
        >
          <Button variant="ghost" size="icon" aria-label="Command palette" onClick={() => setPaletteOpen(true)}>
            <Command />
          </Button>
        </Hint>
        <Hint
          label={
            <span className="flex items-center gap-1">
              Terminal <Kbd>{modKey()}</Kbd>
              <Kbd>`</Kbd>
            </span>
          }
        >
          <Button variant="ghost" size="icon" aria-label="Toggle terminal" onClick={toggleTerminal}>
            <SquareTerminal />
          </Button>
        </Hint>
        <Hint label="Refresh">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Refresh"
            onClick={() => {
              setSpinning(true);
              void onRefresh().finally(() => setSpinning(false));
            }}
          >
            <RefreshCw className={spinning ? 'animate-spin' : ''} />
          </Button>
        </Hint>
        <Hint label="Settings">
          <Button variant="ghost" size="icon" aria-label="Settings" onClick={() => openDialog('settings')}>
            <Settings />
          </Button>
        </Hint>
      </div>
    </header>
  );
}
