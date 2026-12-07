import { useEffect, useRef, useState } from 'react';

import { useReducedMotion } from '../../hooks/use-reduced-motion';
import { assetHref } from '../../routes';

export type HeroBackdropProps = {
  /** The muted loop, relative to the site root. */
  src: string;
  /** The still shown before it plays, and instead of it under reduced motion. */
  poster: string;
};

/**
 * The hero's background: the mode's own clip, muted and looping, blurred by
 * 3px and dimmed under a wash of the page colour so the copy over it stays the
 * thing you read. Decorative, so `aria-hidden` and no controls.
 *
 * Scaled up a touch: a blur samples transparent pixels past the edge, which
 * would leave a soft dark frame around the section.
 *
 * Under reduced motion it never plays and the poster stands in. A clip that
 * fails to load is simply dropped; the gradient behind it is the fallback.
 */
export const HeroBackdrop = ({ src, poster }: HeroBackdropProps) => {
  const reducedMotion = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (reducedMotion) {
      video.pause();
      return;
    }
    try {
      video.play()?.catch(() => {
        /* refused autoplay: the poster stays */
      });
    } catch {
      /* jsdom has no media pipeline */
    }
  }, [reducedMotion, src]);

  return (
    <div aria-hidden="true" className="ws-hero-backdrop pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {failed ? null : (
        <video
          key={src}
          ref={(node) => {
            videoRef.current = node;
            node?.setAttribute('muted', '');
          }}
          data-testid="hero-backdrop"
          className="ws-hero-backdrop-video h-full w-full object-cover"
          poster={assetHref(poster)}
          autoPlay={!reducedMotion}
          muted
          loop
          playsInline
          preload="auto"
          tabIndex={-1}
          onError={() => setFailed(true)}
        >
          <source src={assetHref(src)} type="video/mp4" onError={() => setFailed(true)} />
        </video>
      )}
      <div className="ws-hero-backdrop-wash absolute inset-0" />
    </div>
  );
};
