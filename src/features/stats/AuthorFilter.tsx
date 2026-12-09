import { useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Contributor } from '@darkmagicstudios/core';
import { Button, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@darkmagicstudios/design-system';
import { Avatar } from '@/components/Avatar';
import { useSettings } from '@/features/settings/store';
import { buildAuthorOptions, selectAuthors, toggleAuthorOption, useAuthorFilter } from './authorFilterStore';

export function AuthorFilter({ repoPath, contributors, disabled }: { repoPath: string; contributors: readonly Contributor[]; disabled?: boolean }) {
  const aliases = useSettings((state) => state.statsAliases);
  const selected = useAuthorFilter(selectAuthors(repoPath));
  const setAuthors = useAuthorFilter((state) => state.setAuthors);
  const options = useMemo(() => buildAuthorOptions(contributors, aliases), [contributors, aliases]);
  const chosen = options.filter((option) => option.emails.some((email) => selected.includes(email)));
  const label = chosen.length === 0 ? 'Everyone' : chosen.length === 1 ? chosen[0].name : `${chosen.length} authors`;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium uppercase tracking-wide text-muted">Author</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="secondary" disabled={disabled || options.length === 0} aria-label={`Author filter: ${label}`}>
            {chosen.length === 1 && <Avatar name={chosen[0].name} email={chosen[0].emails[0]} size={16} />}
            {label}
            <ChevronDown className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-72 w-72 overflow-y-auto">
          <DropdownMenuItem disabled={selected.length === 0} onSelect={() => setAuthors(repoPath, [])}>
            Everyone
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {options.map((option) => (
            <DropdownMenuCheckboxItem
              key={option.key}
              checked={option.emails.every((email) => selected.includes(email))}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={() => setAuthors(repoPath, toggleAuthorOption(selected, option))}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <Avatar name={option.name} email={option.emails[0]} size={18} />
                <span className="truncate">{option.name}</span>
                <span className="ml-auto text-xs tabular-nums text-muted">{option.commits.toLocaleString()}</span>
              </span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
