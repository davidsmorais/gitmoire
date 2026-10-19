import { Check, Layers, Keyboard } from 'lucide-react';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  Kbd,
} from '@darkmagicstudios/design-system';
import { formatCombo } from '@/shared/keymap';
import { useSettings } from '@/features/settings/store';
import type { RepositoryGroupDef } from '@/features/repository/repoGroups';
import { useUi } from '@/features/ui/store';
import {
  UNGROUPED_TAB_GROUP,
  assignRepoJumpShortcut,
  assignRepoToGroup,
  groupColorStyle,
  groupIdForPath,
  jumpSlotForPath,
} from '@/features/repository/repoGroups';

export function RepoGroupAssignSubmenu({ repoPath }: { repoPath: string }) {
  const groups = useSettings((s) => s.repositoryGroups);
  const assignments = useSettings((s) => s.repoGroupAssignments);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const current = groupIdForPath(repoPath, assignments, worktreeMainPaths);

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <Layers /> Repository group
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          {groups.length === 0 ? (
            <DropdownMenuItem disabled>
              <span className="text-xs text-faint">No groups yet. Create one above.</span>
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem onClick={() => assignRepoToGroup(repoPath, null)}>
                {!current ? <Check className="text-primary" /> : <span className="size-4" />}
                No group
              </DropdownMenuItem>
              {groups.map((group) => (
                <DropdownMenuItem key={group.id} onClick={() => assignRepoToGroup(repoPath, group.id)}>
                  {current === group.id ? (
                    <Check className="text-primary" />
                  ) : (
                    <span className="size-4 shrink-0 rounded-full" style={groupColorStyle(group.colorId)} />
                  )}
                  <span className="min-w-0 truncate">{group.name}</span>
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </>
  );
}

export function RepoJumpShortcutSubmenu({ repoPath }: { repoPath: string }) {
  const shortcuts = useSettings((s) => s.repoJumpShortcuts);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const current = jumpSlotForPath(repoPath, shortcuts, worktreeMainPaths);

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <Keyboard /> Jump shortcut
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownMenuItem onClick={() => assignRepoJumpShortcut(repoPath, null)}>
            {!current ? <Check className="text-primary" /> : <span className="size-4" />}
            Position in tab strip
          </DropdownMenuItem>
          {Array.from({ length: 9 }, (_, i) => i + 1).map((slot) => (
            <DropdownMenuItem key={slot} onClick={() => assignRepoJumpShortcut(repoPath, slot)}>
              {current === slot ? <Check className="text-primary" /> : <span className="size-4" />}
              <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                <span>Jump to this repo</span>
                <span className="ml-auto flex shrink-0 items-center gap-0.5">
                  {formatCombo(`mod+${slot}`).map((cap, index) => (
                    <Kbd key={index}>{cap}</Kbd>
                  ))}
                </span>
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </>
  );
}

export function groupLabelForPath(
  path: string,
  groups: RepositoryGroupDef[],
  assignments: Record<string, string>,
  worktreeMainPaths: Record<string, string>,
): string | null {
  const id = groupIdForPath(path, assignments, worktreeMainPaths);
  if (!id || id === UNGROUPED_TAB_GROUP) return null;
  return groups.find((g) => g.id === id)?.name ?? null;
}
