import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { FileImage, FolderSearch, ImagePlus } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import type { RepoLogoSource } from '@darkmagicstudios/core';
import { ipc, pickFile } from '@/core/ipc';
import { useProjects } from './projectsStore';

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'ico'];
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

function isImagePath(path: string): boolean {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';
  return IMAGE_EXTENSIONS.includes(extension);
}

function dataUrlBytes(dataUrl: string): number {
  const payload = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor((payload.length * 3) / 4);
}

interface LogoSelection {
  source: RepoLogoSource;
  sourcePath: string;
  dataUrl: string;
}

interface LogoPickerDialogProps {
  repo: { path: string; name: string } | null;
  onClose: () => void;
}

export function LogoPickerDialog({ repo, onClose }: LogoPickerDialogProps) {
  const setLogo = useProjects((s) => s.setLogo);
  const [mode, setMode] = useState<'file' | 'repo'>('file');
  const [images, setImages] = useState<string[]>([]);
  const [selection, setSelection] = useState<LogoSelection | null>(null);
  const [busy, setBusy] = useState(false);

  const open = repo !== null;

  useEffect(() => {
    if (!repo) return;
    setMode('file');
    setImages([]);
    setSelection(null);
    setBusy(false);
    let cancelled = false;
    void ipc
      .repoImages(repo.path)
      .then((list) => {
        if (!cancelled) setImages(list);
      })
      .catch(() => {
        if (!cancelled) setImages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [repo]);

  const accept = (next: LogoSelection): boolean => {
    if (dataUrlBytes(next.dataUrl) > MAX_LOGO_BYTES) {
      toast.error('That image is larger than 2 MB. Choose a smaller file.');
      return false;
    }
    setSelection(next);
    return true;
  };

  const chooseFile = async () => {
    if (!repo) return;
    const picked = await pickFile('Choose a logo image');
    if (!picked) return;
    if (!isImagePath(picked)) {
      toast.error('Choose an image file (png, jpg, gif, webp, or svg).');
      return;
    }
    setBusy(true);
    try {
      const dataUrl = await ipc.imageDataUrl(picked, null);
      accept({ source: 'file', sourcePath: picked, dataUrl });
    } catch (error) {
      toast.error(`Could not read image: ${(error as { message?: string }).message ?? error}`);
    } finally {
      setBusy(false);
    }
  };

  const chooseRepoImage = async (path: string) => {
    if (!repo) return;
    setBusy(true);
    try {
      const dataUrl = await ipc.imageDataUrl(path, repo.path);
      accept({ source: 'repo', sourcePath: path, dataUrl });
    } catch (error) {
      toast.error(`Could not read image: ${(error as { message?: string }).message ?? error}`);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!repo || !selection) return;
    setBusy(true);
    try {
      await setLogo(repo.path, selection.dataUrl, selection.source, selection.sourcePath);
      toast.success('Logo updated');
      onClose();
    } catch (error) {
      toast.error(`Could not save logo: ${(error as { message?: string }).message ?? error}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Project logo</DialogTitle>
          <DialogDescription>
            {repo
              ? `Choose a logo for ${repo.name}. It appears on that repository's tab.`
              : 'Choose a project logo.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            <Button
              variant={mode === 'file' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setMode('file')}
            >
              <FileImage className="size-3.5" /> From file…
            </Button>
            <Button
              variant={mode === 'repo' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setMode('repo')}
            >
              <FolderSearch className="size-3.5" /> From repository…
            </Button>
          </div>

          {mode === 'file' ? (
            <div className="flex items-center gap-3 rounded-md border border-dashed border-border-subtle bg-surface-raised/40 p-3">
              <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-primary/10 text-primary">
                {selection?.source === 'file' ? (
                  <img src={selection.dataUrl} alt="" className="size-10 object-cover" />
                ) : (
                  <ImagePlus className="size-4" />
                )}
              </span>
              <span
                className="min-w-0 flex-1 truncate font-mono text-[11px] text-faint"
                title={selection?.source === 'file' ? selection.sourcePath : undefined}
              >
                {selection?.source === 'file' ? selection.sourcePath : 'No file selected'}
              </span>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => void chooseFile()}>
                {busy ? <Spinner className="size-3.5" /> : <FileImage className="size-3.5" />} Choose file…
              </Button>
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto rounded-md border border-border-subtle">
              {images.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-faint">
                  No images found in this repository.
                </p>
              ) : (
                images.map((image) => {
                  const active = selection?.source === 'repo' && selection.sourcePath === image;
                  return (
                    <button
                      key={image}
                      type="button"
                      disabled={busy}
                      onClick={() => void chooseRepoImage(image)}
                      className={cn(
                        'flex w-full items-center gap-2 px-3 py-2 text-left transition-colors disabled:opacity-50',
                        active
                          ? 'bg-primary/10 text-foreground'
                          : 'text-muted hover:bg-surface-raised hover:text-foreground',
                      )}
                    >
                      <ImagePlus className="size-3.5 shrink-0 text-faint" />
                      <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={image}>
                        {image}
                      </span>
                      {active && selection && (
                        <img
                          src={selection.dataUrl}
                          alt=""
                          className="size-6 shrink-0 rounded-sm object-cover"
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}

          {selection && (
            <div className="flex items-center gap-3 rounded-md bg-surface-raised/60 p-3">
              <img
                src={selection.dataUrl}
                alt="Logo preview"
                className="size-12 shrink-0 rounded-md border border-border object-cover"
              />
              <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted">
                Preview for <span className="font-medium text-foreground">{repo?.name}</span>.
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!selection || busy} onClick={() => void confirm()}>
            {busy ? <Spinner className="text-primary-foreground" /> : null}
            Save logo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
