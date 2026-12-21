import { CaseSensitive, ChevronDown, ChevronUp, X } from 'lucide-react';
import { Button, Hint, Kbd, cn } from '@darkmagicstudios/design-system';
import { findMatchCounter } from '@/shared/inFileFind';

export interface FindBarProps {
  inputRef?: React.RefObject<HTMLInputElement>;
  query: string;
  onQueryChange: (value: string) => void;
  caseSensitive: boolean;
  onToggleCase: () => void;
  current: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  placeholder: string;
  scope?: string;
  className?: string;
}

export function FindBar({
  inputRef,
  query,
  onQueryChange,
  caseSensitive,
  onToggleCase,
  current,
  total,
  onPrev,
  onNext,
  onClose,
  placeholder,
  scope,
  className,
}: FindBarProps) {
  return (
    <div
      className={cn(
        'absolute z-20 flex items-center gap-1 rounded-md border border-border bg-surface-overlay py-1 pl-2 pr-1 shadow-soft',
        className,
      )}
      role="search"
    >
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (e.shiftKey) onPrev();
            else onNext();
          }
        }}
        placeholder={placeholder}
        autoFocus
        spellCheck={false}
        aria-label={placeholder}
        className="w-48 bg-transparent text-xs text-foreground outline-none placeholder:text-faint"
      />
      {query && scope && total > 0 && (
        <span className="shrink-0 rounded bg-surface-raised px-1 text-[10px] font-medium text-muted">
          {scope}
        </span>
      )}
      <span className="shrink-0 whitespace-nowrap px-1 text-[10px] tabular-nums text-muted">
        {findMatchCounter(query, current, total)}
      </span>
      <Hint label="Match case">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Match case"
          className={cn('size-6', caseSensitive && 'bg-surface-raised text-primary')}
          onClick={onToggleCase}
        >
          <CaseSensitive className="size-3.5" />
        </Button>
      </Hint>
      <Hint label="Previous match (⇧↩)">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Previous match"
          className="size-6"
          disabled={total === 0}
          onClick={onPrev}
        >
          <ChevronUp className="size-3.5" />
        </Button>
      </Hint>
      <Hint label="Next match (↩)">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Next match"
          className="size-6"
          disabled={total === 0}
          onClick={onNext}
        >
          <ChevronDown className="size-3.5" />
        </Button>
      </Hint>
      <Hint
        label={
          <span className="flex items-center gap-1">
            Close <Kbd>Esc</Kbd>
          </span>
        }
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close search"
          className="size-6"
          onClick={onClose}
        >
          <X className="size-3.5" />
        </Button>
      </Hint>
    </div>
  );
}
