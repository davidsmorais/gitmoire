import { useRef, useState, type MouseEvent } from 'react';
import { cn } from '@darkmagicstudios/design-system';

export const InlineRename = ({
  initial,
  onCommit,
  onCancel,
  className,
  placeholder = 'Session name (empty resets)',
  ariaLabel = 'Session name',
}: {
  initial: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}) => {
  const [value, setValue] = useState(initial);
  const settled = useRef(false);

  const commit = () => {
    if (settled.current) return;
    settled.current = true;
    onCommit(value.trim());
  };

  const cancel = () => {
    if (settled.current) return;
    settled.current = true;
    onCancel();
  };

  return (
    <input
      autoFocus
      aria-label={ariaLabel}
      value={value}
      placeholder={placeholder}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onMouseDown={(e: MouseEvent) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') commit();
        else if (e.key === 'Escape') cancel();
      }}
      className={cn(
        'h-5 w-full min-w-0 rounded-sm border border-border bg-surface px-1 text-xs text-foreground outline-none focus:border-primary',
        className,
      )}
    />
  );
};
