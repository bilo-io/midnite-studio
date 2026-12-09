import { Eyebrow, Heading, Lede, Reveal, Section } from '../../components';
import { workflows } from '../../workflows/data/agentic-workflows';
import { WorkflowCarousel } from '../../workflows/workflow-carousel';

/**
 * Agentic workflows: bilo.dev's carousel of ways to work with coding agents, each card opening a
 * page of its own (`/agentic-workflows/<slug>/`). The copy is bilo.dev's, word for word; the
 * heading is built from this site's own section parts so it sits in the page like its neighbours.
 * The data, diagrams and pages live in `src/workflows/`, copied from bilo.dev; its videos are
 * loaded from where bilo.dev serves them, never copied here.
 */
export const Workflows = () => (
  <Section id="agentic-workflows" label="Workflows">
    <Reveal>
      <div className="flex flex-col items-center gap-4 text-center">
        <Eyebrow>Agentic Workflows</Eyebrow>
        <Heading level={2} typeIn>
          Agentic workflows
        </Heading>
        <Lede className="text-center" typeIn>
          Ways of working with coding agents, each redrawn as an interactive diagram. Open one and tap
          any step to learn more.
        </Lede>
      </div>
    </Reveal>

    <div className="wf-scope mt-12 sm:mt-16">
      <WorkflowCarousel items={workflows} />
    </div>
  </Section>
);
