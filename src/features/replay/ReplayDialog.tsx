import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Pause, Play } from 'lucide-react';
import { Player, type PlayerRef } from '@remotion/player';
import { buildReplayModel, type ReplayCommit, type ReplayQuery } from '@darkmagicstudios/core';
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Spinner } from '@darkmagicstudios/design-system';
import { ipc, isTauri, saveFileDialog } from '@/core/ipc';
import { blobToBase64, downloadBlob, safeFileName } from '@/features/stats/exportFiles';
import { ReplayComposition } from './ReplayComposition';
import { canExportMp4, renderReplayGif, renderReplayMp4, type ReplayFormat } from './exportReplay';
import { resolveReplayPalette } from './palette';

const FPS = 30;
const LENGTHS = [10, 20, 30, 60] as const;
const SPEEDS = [0.5, 1, 2, 4] as const;
const SIZES = {
  '720p': { width: 1280, height: 720, label: '1280×720' },
  '1080p': { width: 1920, height: 1080, label: '1920×1080' },
  square: { width: 1080, height: 1080, label: '1080×1080' },
  portrait: { width: 1080, height: 1920, label: '1080×1920' },
} as const;
type SizeKey = keyof typeof SIZES;
type RangeMode = 'all' | 'dates' | 'commits';

const toEpoch = (date: string, endOfDay: boolean) => {
  if (!date) return undefined;
  const ms = Date.parse(`${date}T${endOfDay ? '23:59:59' : '00:00:00'}Z`);
  return Number.isNaN(ms) ? undefined : Math.floor(ms / 1000);
};

const formatTime = (frame: number) => {
  const seconds = Math.floor(frame / FPS);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  render,
  disabled,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
  render?: (value: T) => string;
  disabled?: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-1" aria-label={label}>
      <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {options.map((option) => (
          <Button
            key={String(option)}
            size="sm"
            variant={option === value ? 'default' : 'secondary'}
            aria-pressed={option === value}
            disabled={disabled}
            onClick={() => onChange(option)}
          >
            {render ? render(option) : String(option)}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

export function ReplayDialog({ open, repoPath, title, onClose }: { open: boolean; repoPath: string | null; title: string; onClose: () => void }) {
  const player = useRef<PlayerRef>(null);
  const abort = useRef<AbortController | null>(null);
  const [mode, setMode] = useState<RangeMode>('all');
  const [since, setSince] = useState('');
  const [until, setUntil] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [query, setQuery] = useState<ReplayQuery>({});
  const [commits, setCommits] = useState<ReplayCommit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState<(typeof LENGTHS)[number]>(20);
  const [size, setSize] = useState<SizeKey>('720p');
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [playing, setPlaying] = useState(false);
  const [frame, setFrame] = useState(0);
  const [mp4Ready, setMp4Ready] = useState(false);
  const [exporting, setExporting] = useState<{ format: ReplayFormat; progress: number } | null>(null);
  const palette = useMemo(() => (open ? resolveReplayPalette() : null), [open]);
  const { width, height } = SIZES[size];
  const durationInFrames = seconds * FPS;

  useEffect(() => {
    if (!open) return;
    if (!repoPath) {
      setCommits(null);
      setError('Open a repository to replay its history.');
      return;
    }
    let live = true;
    setCommits(null);
    setError(null);
    ipc
      .historyReplay(repoPath, query)
      .then((result) => live && setCommits(result))
      .catch((err) => live && setError(err instanceof Error ? err.message : String(err?.message ?? err)));
    return () => {
      live = false;
    };
  }, [open, repoPath, query]);

  useEffect(() => {
    let live = true;
    void canExportMp4(width, height).then((ok) => live && setMp4Ready(ok));
    return () => {
      live = false;
    };
  }, [width, height]);

  const model = useMemo(() => (commits ? buildReplayModel(commits) : null), [commits]);
  const inputProps = useMemo(() => (model && palette ? { model, palette, title } : null), [model, palette, title]);

  useEffect(() => {
    const ref = player.current;
    if (!ref) return;
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    ref.addEventListener('frameupdate', onFrame);
    ref.addEventListener('play', onPlay);
    ref.addEventListener('pause', onPause);
    ref.addEventListener('ended', onPause);
    return () => {
      ref.removeEventListener('frameupdate', onFrame);
      ref.removeEventListener('play', onPlay);
      ref.removeEventListener('pause', onPause);
      ref.removeEventListener('ended', onPause);
    };
  }, [inputProps]);

  useEffect(() => {
    setFrame((f) => Math.min(f, durationInFrames - 1));
  }, [durationInFrames]);

  const applyRange = (next: RangeMode) => {
    setMode(next);
    if (next === 'all') setQuery({});
    if (next === 'dates') setQuery({ since: toEpoch(since, false), until: toEpoch(until, true) });
    if (next === 'commits') setQuery({ from: from.trim() || undefined, to: to.trim() || undefined });
  };

  const close = () => {
    if (exporting) return;
    player.current?.pause();
    onClose();
  };

  const exportAs = async (format: ReplayFormat) => {
    if (!inputProps) return;
    player.current?.pause();
    const controller = new AbortController();
    abort.current = controller;
    setExporting({ format, progress: 0 });
    try {
      const render = format === 'gif' ? renderReplayGif : renderReplayMp4;
      const blob = await render({
        ...inputProps,
        width,
        height,
        fps: FPS,
        durationInFrames,
        signal: controller.signal,
        onProgress: (progress) => setExporting({ format, progress }),
      });
      const fileName = `${safeFileName(title)}-replay.${format}`;
      if (isTauri()) {
        const chosen = await saveFileDialog(fileName, format === 'gif' ? 'GIF animation' : 'MP4 video', [format]);
        if (!chosen) return;
        await ipc.writeFileBytes(chosen, await blobToBase64(blob));
        toast.success(`Replay saved as ${format.toUpperCase()}`);
      } else {
        downloadBlob(blob, fileName);
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        toast.error(`Replay export failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    } finally {
      abort.current = null;
      setExporting(null);
    }
  };

  const busy = exporting !== null;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Replay history</DialogTitle>
          <DialogDescription>Watch the commit graph conjure itself, then export it as a GIF or MP4.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div
            className="relative mx-auto w-full overflow-hidden rounded-md border border-border bg-background"
            style={{ aspectRatio: `${width} / ${height}`, maxHeight: '52vh', maxWidth: `calc(52vh * ${width / height})` }}
          >
            {inputProps ? (
              model && model.nodes.length > 0 ? (
                <Player
                  ref={player}
                  component={ReplayComposition}
                  inputProps={inputProps}
                  durationInFrames={durationInFrames}
                  compositionWidth={width}
                  compositionHeight={height}
                  fps={FPS}
                  playbackRate={speed}
                  style={{ width: '100%', height: '100%' }}
                  acknowledgeRemotionLicense
                  clickToPlay
                  initialFrame={Math.min(frame, durationInFrames - 1)}
                />
              ) : (
                <p className="flex h-full items-center justify-center text-sm text-muted">No commits in this range.</p>
              )
            ) : (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-muted">
                {error ? <span className="text-danger">{error}</span> : <><Spinner size={16} /> Summoning history…</>}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              aria-label={playing ? 'Pause replay' : 'Play replay'}
              disabled={!inputProps || busy}
              onClick={() => player.current?.toggle()}
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </Button>
            <input
              type="range"
              aria-label="Scrub replay"
              className="flex-1 accent-[hsl(var(--graph-0))]"
              min={0}
              max={durationInFrames - 1}
              value={frame}
              disabled={!inputProps || busy}
              onChange={(e) => {
                const next = Number(e.target.value);
                setFrame(next);
                player.current?.seekTo(next);
              }}
            />
            <span className="w-24 text-right font-mono text-xs text-muted" data-testid="replay-time">
              {formatTime(frame)} / {formatTime(durationInFrames)}
            </span>
          </div>
          {model?.sampled && (
            <p className="text-xs text-muted">
              Showing {model.nodes.length.toLocaleString()} landmark commits of {model.total.toLocaleString()} — merges, forks and tags are always kept.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Segmented<RangeMode>
                label="Range"
                value={mode}
                options={['all', 'dates', 'commits']}
                render={(m) => (m === 'all' ? 'All history' : m === 'dates' ? 'Dates' : 'Commits')}
                onChange={applyRange}
                disabled={busy}
              />
              {mode === 'dates' && (
                <div className="flex items-center gap-2">
                  <Input type="date" aria-label="Since" value={since} onChange={(e) => setSince(e.target.value)} />
                  <Input type="date" aria-label="Until" value={until} onChange={(e) => setUntil(e.target.value)} />
                  <Button size="sm" onClick={() => applyRange('dates')} disabled={busy}>Apply</Button>
                </div>
              )}
              {mode === 'commits' && (
                <div className="flex items-center gap-2">
                  <Input aria-label="From commit" placeholder="from (oid, tag, branch)" value={from} onChange={(e) => setFrom(e.target.value)} />
                  <Input aria-label="To commit" placeholder="to (default HEAD + refs)" value={to} onChange={(e) => setTo(e.target.value)} />
                  <Button size="sm" onClick={() => applyRange('commits')} disabled={busy}>Apply</Button>
                </div>
              )}
              <Segmented label="Speed" value={speed} options={SPEEDS} render={(v) => `${v}×`} onChange={setSpeed} disabled={busy} />
            </div>
            <div className="flex flex-col gap-2">
              <Segmented label="Length" value={seconds} options={LENGTHS} render={(v) => `${v}s`} onChange={setSeconds} disabled={busy} />
              <Segmented label="Size" value={size} options={Object.keys(SIZES) as SizeKey[]} render={(k) => SIZES[k].label} onChange={setSize} disabled={busy} />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
            {exporting ? (
              <>
                <span className="mr-auto flex items-center gap-2 text-xs text-muted" data-testid="replay-export-progress">
                  <Spinner size={14} /> Rendering {exporting.format.toUpperCase()} · {Math.round(exporting.progress * 100)}%
                </span>
                <Button size="sm" variant="secondary" onClick={() => abort.current?.abort()}>Cancel</Button>
              </>
            ) : (
              <>
                {!mp4Ready && <span className="mr-auto text-xs text-muted">MP4 needs WebCodecs H.264, which this webview lacks.</span>}
                <Button size="sm" variant="secondary" disabled={!inputProps || !model?.nodes.length} onClick={() => void exportAs('gif')}>Export GIF</Button>
                <Button size="sm" disabled={!inputProps || !model?.nodes.length || !mp4Ready} onClick={() => void exportAs('mp4')}>Export MP4</Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
