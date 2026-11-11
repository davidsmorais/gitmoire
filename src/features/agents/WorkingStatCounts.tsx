import { cn } from '@darkmagicstudios/design-system';

export function WorkingStatCounts({
  additions,
  deletions,
  className,
}: {
  additions: number;
  deletions: number;
  className?: string;
}) {
  if (additions === 0 && deletions === 0) return null;
  return (
    <span className={cn('flex shrink-0 items-center gap-1 font-mono text-[10px]', className)}>
      {additions > 0 && <span className="text-success">+{additions}</span>}
      {deletions > 0 && <span className="text-danger">−{deletions}</span>}
    </span>
  );
}
