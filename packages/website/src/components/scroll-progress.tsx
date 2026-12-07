import { useEffect, useRef } from 'react';

/**
 * A thin rainbow bar along the nav's bottom edge that tracks how far down the
 * page the reader is. Transform only, one animation frame per scroll burst, no
 * React state. After bilo.dev's `ScrollProgress`.
 */
export const ScrollProgress = () => {
  const bar = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      if (bar.current) bar.current.style.transform = `scaleX(${p})`;
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return <div ref={bar} aria-hidden="true" className="ws-scroll-progress absolute inset-x-0 bottom-0 h-0.5" />;
};
