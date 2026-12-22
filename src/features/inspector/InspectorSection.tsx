import { ChevronRight } from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';

export function InspectorSection({
  title,
  count,
  open,
  onToggle,
  actions,
  children,
  className,
}: {
  title: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col', open ? 'min-h-0 flex-1 overflow-hidden' : 'shrink-0', className)}>
      <div className="group flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted hover:bg-surface-raised">
        <button
          className="flex min-w-0 flex-1 items-center gap-1.5"
          aria-expanded={open}
          onClick={onToggle}
        >
          <ChevronRight className={cn('size-3.5 shrink-0 transition-transform duration-150', open && 'rotate-90')} />
          <span className="truncate">{title}</span>
          {count !== undefined && <span className="text-faint">{count}</span>}
        </button>
        {actions}
      </div>
      {open && <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>}
    </div>
  );
}
