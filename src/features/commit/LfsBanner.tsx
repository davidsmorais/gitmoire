import { AlertTriangle, X } from 'lucide-react';
import { Button } from '@darkmagicstudios/design-system';
import { useRepo } from '@/features/repository/store';

export const LfsBanner = () => {
  const lfs = useRepo((s) => s.lfs);
  const dismissed = useRepo((s) => s.lfsBannerDismissed);
  const dismiss = useRepo((s) => s.dismissLfsBanner);
  if (dismissed || !lfs?.detected || lfs.available) return null;
  return (
    <div
      role="status"
      className="mx-2 mt-2 flex shrink-0 items-start gap-2 rounded-md border border-warning/30 bg-warning/10 px-2 py-1.5 text-xs text-warning"
    >
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        Git LFS detected but git-lfs is not installed — LFS files will be committed as raw blobs.
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Dismiss LFS warning"
        className="size-5 shrink-0"
        onClick={dismiss}
      >
        <X className="size-3" />
      </Button>
    </div>
  );
};
