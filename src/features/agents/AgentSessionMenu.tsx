import type { ReactNode } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@darkmagicstudios/design-system';

export interface AgentMenuItem {
  label: ReactNode;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  shortcut?: ReactNode;
}

export type AgentMenuEntry = AgentMenuItem | 'separator';

export const AgentSessionMenu = ({
  x,
  y,
  entries,
  onClose,
}: {
  x: number;
  y: number;
  entries: AgentMenuEntry[];
  onClose: () => void;
}) => (
  <DropdownMenu open onOpenChange={(open) => !open && onClose()}>
    <DropdownMenuTrigger asChild>
      <span style={{ position: 'fixed', left: x, top: y }} />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" side="bottom">
      {entries.map((entry, index) =>
        entry === 'separator' ? (
          <DropdownMenuSeparator key={`sep-${index}`} />
        ) : (
          <DropdownMenuItem
            key={`item-${index}`}
            disabled={entry.disabled}
            className={entry.danger ? 'text-danger' : undefined}
            onClick={() => {
              onClose();
              entry.onSelect();
            }}
          >
            {entry.icon}
            {entry.label}
            {entry.shortcut}
          </DropdownMenuItem>
        ),
      )}
    </DropdownMenuContent>
  </DropdownMenu>
);
