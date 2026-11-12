import { Columns2, FileText, Info, Rows3, SlidersHorizontal, Space, WholeWord, WrapText } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Hint,
  cn,
} from '@darkmagicstudios/design-system';
import { useUi } from '@/features/ui/store';

const keepOpen = (event: Event) => event.preventDefault();

function MenuNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-1 mb-0.5 mt-1 flex items-start gap-2 rounded-md bg-surface-raised px-2 py-1.5 text-[11px] leading-snug text-muted">
      <Info className="mt-px size-3.5 shrink-0 text-faint" />
      <span>{children}</span>
    </div>
  );
}

export function DiffViewControls({
  wrapDisabled = false,
  notes,
}: {
  wrapDisabled?: boolean;
  notes?: React.ReactNode;
}) {
  const diffView = useUi((s) => s.diffView);
  const setDiffView = useUi((s) => s.setDiffView);
  const wordDiff = useUi((s) => s.wordDiff);
  const setWordDiff = useUi((s) => s.setWordDiff);
  const ignoreWhitespace = useUi((s) => s.ignoreWhitespace);
  const setIgnoreWhitespace = useUi((s) => s.setIgnoreWhitespace);
  const fullFileDiff = useUi((s) => s.fullFileDiff);
  const setFullFileDiff = useUi((s) => s.setFullFileDiff);
  const wrapLines = useUi((s) => s.wrapLines);
  const setWrapLines = useUi((s) => s.setWrapLines);
  return (
    <>
      <Hint label="Inline diff">
        <Button
          variant="ghost"
          size="sm"
          aria-label="Inline diff"
          aria-pressed={diffView === 'inline'}
          className={cn('h-7 gap-1.5 px-2', diffView === 'inline' && 'bg-surface-raised text-foreground')}
          onClick={() => setDiffView('inline')}
        >
          <Rows3 className="size-3.5" />
          Inline
        </Button>
      </Hint>
      <Hint label="Side-by-side diff">
        <Button
          variant="ghost"
          size="sm"
          aria-label="Side-by-side diff"
          aria-pressed={diffView === 'split'}
          className={cn('h-7 gap-1.5 px-2', diffView === 'split' && 'bg-surface-raised text-foreground')}
          onClick={() => setDiffView('split')}
        >
          <Columns2 className="size-3.5" />
          Split
        </Button>
      </Hint>
      <DropdownMenu>
        <Hint
          label={
            ignoreWhitespace
              ? 'View options. Whitespace is ignored, so hunk and line staging are off: these hunks are not the patch git would apply.'
              : 'View options'
          }
        >
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="View options"
              className={cn((wordDiff || wrapLines || fullFileDiff || ignoreWhitespace) && 'text-primary')}
            >
              <SlidersHorizontal className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel>View options</DropdownMenuLabel>
          <DropdownMenuCheckboxItem
            checked={wordDiff}
            onSelect={keepOpen}
            onCheckedChange={(v) => setWordDiff(v === true)}
          >
            <WholeWord className="size-3.5 shrink-0 text-muted" />
            Word diff
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={ignoreWhitespace}
            onSelect={keepOpen}
            onCheckedChange={(v) => setIgnoreWhitespace(v === true)}
          >
            <Space className="size-3.5 shrink-0 text-muted" />
            Ignore whitespace
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={wrapLines}
            disabled={wrapDisabled}
            onSelect={keepOpen}
            onCheckedChange={(v) => setWrapLines(v === true)}
          >
            <WrapText className="size-3.5 shrink-0 text-muted" />
            Wrap long lines
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={fullFileDiff}
            onSelect={keepOpen}
            onCheckedChange={(v) => setFullFileDiff(v === true)}
          >
            <FileText className="size-3.5 shrink-0 text-muted" />
            Show whole file
          </DropdownMenuCheckboxItem>
          {notes}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

export { MenuNote };
