import { useState } from 'react';
import { toast } from 'sonner';
import { Share2 } from 'lucide-react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Spinner, cn } from '@darkmagicstudios/design-system';
import { exportPng, type ExportTarget } from './exportActions';
import type { StatsCardLayout } from './exportFiles';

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
  onClose: () => void;
}

export function ShareCardDialog({ open, target, rangeLabel, logoUrl, onClose }: ShareCardDialogProps) {
  const [layout, setLayout] = useState<StatsCardLayout>('landscape');
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (!target || busy) return;
    setBusy(true);
    try {
      await exportPng(target, { layout, rangeLabel, logoUrl });
      toast.success('Share card sealed ✦');
      onClose();
    } catch (reason) {
      toast.error(`Could not seal the share card — ${(reason as { message?: string }).message ?? reason}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Share stats card</DialogTitle>
          <DialogDescription>
            A stylized card with your numbers, sealed with the gitmoire mark. Pick a layout, save the PNG, post it
            wherever the coven gathers.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-2">
          {LAYOUT_CHOICES.map((choice) => {
            const active = layout === choice.id;
            return (
              <button
                key={choice.id}
                type="button"
                aria-pressed={active}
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
          <Button size="sm" onClick={() => void run()} disabled={busy || !target}>
            {busy ? <Spinner size={14} /> : <Share2 className="size-3.5" />}
            {busy ? 'Sealing…' : 'Save share card'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
