import { LuTerminal } from 'react-icons/lu';

import { appShotHref } from '../../apps/catalog';
import { Eyebrow, GlowCard, Heading, Lede, Reveal, Section } from '../../components';

/**
 * Midnite Studio, the superset: every app beside every other in one window.
 * Shown in Studio mode only (the nav's pill), right under the hero, which now
 * carries the launch promo and plays Studio's screen recording behind its
 * copy: so this one shows Studio's own screen loop beside what it is for.
 */
export const Studio = () => (
  <Section id="studio" label="Studio" className="bg-bg-sunken">
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-center lg:gap-14">
      <Reveal>
        <div className="flex flex-col items-start gap-4">
          <Eyebrow>Midnyte Studio</Eyebrow>
          <Heading level={2} typeIn>
            Every app in one window
          </Heading>
          <Lede typeIn>
            Pick an app from the rail and it opens beside the others, sharing one terminal, one docked
            browser, one companion and one set of agents. Move from your commit graph to your notes to
            your ledger without leaving the window you are in.
          </Lede>
          <p className="flex items-center gap-2 text-sm text-fg-subtle">
            <LuTerminal aria-hidden="true" className="shrink-0" />
            <span>
              Git is the real CLI, so your credential helpers, SSH agent and commit signing work
              with no configuration of ours.
            </span>
          </p>
        </div>
      </Reveal>

      <Reveal delay={120}>
        <GlowCard bare glow="accent" className="aspect-[4/3] w-full">
          <img
            src={appShotHref('studio')}
            alt="Midnyte Studio cycling through its home screen, the commit graph and the dashboard."
            width={640}
            height={480}
            loading="lazy"
            decoding="async"
            className="block h-full w-full object-cover"
          />
        </GlowCard>
      </Reveal>
    </div>

  </Section>
);
