import { useEffect, useRef, useState } from 'react';

export type ResetMode = 'soft' | 'mixed' | 'hard';

export const RESET_CHORD_TIMEOUT_MS = 1500;

export function resetChordMode(key: string): ResetMode | null {
  const lowered = key.toLowerCase();
  if (lowered === 'h') return 'hard';
  if (lowered === 's') return 'soft';
  if (lowered === 'm') return 'mixed';
  return null;
}

export function useMenuResetChord(open: boolean, onReset: (mode: ResetMode) => void): boolean {
  const [armed, setArmed] = useState(false);
  const callbackRef = useRef(onReset);
  callbackRef.current = onReset;
  const armedRef = useRef(false);

  useEffect(() => {
    if (!open) {
      armedRef.current = false;
      setArmed(false);
      return;
    }
    let timer: number | undefined;
    const disarm = () => {
      armedRef.current = false;
      setArmed(false);
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.ctrlKey || event.metaKey || event.altKey) {
        if (armedRef.current) disarm();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        if (armedRef.current) disarm();
        return;
      }
      const key = event.key.toLowerCase();
      if (!armedRef.current) {
        if (key !== 'r') return;
        event.preventDefault();
        event.stopPropagation();
        armedRef.current = true;
        setArmed(true);
        timer = window.setTimeout(() => {
          armedRef.current = false;
          setArmed(false);
          timer = undefined;
        }, RESET_CHORD_TIMEOUT_MS);
        return;
      }
      const mode = resetChordMode(key);
      disarm();
      if (!mode) return;
      event.preventDefault();
      event.stopPropagation();
      callbackRef.current(mode);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [open]);

  return armed;
}
