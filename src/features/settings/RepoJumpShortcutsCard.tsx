import { Keyboard } from 'lucide-react';
import { Kbd } from '@darkmagicstudios/design-system';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { jumpSlotForPath } from '@/features/repository/repoGroups';
import { formatCombo } from '@/shared/keymap';
import { SettingCard, SettingEmpty } from '@/features/settings/SettingCard';

export function RepoJumpShortcutsCard() {
  const shortcuts = useSettings((s) => s.repoJumpShortcuts);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const entries = Object.entries(shortcuts).sort(([, a], [, b]) => a - b);

  return (
    <SettingCard
      title="Repository jump shortcuts"
      description="Pinned mod+1…9 shortcuts for specific repositories. Assign them from a tab or recent-repo menu."
    >
      {entries.length === 0 ? (
        <SettingEmpty
          icon={<Keyboard className="size-4" />}
          title="No pinned jumps yet"
          description="Right-click a repository tab or pick Jump shortcut from a recent repository menu."
        />
      ) : (
        <ul className="divide-y divide-border-subtle rounded-md border border-border-subtle">
          {entries.map(([path, slot]) => {
            const label = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
            const openSlot = jumpSlotForPath(path, shortcuts, worktreeMainPaths);
            return (
              <li key={path} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
                <span className="hidden max-w-xs truncate font-mono text-[10px] text-faint sm:inline">
                  {path}
                </span>
                <span className="flex shrink-0 items-center gap-0.5">
                  {formatCombo(`mod+${openSlot ?? slot}`).map((cap, index) => (
                    <Kbd key={index}>{cap}</Kbd>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </SettingCard>
  );
}
