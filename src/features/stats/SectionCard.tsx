import type { ReactNode } from 'react';

interface SectionCardProps {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}

export function SectionCard({ title, aside, children }: SectionCardProps) {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-lg border border-border-subtle p-3">
      <header className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {aside && <span className="text-xs text-faint">{aside}</span>}
      </header>
      {children}
    </section>
  );
}
