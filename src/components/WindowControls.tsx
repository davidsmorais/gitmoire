import { Minus, Square, X } from 'lucide-react';
import { Button, Hint, cn } from '@darkmagicstudios/design-system';
import { hideWindow, minimizeWindow, toggleMaximizeWindow } from '@/core/ipc';

export function WindowControls({
  size = 'icon',
  className,
}: {
  size?: 'icon' | 'icon-sm';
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
