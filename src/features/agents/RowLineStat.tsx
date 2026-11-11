import { useEffect, useRef, useState } from 'react';
import { formatCount, hasLineStat } from './formatLineStat';
import { useWorkingStat } from './useWorkingStat';

/** Uncommitted +/− for `path`. Polls only while this element is on screen. */
export const RowLineStat = ({ path }: { path: string }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const { stat } = useWorkingStat(path, { enabled: visible });
  const additions = stat?.additions ?? 0;
  const deletions = stat?.deletions ?? 0;
  const show = hasLineStat(additions, deletions);
  return (
    <span
      ref={ref}
      className="flex shrink-0 items-center gap-1 font-mono text-[10px]"
      title={show ? `${additions} added, ${deletions} removed (uncommitted)` : undefined}
    >
      {show && (
        <>
          <span className="text-success">+{formatCount(additions)}</span>
          <span className="text-danger">−{formatCount(deletions)}</span>
        </>
      )}
    </span>
  );
};
