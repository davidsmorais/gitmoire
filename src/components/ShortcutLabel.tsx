import * as React from 'react';
import { cn } from '@darkmagicstudios/design-system';

type ShortcutLabelProps = {
  text: string;
  shortcutKey?: string;
  shortcutIndex?: number;
  className?: string;
};

export const ShortcutLabel = React.forwardRef<HTMLSpanElement, ShortcutLabelProps>(
  ({ text, shortcutKey, shortcutIndex, className }, ref) => {
    const resolvedIndex =
      shortcutKey && shortcutKey.length > 0
        ? text.toLowerCase().lastIndexOf(shortcutKey.toLowerCase())
        : (shortcutIndex ?? -1);
    if (resolvedIndex < 0 || resolvedIndex >= text.length) {
      return (
        <span ref={ref} className={cn(className)}>
          {text}
        </span>
      );
    }
    return (
      <span ref={ref} className={cn(className)}>
        {text.slice(0, resolvedIndex)}
        <u className="underline decoration-primary underline-offset-2">{text[resolvedIndex]}</u>
        {text.slice(resolvedIndex + 1)}
      </span>
    );
  },
);
ShortcutLabel.displayName = 'ShortcutLabel';
