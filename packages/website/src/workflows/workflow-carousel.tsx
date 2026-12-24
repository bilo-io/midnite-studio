import { Link } from './nav';
import { workflowHref } from '../routes';
import { LuArrowRight, LuClock } from 'react-icons/lu';
import type { Workflow } from './data/agentic-workflows';
import { GlassCarousel, type CardSlot } from '../components/glass-carousel';
import { FlowDiagram } from './flow-diagram';

function Card({ w, index, total, slot }: { w: Workflow; index: number; total: number; slot: CardSlot }) {
  const ready = w.status === 'ready';
  const hero = w.diagrams[0];
  const body = (
    <div className="relative z-[1] flex h-full flex-col">
      <div className="relative flex h-40 items-center justify-center overflow-hidden border-b border-line/60 bg-bg-elevated/20 px-6 py-3 sm:h-44">
        {hero ? (
          <FlowDiagram diagram={hero} preview stream className="max-h-full w-[82%] max-w-[24rem]" />
        ) : (
          <span className="chip text-fg-muted">
            <LuClock className="h-3 w-3" aria-hidden /> Coming soon
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col px-5 py-4">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-fg-muted">
          {String(index + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
        </p>
        <h3 className="mt-1 text-lg font-semibold">{w.title}</h3>
        <p className="mt-1 line-clamp-2 flex-1 text-sm text-fg-muted">{w.tagline}</p>
        {ready ? (
          <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-fg">
            Explore <LuArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" aria-hidden />
          </span>
        ) : null}
      </div>
    </div>
  );
  return ready ? (
    <Link to={workflowHref(w.slug)} {...slot.cardProps}>
      {body}
    </Link>
  ) : (
    <article {...slot.cardProps}>{body}</article>
  );
}

/** The workflows as a ring of glass cards: the selected one in the middle, its neighbours at either side. */
export function WorkflowCarousel({ items }: { items: Workflow[] }) {
  return (
    <GlassCarousel
      items={items}
      keyOf={(w) => w.slug}
      titleOf={(w) => w.title}
      label="Agentic workflows"
      noun="workflow"
      renderCard={(w, i, slot) => <Card w={w} index={i} total={items.length} slot={slot} />}
    />
  );
}
