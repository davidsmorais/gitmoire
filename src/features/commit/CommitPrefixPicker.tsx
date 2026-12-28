import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus } from 'lucide-react';
import type { CommitPrefixList } from '@darkmagicstudios/core';
import { cn } from '@darkmagicstudios/design-system';

type PrefixOption =
  | { kind: 'none' }
  | { kind: 'value'; value: string }
  | { kind: 'create'; value: string };

export interface CommitPrefixPickerHandle {
  focusFirst: () => void;
}

interface CommitPrefixPickerProps {
  lists: CommitPrefixList[];
  selections: string[];
  onChange: (listIndex: number, value: string) => void;
  onCreateValue: (listIndex: number, value: string) => void;
  onDone: () => void;
}

export const CommitPrefixPicker = forwardRef<CommitPrefixPickerHandle, CommitPrefixPickerProps>(
  function CommitPrefixPicker({ lists, selections, onChange, onCreateValue, onDone }, ref) {
    const [openIndex, setOpenIndex] = useState<number | null>(null);
    const [query, setQuery] = useState('');
    const [highlight, setHighlight] = useState(0);
    const inputs = useRef<Array<HTMLInputElement | null>>([]);
    const listbox = useRef<HTMLUListElement | null>(null);
    const [listboxAnchor, setListboxAnchor] = useState<DOMRect | null>(null);

    useLayoutEffect(() => {
      if (openIndex === null) {
        setListboxAnchor(null);
        return;
      }
      const input = inputs.current[openIndex];
      if (!input) return;
      const sync = () => setListboxAnchor(input.getBoundingClientRect());
      sync();
      window.addEventListener('scroll', sync, true);
      window.addEventListener('resize', sync);
      return () => {
        window.removeEventListener('scroll', sync, true);
        window.removeEventListener('resize', sync);
      };
    }, [openIndex]);

    useEffect(() => {
      if (openIndex === null || !listbox.current) return;
      const options = listbox.current.children;
      const option = options[Math.min(highlight, options.length - 1)] as HTMLElement | undefined;
      option?.scrollIntoView({ block: 'nearest' });
    }, [openIndex, highlight]);

    const listValues = useCallback(
      (index: number) => (lists[index]?.values ?? []).filter((entry) => entry.trim().length > 0),
      [lists],
    );

    const openList = useCallback(
      (index: number) => {
        setOpenIndex(index);
        setQuery('');
        const selected = selections[index] ?? '';
        const at = listValues(index).indexOf(selected);
        setHighlight(selected && at >= 0 ? at + 1 : 0);
      },
      [selections, listValues],
    );

    const focusAndOpen = useCallback(
      (index: number) => {
        openList(index);
        requestAnimationFrame(() => inputs.current[index]?.focus());
      },
      [openList],
    );

    const closeAndContinue = useCallback(
      (index: number) => {
        const next = index + 1;
        if (next < lists.length) {
          focusAndOpen(next);
          return;
        }
        setOpenIndex(null);
        requestAnimationFrame(() => onDone());
      },
      [lists.length, focusAndOpen, onDone],
    );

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

    const buildOptions = (index: number): PrefixOption[] => {
      const trimmed = query.trim();
      const needle = trimmed.toLowerCase();
      const values = listValues(index);
      const filtered = needle ? values.filter((entry) => entry.toLowerCase().includes(needle)) : values;
      const exact = needle.length > 0 && values.some((entry) => entry.toLowerCase() === needle);
      const options: PrefixOption[] = [];
      if (!needle) options.push({ kind: 'none' });
      for (const value of filtered) options.push({ kind: 'value', value });
      if (needle && !exact) options.push({ kind: 'create', value: trimmed });
      return options;
    };

    const activate = (index: number, option: PrefixOption) => {
      if (option.kind === 'none') onChange(index, '');
      else if (option.kind === 'value') onChange(index, option.value);
      else {
        onChange(index, option.value);
        onCreateValue(index, option.value);
      }
      closeAndContinue(index);
    };

    return (
      <div className="flex flex-wrap items-center gap-1.5 px-3 pb-1.5 pt-2">
        {lists.map((list, index) => {
          const value = selections[index] ?? '';
          const label = list.name.trim() || `List ${index + 1}`;
          const open = openIndex === index;
          const options = open ? buildOptions(index) : [];
          const active = Math.min(highlight, Math.max(options.length - 1, 0));
          const listId = `commit-prefix-${list.id}`;
          const displayed = open ? query : value;
          const chars = Math.min(Math.max((displayed || label).length, 4), 22);
          return (
            <div key={list.id} className="relative flex">
              <input
                ref={(el) => {
                  inputs.current[index] = el;
                }}
                role="combobox"
                aria-label={label}
                aria-expanded={open}
                aria-controls={open ? listId : undefined}
                aria-activedescendant={open ? `${listId}-${active}` : undefined}
                aria-autocomplete="list"
                spellCheck={false}
                autoComplete="off"
                value={displayed}
                placeholder={label}
                style={{ width: `calc(${chars}ch + 1.5rem)` }}
                onChange={(e) => {
                  if (!open) openList(index);
                  setQuery(e.target.value);
                  setHighlight(0);
                }}
                onFocus={() => {
                  if (!open) openList(index);
                }}
                onBlur={() => setOpenIndex((prev) => (prev === index ? null : prev))}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlight((current) => Math.min(current + 1, options.length - 1));
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlight((current) => Math.max(current - 1, 0));
                    return;
                  }
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const option = options[active];
                    if (option) activate(index, option);
                    else if (query.trim()) {
                      onChange(index, query.trim());
                      onCreateValue(index, query.trim());
                      closeAndContinue(index);
                    } else closeAndContinue(index);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    closeAndContinue(index);
                    return;
                  }
                  if (e.key === 'Tab') setOpenIndex(null);
                }}
                className={cn(
                  'h-6 rounded-md border bg-transparent pl-2 pr-6 font-mono text-xs outline-none transition-colors',
                  'placeholder:text-muted focus-visible:ring-2 focus-visible:ring-primary/60',
                  value
                    ? 'border-primary/50 bg-primary/15 text-foreground'
                    : 'border-dashed border-border text-muted hover:border-primary/40 hover:text-foreground',
                )}
              />
              <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 size-3 -translate-y-1/2 text-muted opacity-60" />
              {open &&
                listboxAnchor &&
                createPortal(
                  <ul
                    id={listId}
                    ref={listbox}
                    role="listbox"
                    aria-label={label}
                    onMouseDown={(e) => e.preventDefault()}
                    style={{
                      position: 'fixed',
                      left: listboxAnchor.left,
                      top: listboxAnchor.top - 4,
                      transform: 'translateY(-100%)',
                      width: '16rem',
                    }}
                    className="z-[200] max-h-64 overflow-y-auto rounded-lg border border-border bg-surface-overlay p-1 font-mono shadow-soft animate-slide-up"
                  >
                    {options.map((option, optionIndex) => (
                      <li
                        key={option.kind === 'none' ? 'none' : `${option.kind}:${option.value}`}
                        id={`${listId}-${optionIndex}`}
                        role="option"
                        aria-selected={
                          option.kind === 'none'
                            ? !value
                            : option.kind === 'value' && value === option.value
                        }
                        onMouseEnter={() => setHighlight(optionIndex)}
                        onClick={() => activate(index, option)}
                        className={cn(
                          'flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-xs text-foreground',
                          optionIndex === active && 'bg-surface-raised',
                        )}
                      >
                        {option.kind === 'none' ? (
                          <>
                            <span className="flex size-3.5 items-center justify-center">
                              {!value && <Check className="size-3.5" />}
                            </span>
                            <span className="truncate">No {label.toLowerCase()}</span>
                          </>
                        ) : option.kind === 'value' ? (
                          <>
                            <span className="flex size-3.5 items-center justify-center">
                              {value === option.value && <Check className="size-3.5 text-primary" />}
                            </span>
                            <span className="max-w-56 truncate">{option.value}</span>
                          </>
                        ) : (
                          <>
                            <span className="flex size-3.5 items-center justify-center">
                              <Plus className="size-3.5 text-primary" />
                            </span>
                            <span className="max-w-56 truncate">Add “{option.value}”</span>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>,
                  document.body,
                )}
            </div>
          );
        })}
      </div>
    );
  },
);
