import { useEffect, useState } from 'react';
import { cn } from '@darkmagicstudios/design-system';
import { useSettings } from '@/features/settings/store';

const RUNES = ['ᚠ', 'ᚢ', 'ᚦ', 'ᚨ', 'ᚱ', 'ᚲ', 'ᚷ', 'ᚹ', 'ᚺ', 'ᚾ', 'ᛁ', 'ᛃ', 'ᛇ', 'ᛈ', 'ᛉ', 'ᛊ', 'ᛏ', 'ᛒ', 'ᛖ', 'ᛗ', 'ᛚ', 'ᛜ', 'ᛞ', 'ᛟ'];
const FRAME_MS = 90;

export function RunesLoader({
  size = 16,
  label,
  glyphs = 3,
  className,
}: {
  size?: number;
  label?: string;
  glyphs?: number;
  className?: string;
}) {
  const reduceMotion = useSettings((s) => s.reduceMotion);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (reduceMotion) return;
    const timer = setInterval(() => setFrame((value) => value + 1), FRAME_MS);
    return () => clearInterval(timer);
  }, [reduceMotion]);

  const offset = reduceMotion ? 0 : frame;
  const text = Array.from({ length: glyphs }, (_, index) => RUNES[(offset + index) % RUNES.length]).join('');

  return (
    <span className={cn('inline-flex items-center gap-2.5 font-mono', className)} role="status">
      <span aria-hidden className="tracking-[0.2em] text-primary" style={{ fontSize: size, lineHeight: 1 }}>
        {text}
      </span>
      {label && <span className="text-sm text-muted">{label}</span>}
      {!label && <span className="sr-only">Loading</span>}
    </span>
  );
}
