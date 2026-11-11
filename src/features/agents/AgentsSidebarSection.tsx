import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';

export function AgentsSidebarSection({
  icon,
  title,
  count,
  open,
  onToggle,
  action,
  children,
  className,
}: {
  icon: ReactNode;
  title: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-h-0 flex-col', className)} role="region" aria-label={title}>
      <div className="group flex shrink-0 items-center gap-1.5 border-b border-border-subtle px-3 py-2">
        <button
          type="button"
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          onClick={onToggle}
        >
          <ChevronRight
            className={cn('size-3.5 shrink-0 text-muted transition-transform duration-150', open && 'rotate-90')}
          />
          {icon}
          <span className="truncate text-xs font-semibold uppercase tracking-wide text-muted">{title}</span>
          {count !== undefined && count > 0 && (
            <span className="rounded-sm bg-surface-raised px-1.5 font-mono text-[10px] text-faint">{count}</span>
          )}
        </button>
        {action}
      </div>
      {open && <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>}
    </div>
  );
}
