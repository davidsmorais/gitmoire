import { FolderGit2, Layers, X } from 'lucide-react';
import {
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
} from '@darkmagicstudios/design-system';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import {
  closeAllReposInGroup,
  groupColorStyle,
  openAllReposInGroup,
} from '@/features/repository/repoGroups';

export function RepoGroupsToolbarMenu() {
  const groups = useSettings((s) => s.repositoryGroups);
  if (groups.length === 0) return null;

  return (
    <DropdownMenu>
      <Hint label="Repository groups">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Repository groups">
            <Layers className="size-4" />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuLabel>Repository groups</DropdownMenuLabel>
        {groups.map((group) => (
          <DropdownMenuSub key={group.id}>
            <DropdownMenuSubTrigger>
              <span className="size-2 shrink-0 rounded-full" style={groupColorStyle(group.colorId)} />
              <span className="min-w-0 truncate">{group.name}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onClick={() => void openAllReposInGroup(group.id)}>
                <FolderGit2 /> Open all in group
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void closeAllReposInGroup(group.id)}>
                <X /> Close all in group
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => useUi.getState().openDialog('settings', { section: 'shortcuts' })}>
          Manage groups on Home
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
