import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { CommitPrefixList } from '@darkmagicstudios/core';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn,
} from '@darkmagicstudios/design-system';

const NONE = '__none__';

export interface CommitPrefixPickerHandle {
  focusFirst: () => void;
}

interface CommitPrefixPickerProps {
  lists: CommitPrefixList[];
  selections: string[];
  onChange: (listIndex: number, value: string) => void;
  onDone: () => void;
}

export const CommitPrefixPicker = forwardRef<CommitPrefixPickerHandle, CommitPrefixPickerProps>(
  function CommitPrefixPicker({ lists, selections, onChange, onDone }, ref) {
    const [openIndex, setOpenIndex] = useState<number | null>(null);
    const triggers = useRef<Array<HTMLButtonElement | null>>([]);

    const focusAndOpen = useCallback((index: number) => {
      setOpenIndex(index);
      requestAnimationFrame(() => triggers.current[index]?.focus());
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        focusFirst: () => {
          if (lists.length > 0) focusAndOpen(0);
          else onDone();
        },
      }),
      [lists.length, focusAndOpen, onDone],
    );

    const handleSelect = (index: number, value: string) => {
      const isNone = value === NONE;
      onChange(index, isNone ? '' : value);
      const next = index + 1;
      if (next < lists.length) {
        focusAndOpen(next);
        return;
      }
      setOpenIndex(null);
      requestAnimationFrame(() => onDone());
    };

    return (
      <div className="flex flex-wrap items-center gap-1.5 px-3 pb-1.5 pt-2">
        {lists.map((list, index) => {
          const value = selections[index] ?? '';
          const label = list.name.trim() || `List ${index + 1}`;
          const values = list.values.filter((entry) => entry.trim().length > 0);
          return (
            <DropdownMenu
              key={list.id}
              open={openIndex === index}
              onOpenChange={(open) => {
                if (open) focusAndOpen(index);
                else setOpenIndex((prev) => (prev === index ? null : prev));
              }}
            >
              <DropdownMenuTrigger asChild>
                <button
                  ref={(el) => {
                    triggers.current[index] = el;
                  }}
                  type="button"
                  aria-label={label}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setOpenIndex(null);
                      onDone();
                    }
                  }}
                  className={cn(
                    'flex h-6 items-center gap-1 rounded-md border px-2 font-mono text-xs transition-colors',
                    'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
                    value
                      ? 'border-primary/50 bg-primary/15 text-foreground'
                      : 'border-dashed border-border text-muted hover:border-primary/40 hover:bg-surface-raised hover:text-foreground',
                  )}
                >
                  <span className="max-w-40 truncate">{value || label}</span>
                  <ChevronDown className="size-3 shrink-0 opacity-60" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-72 overflow-y-auto font-mono"
                onCloseAutoFocus={(e) => e.preventDefault()}
                onEscapeKeyDown={() => requestAnimationFrame(() => triggers.current[index]?.focus())}
              >
                <DropdownMenuItem onSelect={() => handleSelect(index, NONE)}>
                  <span className="flex size-3.5 items-center justify-center">
                    {!value && <Check className="size-3.5" />}
                  </span>
                  No {label.toLowerCase()}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {values.map((entry) => (
                  <DropdownMenuItem
                    key={entry}
                    className={value === entry ? '[&_svg]:text-primary' : undefined}
                    onSelect={() => handleSelect(index, entry)}
                  >
                    <span className="flex size-3.5 items-center justify-center">
                      {value === entry && <Check className="size-3.5" />}
                    </span>
                    <span className="max-w-56 truncate">{entry}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        })}
      </div>
    );
  },
);
