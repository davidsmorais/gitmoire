import { GitGraph, SquareTerminal } from 'lucide-react';
import { Button, Hint } from '@darkmagicstudios/design-system';
import { openPathGraph, openPathTerminal } from './openRowTarget';

/** Hover/focus-revealed ghost buttons, absolutely positioned so they never shift row layout. */
export const RowActions = ({ path, name }: { path: string; name: string }) => (
  <span className="absolute inset-y-0 right-1 flex items-center gap-0.5 rounded-md bg-surface-raised pl-1 opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">
    <Hint label="Open graph">
      <Button
        variant="ghost"
        size="icon-sm"
        className="size-6"
        aria-label={`Open graph for ${name}`}
        onClick={(e) => {
          e.stopPropagation();
          openPathGraph(path);
        }}
      >
        <GitGraph className="size-3" />
      </Button>
    </Hint>
    <Hint label="Terminal">
      <Button
        variant="ghost"
        size="icon-sm"
        className="size-6"
        aria-label={`Open terminal in ${name}`}
        onClick={(e) => {
          e.stopPropagation();
          openPathTerminal(path);
        }}
      >
        <SquareTerminal className="size-3" />
      </Button>
    </Hint>
  </span>
);
