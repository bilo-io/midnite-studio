import { LuLayoutGrid, LuShieldCheck } from 'react-icons/lu';
import { PiRocketLaunchFill } from 'react-icons/pi';

import { appLogoHref, SITE_APPS } from '../../apps/catalog';
import {
  Button,
  Container,
  Eyebrow,
  Section,
  TypeIn,
  Typewriter,
  Wordmark,
  type TypewriterPhrase,
} from '../../components';
import { anchorHref, hrefFor } from '../../routes';
import { useSiteMode, type SiteMode } from '../../site-mode';
import { useResolvedTheme } from '../../theme';

import { HeroBackdrop } from './hero-backdrop';
import { HeroReel } from './hero-reel';

/**
 * Studio's rocket, landing after the last phrase.
 *
 * The same white `PiRocketLaunchFill` Studio's own logo carries, on a tile in
 * Studio's brand gradient (blue through violet to pink, the launcher logo
 * generator's stops), so the white glyph reads on the light theme as well as
 * the dark one. `.ws-rocket` lifts it off as it arrives.
 */
const StudioRocket = () => (
  <span
    data-testid="hero-rocket"
    className="ws-rocket ml-[0.3em] inline-flex h-[0.82em] w-[0.82em] items-center justify-center rounded-[0.24em] bg-[linear-gradient(135deg,#2e7cfa,#6672f5_30%,#8b5cf6_55%,#a855f7_78%,#e740d1)] align-[-0.08em] text-white shadow-[0_0_0.4em_rgb(139_92_246/0.55)]"
  >
    <PiRocketLaunchFill className="h-[0.56em] w-[0.56em]" />
  </span>
);

/**
 * The phrases the headline types through: what the suite is for, one part of
 * the day at a time, ending on the claim the rest add up to, and then the one
 * that shoots past it. Short, because the line reserves the width of the longest.
 */
const APPS_PHRASES: readonly TypewriterPhrase[] = [
  'for your code.',
  'for your agents.',
  'for your media.',
  'for your ideas.',
  'for your machine.',
  'for all of it.',
  { text: 'shoot for the moon', after: <StudioRocket /> },
];

/** Studio's: the loop around a repository, then the same moonshot. */
const STUDIO_PHRASES: readonly TypewriterPhrase[] = [
  'for your repos.',
  'for your terminal.',
  'for your reviews.',
  'for every app.',
  { text: 'shoot for the moon', after: <StudioRocket /> },
];

type HeroCopy = {
  logo: string;
  eyebrow: string;
  product: string;
  phrases: readonly TypewriterPhrase[];
  lede: string;
  backdrop: (theme: 'light' | 'dark') => { src: string; poster: string };
  reel: { src: string; poster: string; label: string; playLabel: string };
};

/** What each side of the nav's Apps / Studio pill puts in the hero. */
const COPY: Record<SiteMode, HeroCopy> = {
  apps: {
    logo: 'launcher',
    eyebrow: 'Midnyte Apps · macOS on Apple silicon',
    product: 'Apps',
    phrases: APPS_PHRASES,
    lede: `One launcher for ${SITE_APPS.length} desktop apps that share one frame: a terminal that survives restarts, a docked browser, the companion and your own agents come with every one of them. Install the ones you want, open them from one place, and let the launcher keep them current.`,
    backdrop: (theme) => ({
      src: `video/launcher-${theme}.mp4`,
      poster: `img/launcher/launcher-${theme}.jpg`,
    }),
    reel: {
      src: 'video/midnite-apps.mp4',
      poster: 'video/midnite-apps-poster.jpg',
      label: 'Midnyte Apps showreel: a tour of every app in the suite, with music.',
      playLabel: 'Watch the Midnyte Apps showreel with sound, full screen',
    },
  },
  studio: {
    logo: 'studio',
    eyebrow: 'Midnyte Studio · macOS on Apple silicon',
    product: 'Studio',
    phrases: STUDIO_PHRASES,
    lede: 'Every app in one window with one rail. At its centre is a git client for the whole loop around a repository: an interactive commit graph, worktrees under the repos they belong to, your real login shell, and the forge (pull requests, checks, reviews) beside them.',
    backdrop: () => ({ src: 'video/hero.mp4', poster: 'video/hero-poster.jpg' }),
    reel: {
      src: 'video/pilot-intro.mp4',
      poster: 'video/pilot-intro-poster.jpg',
      label: 'Midnyte Studio introduction: the launch promo, with sound.',
      playLabel: 'Watch the Midnyte Studio introduction with sound, full screen',
    },
  },
};

/**
 * The hero, for whichever product the nav's pill has chosen.
 *
 * Copy on the left; on the right (below it on a phone) that product's video
 * with sound, behind a play button that takes it fullscreen, and every app's
 * icon on a belt beneath it. Behind everything the product's own clip loops,
 * muted and blurred (`HeroBackdrop`), so the section moves without competing
 * with the words. The launcher mark carries the page's one neon halo.
 *
 * Keyed by mode, so flipping the pill types the headline in afresh rather
 * than resuming the other product's phrase.
 *
 * `bare` on the `Section`, because this one owns its own height and padding.
 */
export const Hero = () => {
  const mode = useSiteMode();
  const theme = useResolvedTheme();
  const copy = COPY[mode];
  const backdrop = copy.backdrop(theme === 'light' ? 'light' : 'dark');

  return (
    <Section id="hero" label="Midnyte Apps" bare className="relative isolate overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-20"
        style={{
          background:
            'radial-gradient(ellipse 90% 70% at 20% 0%, var(--ws-accent-soft) 0%, transparent 60%),' +
            'radial-gradient(ellipse 70% 60% at 85% 15%, var(--ws-bg-elevated) 0%, transparent 65%)',
        }}
      />
      <HeroBackdrop src={backdrop.src} poster={backdrop.poster} />

      <Container key={mode} className="relative pb-20 pt-28 sm:pb-28 sm:pt-36">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,32rem)] lg:items-center lg:gap-14">
          <div className="flex flex-col items-start gap-6">
            {/* A box-shadow halo on a rounded box, not a `drop-shadow` filter, so the pulse never re-rasterises the image. */}
            <img
              src={appLogoHref(copy.logo)}
              alt=""
              width={56}
              height={56}
              className="ws-neon h-14 w-14 rounded-[1rem]"
            />

            <Eyebrow>{copy.eyebrow}</Eyebrow>

            {/* One `<h1>`: the wordmark names the product, the typewriter says what it is for. */}
            <h1 className="text-4xl font-semibold tracking-tight text-fg sm:text-6xl">
              <span className="block">
                <Wordmark product={copy.product} />
              </span>
              <Typewriter phrases={copy.phrases} className="text-accent" />
            </h1>

            <p className="max-w-prose text-base leading-relaxed text-fg-muted sm:text-lg">
              <TypeIn leadMs={0} text={copy.lede} />
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Button href={anchorHref('early-access')} size="lg">
                Get Access
              </Button>
              <Button href={hrefFor('apps')} size="lg" variant="ghost" icon={<LuLayoutGrid />}>
                Explore the apps
              </Button>
            </div>

            <p className="flex items-center gap-2 text-sm text-fg-subtle">
              <LuShieldCheck aria-hidden="true" className="shrink-0" />
              <span>No analytics and no telemetry. Every update is checked against its published checksum.</span>
            </p>
          </div>

          <HeroReel {...copy.reel} className="w-full" />
        </div>
      </Container>
    </Section>
  );
};
