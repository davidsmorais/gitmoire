import { cn } from '@darkmagicstudios/design-system';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { basename } from '@/shared/utils';

export const RepoBadge = ({ repoPath, className }: { repoPath: string; className?: string }) => {
  const logo = useProjects((s) => logoFromMap(s.logos, repoPath));
  return (
    <span className={cn('flex min-w-0 items-center gap-1', className)}>
      {logo && <img src={logo} alt="" className="size-3.5 shrink-0 rounded-sm object-cover" />}
      <span className="min-w-0 truncate font-mono text-[10px] text-primary">{basename(repoPath)}</span>
    </span>
  );
};
