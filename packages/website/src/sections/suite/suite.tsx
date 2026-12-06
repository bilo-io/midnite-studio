import { useMemo, useState, type CSSProperties } from 'react';
import { LuArrowRight, LuCheck } from 'react-icons/lu';

import {
  appLogoHref,
  SECTION_LABELS,
  SITE_APPS,
  spectrumVars,
  type SiteApp,
  type SiteAppSection,
} from '../../apps/catalog';
import { Button, Eyebrow, Heading, Lede, Reveal, Section } from '../../components';
import { GlassCarousel, type CardSlot } from '../../components/glass-carousel';
import { appHref, hrefFor } from '../../routes';

/** How long each app stays in the middle before the ring turns on. */
const INTERVAL = 3200;

const GROUPS: readonly { id: SiteAppSection; label: string }[] = [
  { id: 'suite', label: 'Apps' },
  { id: 'utilities', label: `${SECTION_LABELS.utilities} apps` },
];
const ALL = GROUPS.map((group) => group.id);

/** One app as a glass card: its colours and mark up top, then the name, the pitch and what it holds. */
const AppCard = ({ app, slot }: { app: SiteApp; slot: CardSlot }) => (
  <a
    href={appHref(app.id)}
    {...slot.cardProps}
    style={spectrumVars(app.spectrum) as CSSProperties}
  >
    <div className="ws-gc-art relative flex aspect-video items-center justify-center overflow-hidden border-b border-line/60">
      <img
        src={appLogoHref(app.id)}
        alt=""
        width={72}
        height={72}
        loading="lazy"
        draggable={false}
        className="relative h-16 w-16 select-none rounded-[1.1rem] shadow-lg transition-transform duration-slow group-hover:scale-105 sm:h-[4.5rem] sm:w-[4.5rem]"
      />
      <span aria-hidden="true" className="absolute left-3 top-3 rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-white/85 backdrop-blur">
        {SECTION_LABELS[app.section]}
      </span>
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
 * The suite: every available app in one turning glass ring, after bilo.dev's
 * projects carousel. The pills choose which of the launcher's two groups it
 * shows (at least one stays on). Each card links to that app's slide on the
 * Apps page.
 */
export const Suite = () => {
  const [on, setOn] = useState<SiteAppSection[]>(ALL);
  const apps = useMemo(() => SITE_APPS.filter((app) => on.includes(app.section)), [on]);

  const toggle = (group: SiteAppSection) =>
    setOn((prev) =>
      prev.includes(group)
        ? prev.length > 1
          ? prev.filter((g) => g !== group)
          : prev
        : ALL.filter((g) => g === group || prev.includes(g)),
    );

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

      <Reveal className="mt-8">
        <div role="group" aria-label="Show in the carousel" className="flex flex-wrap justify-center gap-2">
          {GROUPS.map((group) => {
            const pressed = on.includes(group.id);
            const last = pressed && on.length === 1;
            return (
              <button
                key={group.id}
                type="button"
                aria-pressed={pressed}
                aria-disabled={last || undefined}
                title={last ? 'At least one stays on' : undefined}
                onClick={() => toggle(group.id)}
                className={`ws-gc-pill${pressed ? ' ws-gc-pill--on' : ''}${last ? ' cursor-not-allowed' : ''}`}
              >
                {pressed ? <LuCheck aria-hidden="true" className="h-3.5 w-3.5" /> : <span aria-hidden="true" className="ws-gc-pill-dot" />}
                {group.label}
              </button>
            );
          })}
        </div>
      </Reveal>

      <div className="mt-4">
        <GlassCarousel
          key={on.join('+')}
          items={apps}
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
