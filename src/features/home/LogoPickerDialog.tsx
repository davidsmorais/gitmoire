import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileImage, FolderSearch, ImagePlus, Shapes, Sparkle } from 'lucide-react';
import * as lucideIcons from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Logo,
  GITMOIRE_PATH,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import type { RepoLogoSource } from '@darkmagicstudios/core';
import { ipc, pickFile } from '@/core/ipc';
import { useProjects } from './projectsStore';

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'ico'];
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

const COLOR_PRESETS = [
  '#a855f7',
  '#ec4899',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
];

const ICON_NAMES = [
  'FolderGit2',
  'Box',
  'Layers',
  'Star',
  'Zap',
  'Flame',
  'Gem',
  'Rocket',
  'Anchor',
  'Aperture',
  'Compass',
  'Cpu',
  'Database',
  'Globe',
  'Hexagon',
  'Leaf',
  'Moon',
  'Music',
  'Palette',
  'Send',
  'Shield',
  'Sparkles',
  'Terminal',
  'Triangle',
  'Trophy',
  'Umbrella',
  'Command',
  'Heart',
].filter((name) => name in lucideIcons);

function isImagePath(path: string): boolean {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';
  return IMAGE_EXTENSIONS.includes(extension);
}

function dataUrlBytes(dataUrl: string): number {
  const payload = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor((payload.length * 3) / 4);
}

function gitmoireDataUrl(color: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">` +
    `<path d="${GITMOIRE_PATH}" fill="${color}" fill-rule="evenodd"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function serializedIconDataUrl(container: HTMLElement | null): string | null {
  const svg = container?.querySelector('svg') ?? null;
  if (!svg) return null;
  const clone = svg.cloneNode(true) as SVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', '96');
  clone.setAttribute('height', '96');
  const text = new XMLSerializer().serializeToString(clone);
  return `data:image/svg+xml,${encodeURIComponent(text)}`;
}

interface LogoSelection {
  source: RepoLogoSource;
  sourcePath: string;
  dataUrl: string;
}

type LogoMode = 'gitmoire' | 'icon' | 'file' | 'repo';

interface LogoPickerDialogProps {
  repo: { path: string; name: string } | null;
  onClose: () => void;
}

export function LogoPickerDialog({ repo, onClose }: LogoPickerDialogProps) {
  const setLogo = useProjects((s) => s.setLogo);
  const [mode, setMode] = useState<LogoMode>('gitmoire');
  const [images, setImages] = useState<string[]>([]);
  const [selection, setSelection] = useState<LogoSelection | null>(null);
  const [busy, setBusy] = useState(false);
  const [gitmoireColor, setGitmoireColor] = useState(COLOR_PRESETS[0]);
  const [iconName, setIconName] = useState(ICON_NAMES[0] ?? 'Box');
  const [iconColor, setIconColor] = useState(COLOR_PRESETS[0]);
  const iconPreviewRef = useRef<HTMLSpanElement>(null);

  const open = repo !== null;
  const IconComponent = (lucideIcons as unknown as Record<string, React.ComponentType<{ size?: number; color?: string; className?: string }>>)[iconName];

  useEffect(() => {
    if (!repo) return;
    setMode('gitmoire');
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

  const saveDataUrl = async (source: RepoLogoSource, sourcePath: string, dataUrl: string) => {
    if (!repo) return;
    if (dataUrlBytes(dataUrl) > MAX_LOGO_BYTES) {
      toast.error('That image is larger than 2 MB. Choose a smaller file.');
      return;
    }
    setBusy(true);
    try {
      await setLogo(repo.path, dataUrl, source, sourcePath);
      toast.success('Logo updated');
      onClose();
    } catch (error) {
      toast.error(`Could not save logo: ${(error as { message?: string }).message ?? error}`);
    } finally {
      setBusy(false);
    }
  };

  const confirmBuiltin = () => {
    if (mode === 'gitmoire') {
      void saveDataUrl('gitmoire', `gitmoire:${gitmoireColor}`, gitmoireDataUrl(gitmoireColor));
      return;
    }
    if (mode === 'icon') {
      const dataUrl = serializedIconDataUrl(iconPreviewRef.current);
      if (!dataUrl) {
        toast.error('Could not render that icon. Try another one.');
        return;
      }
      void saveDataUrl('icon', `${iconName}:${iconColor}`, dataUrl);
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

  const builtinActive = mode === 'gitmoire' || mode === 'icon';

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
          <div className="flex flex-wrap gap-2">
            <Button
              variant={mode === 'gitmoire' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setMode('gitmoire')}
            >
              <Sparkle className="size-3.5" /> Gitmoire icon.
            </Button>
            <Button
              variant={mode === 'icon' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setMode('icon')}
            >
              <Shapes className="size-3.5" /> Icon library.
            </Button>
            <Button
              variant={mode === 'file' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setMode('file')}
            >
              <FileImage className="size-3.5" /> From file.
            </Button>
            <Button
              variant={mode === 'repo' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setMode('repo')}
            >
              <FolderSearch className="size-3.5" /> From repository.
            </Button>
          </div>

          {mode === 'gitmoire' && (
            <div className="flex flex-col gap-3 rounded-md border border-border-subtle bg-surface-raised/40 p-3">
              <div className="flex items-center gap-3">
                <span
                  className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface"
                  style={{ color: gitmoireColor }}
                >
                  <Logo size={36} className="text-current" />
                </span>
                <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted">
                  The gitmoire mark in any colour. It stays sharp at every size.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_PRESETS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Use colour ${color}`}
                    onClick={() => setGitmoireColor(color)}
                    className={cn(
                      'size-7 rounded-full ring-2 ring-offset-1 ring-offset-surface',
                      gitmoireColor === color ? 'ring-primary' : 'ring-transparent',
                    )}
                    style={{ backgroundColor: color }}
                  />
                ))}
                <input
                  type="color"
                  value={gitmoireColor}
                  onChange={(e) => setGitmoireColor(e.target.value)}
                  aria-label="Custom colour"
                  className="h-7 w-10 cursor-pointer rounded border border-border-subtle bg-surface"
                />
              </div>
            </div>
          )}

          {mode === 'icon' && (
            <div className="flex flex-col gap-3 rounded-md border border-border-subtle bg-surface-raised/40 p-3">
              <div className="flex items-center gap-3">
                <span
                  ref={iconPreviewRef}
                  className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface"
                >
                  {IconComponent && <IconComponent size={28} color={iconColor} />}
                </span>
                <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted">
                  An icon from the library with a colour overlay. Pick one below.
                </p>
              </div>
              <div className="grid max-h-40 grid-cols-7 gap-1 overflow-y-auto">
                {ICON_NAMES.map((name) => {
                  const Cmp = (lucideIcons as unknown as Record<string, React.ComponentType<{ size?: number; color?: string; className?: string }>>)[name];
                  if (!Cmp) return null;
                  const active = iconName === name;
                  return (
                    <button
                      key={name}
                      type="button"
                      title={name}
                      aria-label={`Use icon ${name}`}
                      onClick={() => setIconName(name)}
                      className={cn(
                        'flex size-10 items-center justify-center rounded-md border transition-colors',
                        active
                          ? 'border-primary bg-primary/10'
                          : 'border-transparent text-muted hover:bg-surface-raised hover:text-foreground',
                      )}
                    >
                      <Cmp size={18} color={active ? iconColor : undefined} />
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_PRESETS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Use colour ${color}`}
                    onClick={() => setIconColor(color)}
                    className={cn(
                      'size-7 rounded-full ring-2 ring-offset-1 ring-offset-surface',
                      iconColor === color ? 'ring-primary' : 'ring-transparent',
                    )}
                    style={{ backgroundColor: color }}
                  />
                ))}
                <input
                  type="color"
                  value={iconColor}
                  onChange={(e) => setIconColor(e.target.value)}
                  aria-label="Custom colour"
                  className="h-7 w-10 cursor-pointer rounded border border-border-subtle bg-surface"
                />
              </div>
            </div>
          )}

          {mode === 'file' && (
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
                {busy ? <Spinner className="size-3.5" /> : <FileImage className="size-3.5" />} Choose file.
              </Button>
            </div>
          )}

          {mode === 'repo' && (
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

          {selection && !builtinActive && (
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
          {builtinActive ? (
            <Button disabled={!repo || busy} onClick={confirmBuiltin}>
              {busy ? <Spinner className="text-primary-foreground" /> : null}
              Save logo
            </Button>
          ) : (
            <Button disabled={!selection || busy} onClick={() => void confirm()}>
              {busy ? <Spinner className="text-primary-foreground" /> : null}
              Save logo
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
