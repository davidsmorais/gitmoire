import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { AlertTriangle } from 'lucide-react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@darkmagicstudios/design-system';

export interface ConfirmOptions {
  title: string;
  description: string;
  path?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  alternateLabel?: string;
  destructive?: boolean;
  doNotShowAgain?: {
    label?: string;
    onChange: (hide: boolean) => void;
  };
}

export type ConfirmChoice = 'confirm' | 'alternate' | 'cancel';

interface ConfirmState {
  request: (ConfirmOptions & { resolve: (value: ConfirmChoice) => void }) | null;
  ask: (options: ConfirmOptions) => Promise<ConfirmChoice>;
  settle: (value: ConfirmChoice) => void;
}

let confirmReturnFocus: HTMLElement | null = null;

const useConfirmStore = create<ConfirmState>((set, get) => ({
  request: null,
  ask: (options) =>
    new Promise<ConfirmChoice>((resolve) => {
      if (!get().request) {
        const active = document.activeElement;
        confirmReturnFocus = active instanceof HTMLElement ? active : null;
      }
      get().request?.resolve('cancel');
      set({ request: { ...options, resolve } });
    }),
  settle: (value) => {
    get().request?.resolve(value);
    set({ request: null });
    const target = confirmReturnFocus;
    confirmReturnFocus = null;
    if (target && document.contains(target)) {
      requestAnimationFrame(() => target.focus());
    }
  },
}));

export async function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return (await useConfirmStore.getState().ask(options)) === 'confirm';
}

export interface ConfirmGuard {
  confirmEnabled: () => boolean;
  onDismiss: () => void;
}

export async function confirmGuarded(options: ConfirmOptions, guard: ConfirmGuard): Promise<boolean> {
  if (!guard.confirmEnabled()) return true;
  return confirmDialog({
    ...options,
    doNotShowAgain: {
      onChange: (hide) => {
        if (hide) guard.onDismiss();
      },
    },
  });
}

export function confirmChoiceDialog(options: ConfirmOptions): Promise<ConfirmChoice> {
  return useConfirmStore.getState().ask(options);
}

function PathBlock({ path }: { path: string }) {
  const segments = path.split('/');
  const name = segments.pop() ?? path;
  return (
    <p className="mt-1 max-h-32 overflow-y-auto rounded-md border border-border-subtle bg-surface-raised px-2 py-1.5 font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">
      {segments.map((segment, index) => (
        <span key={index} className="text-muted">
          {segment}/<wbr />
        </span>
      ))}
      <span className="text-foreground">{name}</span>
    </p>
  );
}

export function ConfirmHost() {
  const { request, settle } = useConfirmStore();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [hide, setHide] = useState(false);
  const doNotShowAgain = request?.doNotShowAgain ?? null;
  useEffect(() => {
    if (request) setHide(false);
  }, [request]);
  const dismiss = (value: ConfirmChoice) => {
    doNotShowAgain?.onChange(hide);
    setHide(false);
    settle(value);
  };
  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) dismiss('cancel');
      }}
    >
      <DialogContent
        className="max-w-sm"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (request?.destructive ? cancelRef : confirmRef).current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {request?.destructive && <AlertTriangle className="size-4 shrink-0 text-danger" />}
            {request?.title}
          </DialogTitle>
          <DialogDescription>{request?.description}</DialogDescription>
          {request?.path && <PathBlock path={request.path} />}
        </DialogHeader>
        {doNotShowAgain && (
          <label className="flex cursor-pointer items-center gap-2 px-1 text-xs text-muted">
            <Checkbox checked={hide} onCheckedChange={(v) => setHide(v === true)} />
            {doNotShowAgain.label ?? 'Do not show again'}
          </label>
        )}
        <DialogFooter className="flex-wrap">
          <Button ref={cancelRef} variant="ghost" onClick={() => dismiss('cancel')}>
            {request?.cancelLabel ?? 'Cancel'}
          </Button>
          {request?.alternateLabel && (
            <Button variant="outline" className="min-w-0 max-w-full" onClick={() => dismiss('alternate')}>
              <span className="min-w-0 truncate">{request.alternateLabel}</span>
            </Button>
          )}
          <Button
            ref={confirmRef}
            variant={request?.destructive ? 'danger' : 'default'}
            className="min-w-0 max-w-full"
            onClick={() => dismiss('confirm')}
          >
            <span className="min-w-0 truncate">{request?.confirmLabel ?? 'Confirm'}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
