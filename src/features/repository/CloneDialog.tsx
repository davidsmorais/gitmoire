import { failToast, BUSY } from '@/shared/copy';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { FolderOpen } from 'lucide-react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@darkmagicstudios/design-system';
import { ipc, listen, pickDirectory } from '@/core/ipc';
import { useProjects } from '@/features/home/projectsStore';
import { useSettings } from '@/features/settings/store';
import { useUi, type ClonePreset, type DialogContext } from '@/features/ui/store';
import { GithubClonePanel } from './GithubClonePanel';

type CloneSource = 'github' | 'url';

function clonePreset(ctx: DialogContext): ClonePreset | null {
  if (!ctx || typeof ctx === 'string' || !('url' in ctx) || !('into' in ctx)) return null;
  return ctx as ClonePreset;
}

function defaultDestination(
  presetInto: string | undefined,
  directories: { path: string }[],
  worktreeRoot: string | null,
): string {
  if (presetInto?.trim()) return presetInto;
  if (directories[0]?.path) return directories[0].path;
  if (worktreeRoot?.trim()) return worktreeRoot.trim();
  return '';
}

export function CloneDialog({ onCloned }: { onCloned: (path: string) => void }) {
  const { dialog, dialogContext, closeDialog } = useUi();
  const directories = useProjects((s) => s.directories);
  const worktreeRoot = useSettings((s) => s.worktreeRoot);
  const open = dialog === 'clone';
  const [source, setSource] = useState<CloneSource>('github');
  const [url, setUrl] = useState('');
  const [into, setInto] = useState('');
  const [branch, setBranch] = useState('');
  const [depth, setDepth] = useState('');
  const [initSubmodules, setInitSubmodules] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    if (!open) {
      setSource('github');
      setUrl('');
      setInto('');
      setBranch('');
      setDepth('');
      setInitSubmodules(false);
      setProgress(null);
      return;
    }
    const preset = clonePreset(dialogContext);
    setInto(defaultDestination(preset?.into, directories, worktreeRoot));
    if (preset) {
      setUrl(preset.url);
      setBranch(preset.branch ?? '');
      if (preset.url) setSource('url');
    }
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void listen('clone-progress', (pct) => setProgress(pct as number)).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [open, dialogContext, directories, worktreeRoot]);

  const clone = async () => {
    if (progress !== null || !url.trim() || !into.trim()) return;
    setProgress(0);
    try {
      const name = url.trim().replace(/\.git$/, '').split('/').pop() ?? 'repository';
      const target = `${into.replace(/\/$/, '')}/${name}`;
      const depthValue = depth.trim();
      let depthNum: number | null = null;
      if (depthValue) {
        const parsed = Number.parseInt(depthValue, 10);
        if (!Number.isFinite(parsed) || parsed < 1) {
          failToast('Clone', new Error('Depth must be a positive integer or left blank for a full clone'));
          setProgress(null);
          return;
        }
        depthNum = parsed;
      }
      const path = await ipc.cloneRepository(
        url.trim(),
        target,
        branch.trim() || null,
        depthNum,
        initSubmodules,
      );
      toast.success('Repository cloned');
      closeDialog();
      onCloned(path);
    } catch (error) {
      failToast('Clone', error);
      setProgress(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Clone repository</DialogTitle>
          <DialogDescription>
            Pick a repository from GitHub or paste a URL. Clones into a subfolder of your destination
            path.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            <Input
              placeholder="Destination folder"
              value={into}
              onChange={(e) => setInto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void clone();
              }}
            />
            <Button
              variant="secondary"
              size="icon"
              aria-label="Browse destination"
              onClick={async () => {
                const dir = await pickDirectory('Choose destination folder');
                if (dir) setInto(dir);
              }}
            >
              <FolderOpen />
            </Button>
          </div>
          <Tabs value={source} onValueChange={(v) => setSource(v as CloneSource)}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="github">GitHub</TabsTrigger>
              <TabsTrigger value="url">URL</TabsTrigger>
            </TabsList>
            <TabsContent value="github" className="mt-3">
              <GithubClonePanel selectedUrl={url} onSelectUrl={setUrl} />
            </TabsContent>
            <TabsContent value="url" className="mt-3 flex flex-col gap-3">
              <Input
                autoFocus={source === 'url'}
                placeholder="git@github.com:user/repo.git"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void clone();
                }}
              />
              <Input
                placeholder="Branch (optional)"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void clone();
                }}
              />
            </TabsContent>
          </Tabs>
          {source === 'github' && (
            <Input
              placeholder="Branch (optional)"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void clone();
              }}
            />
          )}
          <div className="flex flex-col gap-2">
            <Input
              placeholder="Shallow depth (optional, e.g. 1)"
              value={depth}
              onChange={(e) => setDepth(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void clone();
              }}
            />
            <label className="flex cursor-pointer items-center gap-2 text-sm text-muted">
              <Checkbox checked={initSubmodules} onCheckedChange={(v) => setInitSubmodules(v === true)} />
              Initialize and clone submodules
            </label>
          </div>
          {progress !== null && (
            <div className="flex flex-col gap-1">
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-raised">
                <div
                  className={`h-full rounded-full bg-primary transition-[width] duration-300 ${progress === 0 ? 'animate-pulse' : ''}`}
                  style={{ width: `${Math.max(4, progress)}%` }}
                />
              </div>
              <span className="text-xs text-muted">
                {progress === 0 ? BUSY.connecting : `Cloning… ${Math.round(progress)}%`}
              </span>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={closeDialog}>
            Cancel
          </Button>
          <Button onClick={() => void clone()} disabled={progress !== null || !url.trim() || !into.trim()}>
            {progress !== null ? <Spinner className="text-primary-foreground" /> : null}
            Clone
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
