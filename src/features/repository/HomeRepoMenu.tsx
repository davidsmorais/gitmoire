import { Copy, FolderGit2, FolderOpen, ImagePlus, Layers, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { RepoGroupAssignSubmenu, RepoJumpShortcutSubmenu } from '@/components/RepoGroupMenus';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import { assignRepoToGroup, groupIdForPath } from '@/features/repository/repoGroups';
import { isMac } from '@/shared/utils';

export const HOME_REPO_DND_TYPE = 'application/x-gitmoire-repo-path';

export function shortenHome(path: string): string {
  return path.replace(/^(\/Users\/[^/]+|\/home\/[^/]+|[A-Z]:\\Users\\[^\\]+)(?=[/\\]|$)/, '~');
}

interface HomeRepoMenuItemsProps {
  repoPath: string;
  repoName: string;
  missing: boolean;
  onOpen: (path: string) => void;
  onSetLogo: (repo: { path: string; name: string }) => void;
}

export function HomeRepoMenuItems({
  repoPath,
  repoName,
  missing,
  onOpen,
  onSetLogo,
}: HomeRepoMenuItemsProps) {
  const logos = useProjects((s) => s.logos);
  const recents = useRepo((s) => s.recents);
  const assignments = useSettings((s) => s.repoGroupAssignments);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const hasLogo = Boolean(logoFromMap(logos, repoPath));
  const inRecents = recents.some((recent) => recent.path === repoPath);
  const inGroup = groupIdForPath(repoPath, assignments, worktreeMainPaths);

  const copyPath = () => {
    void navigator.clipboard.writeText(repoPath);
    toast.success('Path copied');
  };

  const clearLogo = async () => {
    try {
      await useProjects.getState().clearLogo(repoPath);
      toast.success('Logo cleared');
    } catch (error) {
      toast.error(`Could not clear logo: ${(error as { message?: string }).message ?? error}`);
    }
  };

  const removeRecent = async () => {
    await ipc.removeRecent(repoPath);
    await useRepo.getState().loadRecents();
  };

  const removeFromGroup = () => {
    assignRepoToGroup(repoPath, null);
    toast.success('Removed from group');
  };

  return (
    <>
      <DropdownMenuLabel className="max-w-72 truncate font-mono">
        {shortenHome(repoPath)}
      </DropdownMenuLabel>
      <DropdownMenuItem disabled={missing} onClick={() => onOpen(repoPath)}>
        <FolderGit2 /> <ShortcutLabel text="Open" shortcutKey="o" />
      </DropdownMenuItem>
      <DropdownMenuItem disabled={missing} onClick={() => void ipc.revealPath(repoPath)}>
        <FolderOpen />{' '}
        {isMac ? (
          <ShortcutLabel text="Reveal in Finder" shortcutKey="v" />
        ) : (
          <ShortcutLabel text="Show in file manager" shortcutKey="w" />
        )}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={copyPath}>
        <Copy /> <ShortcutLabel text="Copy path" shortcutKey="c" />
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => onSetLogo({ path: repoPath, name: repoName })}>
        <ImagePlus />{' '}
        {hasLogo ? (
          <ShortcutLabel text="Change logo." shortcutKey="h" />
        ) : (
          <ShortcutLabel text="Set logo." shortcutKey="s" />
        )}
      </DropdownMenuItem>
      {hasLogo && (
        <DropdownMenuItem destructive onClick={() => void clearLogo()}>
          <Trash2 /> <ShortcutLabel text="Clear logo" shortcutKey="l" />
        </DropdownMenuItem>
      )}
      <RepoGroupAssignSubmenu repoPath={repoPath} />
      <RepoJumpShortcutSubmenu repoPath={repoPath} />
      {(inGroup || inRecents) && <DropdownMenuSeparator />}
      {inGroup && (
        <DropdownMenuItem onClick={removeFromGroup}>
          <Layers /> <ShortcutLabel text="Remove from group" shortcutKey="g" />
        </DropdownMenuItem>
      )}
      {inRecents && (
        <DropdownMenuItem destructive onClick={() => void removeRecent()}>
          {missing ? <Trash2 /> : <X />} <ShortcutLabel text="Remove from recents" shortcutKey="r" />
        </DropdownMenuItem>
      )}
    </>
  );
}
