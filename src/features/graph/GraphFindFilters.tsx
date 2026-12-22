import { useEffect, useState } from 'react';
import { FileSearch, SlidersHorizontal } from 'lucide-react';
import {
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Hint,
  Input,
  cn,
} from '@darkmagicstudios/design-system';
import type { FindQuery } from '@/features/graph/store';

export type GraphFindFiltersState = Pick<
  FindQuery,
  'path' | 'content' | 'contentRegex' | 'since' | 'until'
>;

const emptyFilters = (): GraphFindFiltersState => ({
  path: '',
  content: '',
  contentRegex: false,
  since: '',
  until: '',
});

export function parseFilterTimestamp(isoDate: string, endOfDay: boolean): number | undefined {
  const trimmed = isoDate.trim();
  if (!trimmed) return undefined;
  const stamp = endOfDay ? `${trimmed}T23:59:59` : `${trimmed}T00:00:00`;
  const parsed = Date.parse(stamp);
  if (Number.isNaN(parsed)) return undefined;
  return Math.floor(parsed / 1000);
}

export function isoFromTimestamp(seconds?: number): string {
  if (seconds === undefined) return '';
  const date = new Date(seconds * 1000);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function filtersActive(filters: GraphFindFiltersState): boolean {
  return Boolean(
    filters.path.trim() ||
      filters.content.trim() ||
      filters.since.trim() ||
      filters.until.trim() ||
      filters.contentRegex,
  );
}

export function GraphFindFilters({
  value,
  onChange,
}: {
  value: GraphFindFiltersState;
  onChange: (next: GraphFindFiltersState) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    if (!open) setDraft(value);
  }, [open, value]);
  const active = filtersActive(value);
  const apply = () => {
    onChange(draft);
    setOpen(false);
  };
  const clear = () => {
    const cleared = emptyFilters();
    setDraft(cleared);
    onChange(cleared);
    setOpen(false);
  };
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Hint label="Path, pickaxe, and date filters">
          <Button
            variant={active ? 'secondary' : 'ghost'}
            size="icon-sm"
            className={cn('h-7 w-7', active && 'text-primary')}
            aria-label="Advanced history filters"
            aria-pressed={active}
          >
            <SlidersHorizontal className="size-3.5" />
          </Button>
        </Hint>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 space-y-2 p-2" onCloseAutoFocus={(e) => e.preventDefault()}>
        <div className="relative">
          <FileSearch className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
          <Input
            value={draft.path}
            onChange={(e) => setDraft((cur) => ({ ...cur, path: e.target.value }))}
            placeholder="File path contains…"
            className="h-7 pl-8 text-xs"
          />
        </div>
        <Input
          value={draft.content}
          onChange={(e) => setDraft((cur) => ({ ...cur, content: e.target.value }))}
          placeholder="Changed content (pickaxe)…"
          className="h-7 text-xs"
        />
        <label className="flex cursor-pointer items-center gap-2 px-0.5 text-xs text-muted">
          <Checkbox
            checked={draft.contentRegex}
            onCheckedChange={(checked) =>
              setDraft((cur) => ({ ...cur, contentRegex: checked === true }))
            }
          />
          Treat content as regex (-G)
        </label>
        <div className="flex gap-2">
          <Input
            type="date"
            value={draft.since}
            onChange={(e) => setDraft((cur) => ({ ...cur, since: e.target.value }))}
            aria-label="Since date"
            className="h-7 min-w-0 flex-1 text-xs"
          />
          <Input
            type="date"
            value={draft.until}
            onChange={(e) => setDraft((cur) => ({ ...cur, until: e.target.value }))}
            aria-label="Until date"
            className="h-7 min-w-0 flex-1 text-xs"
          />
        </div>
        <div className="flex justify-end gap-1 pt-1">
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={clear}>
            Clear
          </Button>
          <Button size="sm" className="h-7 text-xs" onClick={apply}>
            Apply
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}