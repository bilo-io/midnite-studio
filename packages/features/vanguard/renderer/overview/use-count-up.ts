import { useResolvedMotion } from '@midnite/studio-frame';
import { useEffect, useRef, useState } from 'react';

const DURATION_MS = 700;

/**
 * A number that runs to its value. Under reduced motion or in a hidden window (where frames do not fire) it is the
 * value at once, and one that is overtaken mid-run carries on from where it had got to.
 */
export function useCountUp(value: number): number {
  const reduced = useResolvedMotion() === 'reduced';
  const [shown, setShown] = useState(reduced ? value : 0);
  const at = useRef(shown);
  useEffect(() => {
    const put = (next: number): void => {
      at.current = next;
      setShown(next);
    };
    if (reduced || document.visibilityState === 'hidden') {
      put(value);
      return undefined;
    }
    const from = at.current;
    if (from === value) return undefined;
    let frame = 0;
    let start: number | null = null;
    const step = (now: number): void => {
      start ??= now;
      const t = Math.min(1, (now - start) / DURATION_MS);
      put(Math.round(from + (value - from) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced]);
  return shown;
}
