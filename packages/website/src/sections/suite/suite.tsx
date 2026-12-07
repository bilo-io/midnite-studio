import type { CSSProperties } from 'react';
import { LuArrowRight } from 'react-icons/lu';

import { appLogoHref, appShotHref, SITE_APPS, spectrumVars, type SiteApp } from '../../apps/catalog';
import { Button, Eyebrow, Heading, Lede, Reveal, Section } from '../../components';
import { GlassCarousel, type CardSlot } from '../../components/glass-carousel';
import { appHref, hrefFor } from '../../routes';

/** How long each app stays in the middle before the ring turns on. */
const INTERVAL = 3200;

/** One app as a glass card: its colours and mark up top, then the name, the pitch and what it holds. */
const AppCard = ({ app, slot }: { app: SiteApp; slot: CardSlot }) => (
  <a
    href={appHref(app.id)}
    {...slot.cardProps}
    style={spectrumVars(app.spectrum) as CSSProperties}
  >
    {/*
      The app's screen loop (three of its screens, `appShotHref`) fills the art;
      its icon sits on top in the corner. Both are decorative here: the heading
      below names the card, and is what its link is announced as.
    */}
    <div className="ws-gc-art relative aspect-video overflow-hidden border-b border-line/60">
      <img
        src={appShotHref(app.id)}
        alt=""
        width={640}
        height={480}
        loading="lazy"
        decoding="async"
        draggable={false}
        className="ws-gc-shot absolute inset-0 h-full w-full select-none object-cover object-top transition-transform duration-slow group-hover:scale-[1.03]"
      />
      <img
        src={appLogoHref(app.id)}
        alt=""
        width={44}
        height={44}
        loading="lazy"
        draggable={false}
        className="absolute bottom-2.5 left-2.5 h-10 w-10 select-none rounded-[0.7rem] shadow-lg ring-1 ring-black/20 sm:h-11 sm:w-11"
      />
    </div>
    <div className="flex flex-1 flex-col p-4">
      {/* The arrow stands in for a "See the app" row, which the card has no room for. */}
      <h3 className="flex items-center justify-between gap-2 text-lg font-semibold text-fg">
        Midnyte {app.name}
        <LuArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-1" />
      </h3>
      <p className="mt-1 text-sm text-fg-muted">{app.tagline}</p>
      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`Midnyte ${app.name} features`}>
        {app.features.slice(0, 4).map((feature) => (
          <li key={feature.label} className="ws-gc-chip">
            {feature.label}
          </li>
        ))}
      </ul>
    </div>
  </a>
);

/**
 * The suite: every available app in one turning glass ring, in the launcher's
 * order, after bilo.dev's projects carousel. Each card links to that app's
 * slide on the Apps page.
 */
export const Suite = () => {
  return (
    <Section id="suite" label="Suite">
      <Reveal>
        <div className="flex flex-col items-center gap-4 text-center">
          <Eyebrow>The suite</Eyebrow>
          <Heading level={2} typeIn>
            An app for each part of the day
          </Heading>
          <Lede className="text-center" typeIn>
            Each one does one job, and each one is built on the same frame, so moving between them
            feels like moving between rooms of one house rather than between vendors.
          </Lede>
        </div>
      </Reveal>


      <div className="mt-8">
        <GlassCarousel
          items={SITE_APPS}
          keyOf={(app) => app.id}
          titleOf={(app) => `Midnyte ${app.name}`}
          label="The midnyte apps"
          noun="app"
          reach={3}
          interval={INTERVAL}
          renderCard={(app, _index, slot) => <AppCard app={app} slot={slot} />}
        />
      </div>

      <Reveal className="mt-6 flex justify-center">
        <Button href={hrefFor('apps')} variant="ghost">
          See every app up close
        </Button>
      </Reveal>
    </Section>
  );
};
