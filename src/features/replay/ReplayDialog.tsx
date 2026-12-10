import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Pause, Play } from 'lucide-react';
import { ReplayPlayer, type ReplayPlayerRef } from './ReplayPlayer';
import { buildReplayModel, mergeReplays, type Contributor, type ReplayCommit, type ReplayQuery } from '@darkmagicstudios/core';
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Spinner } from '@darkmagicstudios/design-system';
import { ipc, isTauri, saveFileDialog } from '@/core/ipc';
import { blobToBase64, downloadBlob, safeFileName } from '@/features/stats/exportFiles';
import { canExportMp4, renderReplayGif, renderReplayMp4, type ReplayFormat } from './exportReplay';
import { resolveReplayPalette } from './palette';
import { SLIDE_SECONDS } from './drawSlide';
import { loadReplaySlides } from './slides';
import type { StatsCard } from '@/features/stats/exportFiles';
import { Switch } from '@darkmagicstudios/design-system';
import { LogoPickerDialog } from '@/features/home/LogoPickerDialog';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { ShareThemePicker } from '@/features/stats/ShareThemePicker';
import { useShareTheme } from '@/features/stats/shareTheme';
import { GlobalScopePicker } from '@/features/stats/GlobalScopePicker';
import { ShareModeToggle, type ShareMode } from '@/features/stats/ShareModeToggle';
import { useGlobalCandidates } from '@/features/stats/useGlobalCandidates';
import { repoLabel } from '@/features/stats/dates';
import { AuthorFilter } from '@/features/stats/AuthorFilter';
import { authorsQuery, selectAuthors, useAuthorFilter } from '@/features/stats/authorFilterStore';
import { loadAvatarMap } from '@/features/stats/identityImages';
import { buildStatsQuery } from '@/features/stats/store';
import { buildReplayCaptions, scheduleCaptions, type ScheduledCaption } from './captions';
import { replayRangeLabel, replayStartOfYear, type ReplayRangeMode } from './rangeLabel';

const GLOBAL_REPO_CAP = 12;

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
type RangeMode = ReplayRangeMode;

const toEpoch = (date: string, endOfDay: boolean) => {
  if (!date) return undefined;
  const ms = Date.parse(`${date}T${endOfDay ? '23:59:59' : '00:00:00'}Z`);
  return Number.isNaN(ms) ? undefined : Math.floor(ms / 1000);
};

const loadLogo = (url: string): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });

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

export function ReplayDialog({ open, repoPath, title: repoTitle, initialMode = 'repo', onClose }: { open: boolean; repoPath: string | null; title: string; initialMode?: ShareMode; onClose: () => void }) {
  const player = useRef<ReplayPlayerRef>(null);
  const [scope, setScope] = useState<ShareMode>(repoPath ? initialMode : 'global');
  const { active: globalPaths } = useGlobalCandidates();
  const globalKey = globalPaths.slice(0, GLOBAL_REPO_CAP).join('\n');
  const global = scope === 'global';
  const title = global ? `${Math.min(globalPaths.length, GLOBAL_REPO_CAP)} repositories` : repoTitle;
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
  const theme = useShareTheme((state) => state.theme);
  const setTheme = useShareTheme((state) => state.setTheme);
  const logoUrl = useProjects((state) => (repoPath && !global ? logoFromMap(state.logos, repoPath) : undefined));
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const [logoPickerOpen, setLogoPickerOpen] = useState(false);
  const palette = useMemo(() => (open ? resolveReplayPalette(theme) : null), [open, theme]);
  const { width, height } = SIZES[size];
  const [withStats, setWithStats] = useState(true);
  const [withRecords, setWithRecords] = useState(true);
  const [contributors, setContributors] = useState<Contributor[]>([]);
  const [captions, setCaptions] = useState<ScheduledCaption[]>([]);
  const [avatars, setAvatars] = useState<Record<string, CanvasImageSource>>({});
  const [sourceLogos, setSourceLogos] = useState<Record<number, CanvasImageSource>>({});
  const logosMap = useProjects((state) => state.logos);
  const repoMode = Boolean(repoPath) && !global;
  const authors = useAuthorFilter(selectAuthors(repoMode ? repoPath : null));
  const authorsKey = authors.join(',');
  const [slideCards, setSlideCards] = useState<StatsCard[]>([]);
  const slides = withStats ? slideCards : [];
  const durationInFrames = seconds * FPS + slides.length * SLIDE_SECONDS * FPS;

  useEffect(() => {
    if (!open) return;
    const paths = global ? globalKey.split('\n').filter(Boolean) : repoPath ? [repoPath] : [];
    if (paths.length === 0) {
      setCommits(null);
      setError(global ? 'Pick at least one repository to replay.' : 'Open a repository to replay its history.');
      return;
    }
    let live = true;
    setCommits(null);
    setError(null);
    const request = global ? { ...query, from: undefined, to: undefined } : query;
    Promise.all(paths.map((path) => ipc.historyReplay(path, request)))
      .then((results) => live && setCommits(global ? mergeReplays(results.map((list, i) => ({ label: repoLabel(paths[i]), commits: list }))) : results[0]))
      .catch((err) => live && setError(err instanceof Error ? err.message : String(err?.message ?? err)));
    return () => {
      live = false;
    };
  }, [open, repoPath, query, global, globalKey]);

  useEffect(() => {
    if (open) setScope(repoPath ? initialMode : 'global');
  }, [open]);

  useEffect(() => {
    let live = true;
    void canExportMp4(width, height).then((ok) => live && setMp4Ready(ok));
    return () => {
      live = false;
    };
  }, [width, height]);

  useEffect(() => {
    let live = true;
    setLogo(null);
    if (open && logoUrl) void loadLogo(logoUrl).then((image) => live && setLogo(image));
    return () => {
      live = false;
    };
  }, [open, logoUrl]);

  useEffect(() => {
    if (!open || !global) {
      setSourceLogos({});
      return;
    }
    let live = true;
    const paths = globalKey.split('\n').filter(Boolean);
    void Promise.all(
      paths.map(async (path, index) => {
        const url = logoFromMap(logosMap, path);
        const image = url ? await loadLogo(url) : null;
        return image ? ([index, image] as const) : null;
      }),
    ).then((entries) => {
      if (!live) return;
      const map: Record<number, CanvasImageSource> = {};
      for (const entry of entries) if (entry) map[entry[0]] = entry[1];
      setSourceLogos(map);
    });
    return () => {
      live = false;
    };
  }, [open, global, globalKey, logosMap]);

  const rangeLabel = useMemo(() => replayRangeLabel(mode, query), [mode, query]);

  useEffect(() => {
    setSlideCards([]);
    if (!open) return;
    let live = true;
    const paths = global ? globalKey.split('\n').filter(Boolean) : [];
    loadReplaySlides({ mode: global ? 'global' : 'repo', repoPath, paths, since: query.since, until: query.until, rangeLabel, authors })
      .then((cards) => live && setSlideCards(cards))
      .catch(() => live && setSlideCards([]));
    return () => {
      live = false;
    };
  }, [open, repoPath, global, globalKey, query, rangeLabel, authorsKey]);

  useEffect(() => {
    if (!open || !repoMode || !repoPath) {
      setContributors([]);
      return;
    }
    let live = true;
    void ipc
      .statsRepo(repoPath, buildStatsQuery('all', false, undefined, query.since !== undefined || query.until !== undefined ? { since: query.since ?? null, until: query.until ?? null } : null))
      .then((stats) => live && setContributors(stats.contributors))
      .catch(() => live && setContributors([]));
    return () => {
      live = false;
    };
  }, [open, repoMode, repoPath, query.since, query.until]);

  const model = useMemo(() => (commits ? buildReplayModel(commits) : null), [commits]);
  const shownCaptions = useMemo(() => (withRecords && repoMode ? captions : []), [withRecords, repoMode, captions]);

  useEffect(() => {
    setCaptions([]);
    setAvatars({});
    if (!open || !repoMode || !repoPath || !model) return;
    let live = true;
    const base = buildStatsQuery('all', false, undefined, query.since !== undefined || query.until !== undefined ? { since: query.since ?? null, until: query.until ?? null } : null);
    ipc
      .statsRecords(repoPath, { ...base, authors: authorsQuery(authors) })
      .then(async (records) => {
        const scheduled = scheduleCaptions(buildReplayCaptions(records, seconds, { hideFiles: false, hideEmails: true }), model);
        const map = await loadAvatarMap(scheduled.flatMap((caption) => (caption.email ? [{ email: caption.email, oid: caption.oid ?? undefined }] : [])));
        if (!live) return;
        setCaptions(scheduled);
        setAvatars(map);
      })
      .catch(() => live && setCaptions([]));
    return () => {
      live = false;
    };
  }, [open, repoMode, repoPath, model, seconds, query.since, query.until, authorsKey]);

  const focusAuthors = useMemo(() => {
    if (!repoMode || authors.length === 0) return [];
    const wanted = new Set(authors.map((email) => email.toLowerCase()));
    return [...new Set(contributors.filter((person) => wanted.has(person.email.toLowerCase())).map((person) => person.name))];
  }, [repoMode, authorsKey, contributors]);

  const inputProps = useMemo(
    () => (model && palette ? { model, palette, title, logo, slides, captions: shownCaptions, avatars, focusAuthors, sourceLogos } : null),
    [model, palette, title, logo, slides, shownCaptions, avatars, focusAuthors, sourceLogos],
  );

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
    if (next === 'ytd') setQuery({ since: replayStartOfYear() });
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
          <ShareModeToggle value={scope} onChange={(mode) => { setScope(mode); if (mode === 'global' && mode !== scope && query.from) { setMode('all'); setQuery({}); } }} repoDisabled={!repoPath} disabled={busy} />
          {global && <GlobalScopePicker disabled={busy} />}
          {repoMode && repoPath && <AuthorFilter repoPath={repoPath} contributors={contributors} disabled={busy} />}
          <div
            className="relative mx-auto w-full overflow-hidden rounded-md border border-border bg-background"
            style={{ aspectRatio: `${width} / ${height}`, maxHeight: '52vh', maxWidth: `calc(52vh * ${width / height})` }}
          >
            {inputProps ? (
              model && model.nodes.length > 0 ? (
                <ReplayPlayer
                  ref={player}
                  {...inputProps}
                  durationInFrames={durationInFrames}
                  width={width}
                  height={height}
                  fps={FPS}
                  playbackRate={speed}
                  style={{ width: '100%', height: '100%' }}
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
                options={global ? (['all', 'ytd', 'dates'] as RangeMode[]) : (['all', 'ytd', 'dates', 'commits'] as RangeMode[])}
                render={(m) => (m === 'all' ? 'All history' : m === 'ytd' ? 'Year to date' : m === 'dates' ? 'Dates' : 'Commits')}
                onChange={applyRange}
                disabled={busy}
              />
              <p className="font-mono text-xs text-muted" data-testid="replay-range-label">{rangeLabel}</p>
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
          <label className="flex cursor-pointer items-center gap-2 text-xs">
            <Switch checked={withStats} disabled={busy} onCheckedChange={setWithStats} />
            End with {global ? 'global' : 'repo'} stats cards{slideCards.length ? ` (${slideCards.length})` : ''}
          </label>
          {repoMode && (
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <Switch checked={withRecords} disabled={busy} onCheckedChange={setWithRecords} />
              Show records during replay{captions.length ? ` (${captions.length})` : ''}
            </label>
          )}
          <ShareThemePicker value={theme} onChange={setTheme} disabled={busy} />
          {repoPath && !global && (
            <div className="flex items-center gap-2 text-xs text-muted">
              {logoUrl && <img src={logoUrl} alt="" className="size-6 rounded-sm object-contain" />}
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => setLogoPickerOpen(true)}>{logoUrl ? 'Change logo' : 'Pick a logo'}</Button>
              <span>The repository logo watermarks the replay.</span>
            </div>
          )}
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
      {repoPath && <LogoPickerDialog repo={logoPickerOpen ? { path: repoPath, name: repoTitle } : null} onClose={() => setLogoPickerOpen(false)} />}
    </Dialog>
  );
}
