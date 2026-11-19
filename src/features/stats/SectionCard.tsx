import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';

interface SectionCardProps {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}

export function SectionCard({ title, aside, children }: SectionCardProps) {
  const [open, setOpen] = useState(true);
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-lg border border-border-subtle p-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-2 rounded-md text-left"
      >
        <h3 className="text-sm font-medium">{title}</h3>
        <span className="flex min-w-0 items-center gap-2 text-xs text-faint">
          {aside && <span className="truncate">{aside}</span>}
          <ChevronDown className={cn('size-3.5 shrink-0 transition-transform duration-200', !open && '-rotate-90')} />
        </span>
      </button>
      {open && children}
    </section>
  );
}
