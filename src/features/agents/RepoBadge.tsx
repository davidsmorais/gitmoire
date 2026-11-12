import { cn } from '@darkmagicstudios/design-system';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { useRepoAccentColor } from '@/features/settings/useRepoAccentColor';
import { basename } from '@/shared/utils';

export const RepoBadge = ({ repoPath, className }: { repoPath: string; className?: string }) => {
  const logo = useProjects((s) => logoFromMap(s.logos, repoPath));
  const accent = useRepoAccentColor(repoPath);
  return (
    <span className={cn('flex min-w-0 items-center gap-1', className)}>
      {logo && <img src={logo} alt="" className="size-3.5 shrink-0 rounded-sm object-cover" />}
      <span
        className="min-w-0 truncate font-mono text-[10px] text-primary"
        style={accent ? { color: accent } : undefined}
      >
        {basename(repoPath)}
      </span>
    </span>
  );
};
