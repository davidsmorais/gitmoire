import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Share2 } from 'lucide-react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Spinner, cn } from '@darkmagicstudios/design-system';
import { exportCardPng, exportPng, type ExportTarget } from './exportActions';
import { renderStatsCard, type StatsCardLayout } from './exportFiles';
import { buildWrappedCards, PRIVATE_WRAPPED, wrappedFileBase, type WrappedInput } from './wrapped';
import { Switch } from '@darkmagicstudios/design-system';
import { LogoPickerDialog } from '@/features/home/LogoPickerDialog';
import { ShareThemePicker } from './ShareThemePicker';
import { StatsRangeControl } from './StatsRangeControl';
import { repoLabel } from './dates';
import { useShareTheme } from './shareTheme';
import { GlobalScopePicker } from './GlobalScopePicker';
import { ShareModeToggle } from './ShareModeToggle';
import { AuthorFilter } from './AuthorFilter';
import { useWrappedExtras } from './useWrappedExtras';
import type { StatsTab } from './store';

const LAYOUT_CHOICES: {
  id: StatsCardLayout;
  name: string;
  hint: string;
  ratio: string;
}[] = [
  { id: 'landscape', name: 'Landscape', hint: 'X and link previews', ratio: '1200 × 630' },
  { id: 'square', name: 'Square', hint: 'Instagram grid posts', ratio: '1080 × 1080' },
  { id: 'portrait', name: 'Portrait', hint: 'Instagram feed photos', ratio: '1080 × 1350' },
];

interface ShareCardDialogProps {
  open: boolean;
  target: ExportTarget | null;
  rangeLabel: string;
  logoUrl?: string | null;
  wrapped?: Omit<WrappedInput, 'privacy'>;
  tab?: StatsTab;
  onTabChange?: (tab: StatsTab) => void;
  hasRepo?: boolean;
  pending?: boolean;
  onClose: () => void;
}

export function ShareCardDialog({ open, target, rangeLabel, logoUrl, wrapped: baseWrapped, tab, onTabChange, hasRepo, pending, onClose }: ShareCardDialogProps) {
  const [layout, setLayout] = useState<StatsCardLayout>('landscape');
  const [busy, setBusy] = useState(false);
  const [privacy, setPrivacy] = useState(PRIVATE_WRAPPED);
  const [index, setIndex] = useState(0);
  const [preview, setPreview] = useState<{ key: string; url: string } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [logoPickerOpen, setLogoPickerOpen] = useState(false);
  const theme = useShareTheme((state) => state.theme);
  const setTheme = useShareTheme((state) => state.setTheme);
  const touchStart = useRef<number | null>(null);
  const baseRepoPath = baseWrapped?.repoPath ?? null;
  const repoMode = tab !== 'global' && Boolean(baseRepoPath);
  const extras = useWrappedExtras(open && Boolean(baseWrapped), baseRepoPath, repoMode, baseWrapped?.repo ?? null);
  const wrapped = useMemo(
    () => baseWrapped ? { ...baseWrapped, repo: repoMode ? extras.repo ?? baseWrapped.repo : baseWrapped.repo, records: extras.records, identity: extras.identity, avatars: extras.avatars } : undefined,
    [baseWrapped, repoMode, extras.repo, extras.records, extras.identity, extras.avatars],
  );
  const cards = useMemo(() => wrapped ? buildWrappedCards({ ...wrapped, privacy }).map((entry) => ({ ...entry, theme })) : [], [wrapped, privacy, theme]);
  const repoPath = wrapped?.repoPath ?? null;
  const current = Math.min(index, Math.max(0, cards.length - 1));
  const card = cards[current];
  const previewKey = JSON.stringify([card, layout, theme]);

  useEffect(() => {
    if (!open || !card) return;
    let disposed = false;
    let url: string | null = null;
    setPreviewError(null);
    void renderStatsCard(card, layout).then((blob) => {
      if (disposed) return;
      url = URL.createObjectURL(blob);
      setPreview({ key: previewKey, url });
    }).catch(() => { if (!disposed) setPreviewError('Could not draw the preview. Try another layout.'); });
    return () => { disposed = true; if (url) URL.revokeObjectURL(url); };
  }, [open, previewKey]);

  useEffect(() => {
    if (open) { setPrivacy(PRIVATE_WRAPPED); setIndex(0); }
  }, [open]);

  const run = async () => {
    if (!target || busy) return;
    setBusy(true);
    try {
      const saved = card && wrapped
        ? await exportCardPng(card, wrappedFileBase(wrapped.repoPath, privacy), layout)
        : await exportPng(target, { layout, rangeLabel, logoUrl, theme });
      if (saved) { toast.success('Wrapped, sealed, ready to share.'); onClose(); }
    } catch (reason) {
      toast.error(`Could not seal the share card — ${(reason as { message?: string }).message ?? reason}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-h-[90%] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{wrapped ? (tab === 'global' ? 'Global Wrapped' : 'Repo Wrapped') : 'Share stats card'}</DialogTitle>
          <DialogDescription>
            {wrapped ? `${rangeLabel}. Your work, a few cards, a little dark magic. Swipe or use the arrow buttons, then save a card as PNG.` : 'Pick a layout and save your stats as a PNG.'}
          </DialogDescription>
        </DialogHeader>
        {tab && onTabChange && <ShareModeToggle value={tab} onChange={onTabChange} repoDisabled={!hasRepo} disabled={busy} />}
        {tab === 'global' && <GlobalScopePicker disabled={busy} />}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">Range</span>
          <StatsRangeControl />
        </div>
        {repoMode && baseRepoPath && baseWrapped?.repo && <AuthorFilter repoPath={baseRepoPath} contributors={baseWrapped.repo.contributors} disabled={busy} />}
        {wrapped && (
          <>
            <div className="flex flex-wrap gap-4 text-xs">
              {([
                ['hideRepos', 'Hide repo names and logos'],
                ['hideFiles', 'Hide file names'],
                ['hideEmails', 'Hide author emails'],
                ['hideIdentity', 'Hide name & avatar'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center gap-2">
                  <Switch checked={Boolean(privacy[key])} disabled={busy} onCheckedChange={(checked) => setPrivacy((value) => ({ ...value, [key]: checked }))} />
                  {label}
                </label>
              ))}
            </div>
            {repoPath && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                {logoUrl && <img src={logoUrl} alt="" className="size-6 rounded-sm object-contain" />}
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => setLogoPickerOpen(true)}>{logoUrl ? 'Change logo' : 'Pick a logo'}</Button>
                {privacy.hideRepos && <span>Logos stay hidden while “Hide repo names and logos” is on.</span>}
              </div>
            )}
            <p className="text-xs text-muted">Privacy applies to the preview, PNG, logo and filename. Raw JSON and CSV stay unchanged. Author emails are never added as a card field.</p>
            <div
              className="flex min-h-48 items-center justify-center border border-border bg-background p-2"
              role="region"
              aria-roledescription="carousel"
              aria-label="Wrapped cards"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                  event.preventDefault();
                  setIndex((value) => Math.min(cards.length - 1, Math.max(0, value + (event.key === 'ArrowRight' ? 1 : -1))));
                }
              }}
              onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientX ?? null; }}
              onTouchEnd={(event) => {
                const delta = (event.changedTouches[0]?.clientX ?? 0) - (touchStart.current ?? 0);
                if (touchStart.current !== null && Math.abs(delta) > 40) setIndex(Math.min(cards.length - 1, Math.max(0, current + (delta < 0 ? 1 : -1))));
                touchStart.current = null;
              }}
            >
              {(pending && !wrapped) || extras.loading ? <Spinner size={20} /> : previewError ? <p role="alert" className="text-xs text-danger">{previewError}</p> : preview?.key === previewKey ? <img src={preview.url} alt={`Wrapped card ${current + 1}: ${card?.subtitle}`} className="max-h-80 max-w-full object-contain" /> : <Spinner size={20} />}
            </div>
            <div className="flex items-center justify-between gap-2">
              <Button variant="outline" size="sm" disabled={busy || current === 0} onClick={() => setIndex(current - 1)}>← Previous</Button>
              <span aria-live="polite" className="text-xs text-muted">Card {current + 1} of {cards.length}</span>
              <Button variant="outline" size="sm" disabled={busy || current === cards.length - 1} onClick={() => setIndex(current + 1)}>Next →</Button>
            </div>
          </>
        )}
        <ShareThemePicker value={theme} onChange={setTheme} disabled={busy} />
        <div className="grid grid-cols-3 gap-2">
          {LAYOUT_CHOICES.map((choice) => {
            const active = layout === choice.id;
            return (
              <button
                key={choice.id}
                type="button"
                aria-pressed={active}
                disabled={busy}
                onClick={() => setLayout(choice.id)}
                className={cn(
                  'flex flex-col items-center gap-2 rounded-md border p-3 text-center transition-colors',
                  active ? 'border-primary bg-primary/10' : 'border-border-subtle hover:bg-surface-raised',
                )}
              >
                <span
                  className={cn(
                    'rounded-[3px] border',
                    active ? 'border-primary/70 bg-primary/25' : 'border-border bg-surface-raised',
                  )}
                  style={{
                    aspectRatio: choice.id === 'landscape' ? '1200/630' : choice.id === 'square' ? '1' : '1080/1350',
                    width: choice.id === 'landscape' ? 88 : choice.id === 'square' ? 52 : 44,
                  }}
                />
                <span className="text-xs font-medium">{choice.name}</span>
                <span className="text-[10px] leading-tight text-faint">{choice.hint}</span>
                <span className="text-[10px] tabular-nums text-faint">{choice.ratio}</span>
              </button>
            );
          })}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void run()} disabled={busy || !target || pending}>
            {busy ? <Spinner size={14} /> : <Share2 className="size-3.5" />}
            {busy ? 'Sealing…' : wrapped ? 'Save this card' : 'Save share card'}
          </Button>
        </DialogFooter>
      </DialogContent>
      {repoPath && <LogoPickerDialog repo={logoPickerOpen ? { path: repoPath, name: repoLabel(repoPath) } : null} onClose={() => setLogoPickerOpen(false)} />}
    </Dialog>
  );
}
