import type { DragEvent, ReactNode } from 'react';
import { ChevronRight, GripVertical } from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';

export type SidebarDropPlacement = 'before' | 'after';

export function sectionDropPlacement(root: HTMLElement, clientY: number): SidebarDropPlacement {
  const header = root.querySelector('[data-sidebar-section-header]');
  const rect = (header instanceof HTMLElement ? header : root).getBoundingClientRect();
  return clientY < rect.top + rect.height / 2 ? 'before' : 'after';
}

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
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  dropPlacement,
  dragLabel,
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
  onDragStart?: (e: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: DragEvent<HTMLDivElement>) => void;
  onDragLeave?: (e: DragEvent<HTMLDivElement>) => void;
  onDrop?: (e: DragEvent<HTMLDivElement>) => void;
  dropPlacement?: SidebarDropPlacement | null;
  dragLabel?: string;
}) {
  return (
    <div
      className={cn('relative flex flex-col', open ? 'min-h-[5.5rem] shrink' : 'shrink-0', className)}
      role="region"
      aria-label={title}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {dropPlacement && (
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-1 z-20 h-0.5 rounded-full bg-primary',
            dropPlacement === 'before' ? 'top-0' : 'bottom-0',
          )}
        />
      )}
      <div
        data-sidebar-section-header
        className="group flex w-full shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted hover:bg-surface-raised"
        onContextMenu={onContextMenu}
      >
        {onDragStart && (
          <button
            type="button"
            draggable
            aria-label={dragLabel ?? `Drag ${title} to reorder`}
            title={dragLabel ?? 'Drag to reorder'}
            className="flex size-4 shrink-0 cursor-grab items-center justify-center text-faint opacity-0 transition-opacity hover:text-foreground active:cursor-grabbing group-hover:opacity-100"
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onClick={(e) => e.stopPropagation()}
          >
            <GripVertical className="size-3.5" />
          </button>
        )}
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
