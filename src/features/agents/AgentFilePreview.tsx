import { FileDiff, X } from 'lucide-react';
import { Button, Hint } from '@darkmagicstudios/design-system';
import { FileIcon } from '@/components/FileIcon';
import { EditorPanel } from '@/features/editor/EditorPanel';
import { useRepo } from '@/features/repository/store';
import { basename, dirname } from '@/shared/utils';
import type { AgentsFilePreviewTarget } from './filePreview';
import { openWorkingFileDiff } from './openRowTarget';
import { refreshWorkingStat } from './useWorkingStat';

export function AgentFilePreview({
  target,
  onClose,
}: {
  target: AgentsFilePreviewTarget;
  onClose: () => void;
}) {
  const saved = () => {
    void refreshWorkingStat(target.repoPath);
    const repo = useRepo.getState();
    if (repo.repo?.path === target.repoPath) void repo.refreshStatus();
  };

  return (
    <section
      aria-label={`Preview of ${target.file}`}
      className="flex h-full min-h-0 flex-col border-l border-border-subtle bg-background"
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border-subtle bg-surface/30 px-3">
        <FileIcon path={target.file} className="size-4" />
        <span className="max-w-[45%] shrink-0 truncate text-xs font-medium" title={target.file}>
          {basename(target.file)}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-faint" title={target.file}>
          {dirname(target.file)}
        </span>
        <Hint label="Show diff">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6"
            aria-label={`Show diff for ${target.file}`}
            onClick={() =>
              void openWorkingFileDiff(target.repoPath, {
                path: target.file,
                staged: target.staged,
                unstaged: target.unstaged,
              })
            }
          >
            <FileDiff className="size-3.5" />
          </Button>
        </Hint>
        <Hint label="Close preview">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6"
            aria-label="Close file preview"
            onClick={onClose}
          >
            <X className="size-3.5" />
          </Button>
        </Hint>
      </div>
      <div className="min-h-0 flex-1">
        <EditorPanel
          file={target.file}
          repoPath={target.repoPath}
          onClose={onClose}
          onSaved={saved}
        />
      </div>
    </section>
  );
}
