import { X } from 'lucide-react';
import { Button, Hint, Kbd, cn } from '@darkmagicstudios/design-system';
import { quitApp } from '@/core/ipc';
import { modKey } from '@/shared/utils';

export function QuitButton({
  size = 'icon',
  className,
}: {
  size?: 'icon' | 'icon-sm';
  className?: string;
}) {
  return (
    <Hint
      label={
        <span className="flex items-center gap-1">
          Quit gitmoire
          <Kbd>{modKey()}</Kbd>
          <Kbd>Q</Kbd>
        </span>
      }
    >
      <Button
        variant="outline"
        size={size}
        className={cn('border-danger text-danger hover:bg-danger/10 hover:text-danger', className)}
        aria-label="Quit gitmoire"
        onClick={() => void quitApp()}
      >
        <X />
      </Button>
    </Hint>
  );
}
