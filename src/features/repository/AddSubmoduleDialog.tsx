import { failToast } from '@/shared/copy';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Spinner,
} from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { useRepo } from './store';
import { useUi } from '@/features/ui/store';

export function AddSubmoduleDialog({ onDone }: { onDone: () => Promise<void> }) {
  const { dialog, closeDialog } = useUi();
  const path = useRepo((s) => s.repo?.path ?? '');
  const open = dialog === 'addSubmodule';
  const [url, setUrl] = useState('');
  const [relPath, setRelPath] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setUrl('');
      setRelPath('');
      setBusy(false);
    }
  }, [open]);

  const submit = async () => {
    if (busy || !path || !url.trim() || !relPath.trim()) return;
    setBusy(true);
    try {
      await ipc.submoduleAdd(path, url.trim(), relPath.trim());
      toast.success('Submodule added');
      closeDialog();
      await onDone();
    } catch (error) {
      failToast('Add submodule', error);
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add submodule</DialogTitle>
          <DialogDescription>
            Registers a nested repository at a path relative to this repository and clones it into the worktree.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Input
            autoFocus
            placeholder="Remote URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
          />
          <Input
            placeholder="Path in repository (e.g. vendor/lib)"
            value={relPath}
            onChange={(e) => setRelPath(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={closeDialog}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy || !url.trim() || !relPath.trim()}>
            {busy ? <Spinner className="text-primary-foreground" /> : null}
            Add submodule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
