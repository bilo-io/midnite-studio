import { useRef, useState } from 'react';
import { LuMaximize2, LuPlay } from 'react-icons/lu';

import { appLogoHref, SITE_APPS } from '../../apps/catalog';
import { GlowCard } from '../../components';
import { appHref, assetHref } from '../../routes';

export type HeroReelProps = {
  /** The MP4 with sound, relative to the site root. */
  src: string;
  /** Its still, relative to the site root. */
  poster: string;
  /** The video's accessible name. */
  label: string;
  /** The play control's accessible name. */
  playLabel: string;
  className?: string;
};

/** Safari on iOS fullscreens a `<video>` through its own method, not the standard one. */
type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/**
 * Asks for fullscreen on the video, whichever API the browser has. Called
 * inside the click, because both APIs need the user's activation.
 */
const enterFullscreen = (video: FullscreenVideo) => {
  try {
    if (typeof video.requestFullscreen === 'function') {
      video.requestFullscreen().catch(() => {
        /* refused (an iframe without allowfullscreen): it plays inline instead */
      });
    } else {
      video.webkitEnterFullscreen?.();
    }
  } catch {
    /* jsdom, or a browser with neither */
  }
};

/**
 * The hero's card: the mode's video with sound, and every app's icon drifting
 * past underneath it.
 *
 * Nothing downloads but the poster until it is asked for (`preload="none"`):
 * the showreel is 18 MB, and the backdrop is already moving. One click turns
 * the sound on, starts it and takes it fullscreen; leaving fullscreen keeps it
 * playing inline with the native controls. Starting it pauses any other promo
 * video on the page, so two soundtracks never overlap.
 */
export const HeroReel = ({ src, poster, label, playLabel, className = '' }: HeroReelProps) => {
  const [started, setStarted] = useState(false);
  const videoRef = useRef<FullscreenVideo | null>(null);

  const pauseOthers = () => {
    document.querySelectorAll<HTMLVideoElement>('video[data-promo-video]').forEach((other) => {
      if (other !== videoRef.current && !other.paused) other.pause();
    });
  };

  const watch = () => {
    const video = videoRef.current;
    if (!video) return;
    setStarted(true);
    video.muted = false;
    video.volume = 1;
    enterFullscreen(video);
    try {
      video.play()?.catch(() => {
        /* refused: the native controls are showing, so a second click works */
      });
    } catch {
      /* jsdom */
    }
  };

  return (
    <div className={`flex flex-col gap-4 ${className}`}>
      <GlowCard bare glow="accent" className="group/reel relative aspect-video w-full">
        <video
          key={src}
          ref={videoRef}
          data-testid="hero-reel-video"
          data-promo-video=""
          className="block h-full w-full object-cover"
          controls={started}
          playsInline
          preload="none"
          poster={assetHref(poster)}
          aria-label={label}
          onPlay={pauseOthers}
        >
          <source src={assetHref(src)} type="video/mp4" />
        </video>

        {started ? null : (
          <button
            type="button"
            onClick={watch}
            data-testid="hero-reel-play"
            aria-label={playLabel}
            className="absolute inset-0 flex items-center justify-center bg-black/10 transition duration-base hover:bg-black/25"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-bg-elevated/90 shadow-glow-soft transition duration-base group-hover/reel:scale-105 sm:h-16 sm:w-16">
              <LuPlay aria-hidden="true" className="ml-1 h-5 w-5 text-fg sm:h-6 sm:w-6" />
            </span>
            <span className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-bg-elevated/80 px-2.5 py-1 text-xs text-fg-muted backdrop-blur-sm">
              <LuMaximize2 aria-hidden="true" className="h-3 w-3" />
              Sound on, full screen
            </span>
          </button>
        )}
      </GlowCard>

      <AppMarquee />
    </div>
  );
};

/**
 * Every app's icon on an endless belt. The list is rendered twice and the
 * track slides by exactly one copy's width, so the seam never shows; the
 * second copy is hidden from assistive tech and the tab order. A mask fades
 * both ends to transparent. Hover or focus pauses it, and under reduced motion
 * it stands still and scrolls by hand instead.
 */
export const AppMarquee = () => (
  <nav aria-label="The apps" className="ws-app-marquee relative overflow-hidden py-1" data-testid="app-marquee">
    <div className="ws-app-marquee-track flex w-max">
      {[0, 1].map((copy) => (
        <ul key={copy} className="flex shrink-0 items-center gap-3 pr-3" aria-hidden={copy === 1 ? true : undefined}>
          {SITE_APPS.map((app) => (
            <li key={app.id}>
              <a
                href={appHref(app.id)}
                tabIndex={copy === 1 ? -1 : undefined}
                aria-label={`Midnyte ${app.name}`}
                title={`Midnyte ${app.name}`}
                className="block rounded-[0.8rem] transition duration-base hover:-translate-y-0.5 hover:scale-105"
              >
                <img
                  src={appLogoHref(app.id)}
                  alt=""
                  width={44}
                  height={44}
                  draggable={false}
                  className="h-11 w-11 select-none rounded-[0.8rem] shadow-md"
                />
              </a>
            </li>
          ))}
        </ul>
      ))}
    </div>
  </nav>
);
