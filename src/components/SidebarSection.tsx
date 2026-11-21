import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';

export function SidebarSection({
  icon,
  title,
  count,
  open,
  onToggle,
  onContextMenu,
  action,
  children,
  className,
}: {
  icon: ReactNode;
  title: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn('flex flex-col', open ? 'min-h-[5.5rem] shrink' : 'shrink-0', className)}
      role="region"
      aria-label={title}
    >
      <div
        className="group flex w-full shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted hover:bg-surface-raised"
        onContextMenu={onContextMenu}
      >
        <button
          className="flex min-w-0 flex-1 items-center gap-1.5"
          aria-expanded={open}
          onClick={onToggle}
        >
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0 text-faint transition-transform duration-150',
              open && 'rotate-90',
            )}
          />
          {icon}
          <span className="truncate">{title}</span>
          {count !== undefined && count > 0 && (
            <span className="rounded-sm bg-surface px-1.5 font-mono text-[10px] text-faint">
              {count}
            </span>
          )}
        </button>
        {action && (
          <span className="opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
            {action}
          </span>
        )}
      </div>
      {open && <div className="mt-0.5 min-h-0 flex-1 overflow-y-auto pb-1">{children}</div>}
    </div>
  );
}

export function SidebarEmpty({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mx-1 mb-1 mt-0.5 flex flex-col gap-2 rounded-lg border border-dashed border-border-subtle bg-surface-raised/40 p-3">
      <div className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary [&_svg]:size-5">
          {icon}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs font-medium text-foreground">{title}</span>
          <span className="text-[11px] leading-relaxed text-muted">{description}</span>
        </span>
      </div>
      {action}
    </div>
  );
}
