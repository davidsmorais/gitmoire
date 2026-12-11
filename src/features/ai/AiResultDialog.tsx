import { DONE } from '@/shared/copy';
import { useEffect, useRef, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Copy, Square } from 'lucide-react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Spinner,
} from '@darkmagicstudios/design-system';
import { useSettings } from '@/features/settings/store';
import { AiText } from './AiText';

export function AiResultDialog({
  open,
  onOpenChange,
  title,
  icon,
  text,
  streaming = false,
  onStop,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  icon?: ReactNode;
  text: string;
  streaming?: boolean;
  onStop?: () => void;
}) {
  const autoOpen = useSettings((s) => s.aiResultAutoOpen);
  const setAutoOpen = useSettings((s) => s.setAiResultAutoOpen);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  useEffect(() => {
    if (open) stickToBottom.current = true;
  }, [open]);

  useEffect(() => {
    if (!open || !streaming || !stickToBottom.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [open, streaming, text]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[85%] w-[min(56rem,90%)] max-w-none flex-col"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {icon} {title}
            {streaming && <Spinner className="size-3.5 text-primary" />}
          </DialogTitle>
        </DialogHeader>
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="min-h-0 flex-1 overflow-y-auto pr-1"
        >
          {text ? (
            <AiText text={text} className="text-sm leading-relaxed text-foreground/90" />
          ) : streaming ? (
            <p className="text-sm text-muted">Waiting for response…</p>
          ) : null}
        </div>
        <div className="mt-4 flex shrink-0 items-center justify-between gap-3">
          <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-muted">
            <Checkbox
              checked={!autoOpen}
              onCheckedChange={(checked) => setAutoOpen(checked !== true)}
            />
            Don't open automatically
          </label>
          <div className="flex items-center gap-2">
            {streaming && onStop && (
              <Button variant="outline" size="sm" onClick={onStop}>
                <Square className="size-3 fill-current" /> Stop
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={!text}
              onClick={() => {
                navigator.clipboard
                  .writeText(text)
                  .then(() => toast.success(DONE.copied))
                  .catch(() => toast.error('Could not copy'));
              }}
            >
              <Copy className="size-3" /> Copy
            </Button>
            <Button size="sm" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
