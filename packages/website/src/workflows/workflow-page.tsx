import { useEffect } from 'react';
import { LuArrowUpRight, LuMail, LuQuote } from 'react-icons/lu';
import { SiteNav } from '../components/site-nav';
import { anchorHref, workflowHref } from '../routes';
import { Footer } from '../sections/footer/footer';
import { workflowBySlug, workflows } from './data/agentic-workflows';
import { Eyebrow, PageShell } from './page-shell';
import { WorkflowDiagramView } from './workflow-diagram-view';
import { WorkflowHero } from './workflow-hero';
import { workflowHeroes } from './data/workflow-heroes';
import { TitleCarousel } from './title-carousel';

/**
 * bilo.dev's on-site "Get in touch" goes to its own contact section; this site has none, so the
 * contact card links there instead.
 */
const CONTACT_HREF = 'https://bilo.dev/#contact';

/**
 * /agentic-workflows/:slug: one workflow's hero, diagrams and takeaways, with its source (or contact
 * link) last. Copied from bilo.dev's `WorkflowPage`; `App` only renders it for a ready slug
 * (`workflowSlugFor`), so the not-found branch there has no counterpart here.
 */
export function WorkflowPage({ slug }: { slug: string }) {
  const w = workflowBySlug(slug);
  // Moving between workflows swaps the page in place (`nav.tsx`), so the tab title follows; it
  // matches each page's own `<title>` in `agentic-workflows/<slug>/index.html`.
  useEffect(() => {
    if (w) document.title = `${w.title} · Agentic Workflows — Midnyte`;
  }, [w]);
  if (!w || w.status !== 'ready') return null;

  const ready = workflows.filter((x) => x.status === 'ready');
  const at = ready.indexOf(w);
  const hero = Boolean(workflowHeroes[w.slug]);
  const titles = ready.map((x) => ({ key: x.slug, title: x.title, to: workflowHref(x.slug) }));

  return (
    <div className="wf-scope">
    <SiteNav />
    <PageShell
      back={{ to: anchorHref('agentic-workflows'), label: 'Workflows' }}
      header={<TitleCarousel items={titles} index={at} noun="workflow" eyebrow={<Eyebrow>Agentic Workflows</Eyebrow>} />}
    >
      {/* Keyed so each workflow's diagrams and animations start afresh. */}
      <div key={w.slug}>
        {hero ? (
          <WorkflowHero workflow={w} />
        ) : (
          <div className="max-w-3xl space-y-4 text-lg text-fg-muted">
            {w.summary.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        )}

        {w.diagrams.map((d, i) => (
          <section key={d.id} className="mt-16" aria-labelledby={`diagram-${d.id}`}>
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-fg-muted">
              Diagram {i + 1} of {w.diagrams.length}
            </p>
            <h2 id={`diagram-${d.id}`} className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
              {d.title}
            </h2>
            <p className="mt-2 max-w-3xl text-fg-muted">{d.caption}</p>
            <div className="surface mt-6 p-3 sm:p-6">
              <WorkflowDiagramView diagram={d} stream={i === 0} />
            </div>
          </section>
        ))}

        {w.quote ? (
          <figure className="mt-16 max-w-3xl border-l-2 border-line pl-5">
            <LuQuote className="h-5 w-5 text-fg-muted" aria-hidden />
            <blockquote className="mt-2 text-xl font-semibold text-fg">{w.quote.text}</blockquote>
            <figcaption className="mt-2 text-sm text-fg-muted">{w.quote.by}</figcaption>
          </figure>
        ) : null}

        {w.takeaways.length ? (
          <section className="mt-16" aria-labelledby="takeaways">
            <h2 id="takeaways" className="text-2xl font-bold tracking-tight sm:text-3xl">
              Takeaways
            </h2>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {w.takeaways.map((t) => (
                <li key={t} className="surface p-4 text-sm text-fg/90">
                  {t}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {w.source ? (
          <a
            href={w.source.url}
            target="_blank"
            rel="noreferrer"
            className="surface lift mt-16 flex max-w-3xl items-start gap-3 p-4 text-sm"
          >
            <LuArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden />
            <span>
              <span className="block font-semibold text-fg">{w.source.label}</span>
              <span className="text-fg-muted">{w.source.by}</span>
            </span>
          </a>
        ) : w.contact ? (
          <a href={CONTACT_HREF} className="surface lift mt-16 flex max-w-3xl items-start gap-3 p-4 text-sm">
            <LuMail className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden />
            <span>
              <span className="block font-semibold text-fg">{w.contact.label}</span>
              <span className="text-fg-muted">{w.contact.text}</span>
            </span>
          </a>
        ) : null}
      </div>
    </PageShell>
    <Footer />
    </div>
  );
}
