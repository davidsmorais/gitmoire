import { Minus, Plus, Square, X } from 'lucide-react';
import { Button, Hint, cn } from '@darkmagicstudios/design-system';
import { hideWindow, minimizeWindow, toggleMaximizeWindow } from '@/core/ipc';
import { isLinux, isMac } from '@/shared/utils';

function WindowsControls({
  size,
  className,
}: {
  size: 'icon' | 'icon-sm';
  className?: string;
}) {
  return (
    <div className={cn('flex items-center', className)}>
      <Hint label="Minimize">
        <Button
          variant="ghost"
          size={size}
          aria-label="Minimize"
          onClick={() => void minimizeWindow()}
        >
          <Minus />
        </Button>
      </Hint>
      <Hint label="Maximize">
        <Button
          variant="ghost"
          size={size}
          aria-label="Maximize"
          onClick={() => void toggleMaximizeWindow()}
        >
          <Square />
        </Button>
      </Hint>
      <Hint label="Minimize to tray">
        <Button
          variant="ghost"
          size={size}
          className="text-danger hover:bg-danger/10 hover:text-danger"
          aria-label="Minimize to tray"
          onClick={() => void hideWindow()}
        >
          <X />
        </Button>
      </Hint>
    </div>
  );
}

const macButtonClass =
  'flex size-3 items-center justify-center rounded-full transition hover:brightness-90';

function MacControls({ className }: { className?: string }) {
  return (
    <div className={cn('group flex items-center gap-2', className)}>
      <Hint label="Close">
        <button
          type="button"
          aria-label="Close"
          onClick={() => void hideWindow()}
          className={cn(macButtonClass, 'bg-danger')}
        >
          <X
            className="size-2 text-black/60 opacity-0 transition-opacity group-hover:opacity-100"
            strokeWidth={3}
          />
        </button>
      </Hint>
      <Hint label="Minimize">
        <button
          type="button"
          aria-label="Minimize"
          onClick={() => void minimizeWindow()}
          className={cn(macButtonClass, 'bg-warning')}
        >
          <Minus
            className="size-2 text-black/60 opacity-0 transition-opacity group-hover:opacity-100"
            strokeWidth={3}
          />
        </button>
      </Hint>
      <Hint label="Maximize">
        <button
          type="button"
          aria-label="Maximize"
          onClick={() => void toggleMaximizeWindow()}
          className={cn(macButtonClass, 'bg-success')}
        >
          <Plus
            className="size-2 text-black/60 opacity-0 transition-opacity group-hover:opacity-100"
            strokeWidth={3}
          />
        </button>
      </Hint>
    </div>
  );
}

export function WindowControls({
  size = 'icon',
  className,
}: {
  size?: 'icon' | 'icon-sm';
  className?: string;
}) {
  if (isLinux) return null;
  if (isMac) return <MacControls className={className} />;
  return <WindowsControls size={size} className={className} />;
}
