import { useRef } from "react";
import type { Workflow } from './data/agentic-workflows';
import { useAmbientVideo } from '../hooks/use-ambient-video';
import {
  workflowHeroes,
  workflowPosterUrl,
  workflowVideoUrl,
} from './data/workflow-heroes';

/**
 * The top of a workflow page: the description beside the episode's video. The page's diagrams
 * follow full width. One column on phones, in the order video, description. The video never
 * autoplays (so reduced motion holds and nothing plays with sound); it loads only when played.
 * Behind both, the same video loops muted and blurred under a scrim, so the text stays legible;
 * it plays only on screen, with the tab visible and motion allowed (`useAmbientVideo`).
 */
export function WorkflowHero({ workflow }: { workflow: Workflow }) {
  const ambient = useRef<HTMLVideoElement>(null);
  useAmbientVideo(ambient);
  const hero = workflowHeroes[workflow.slug];
  if (!hero) return null;

  return (
    <section
      aria-label={`${workflow.title}: video and overview`}
      className="relative isolate overflow-hidden rounded-2xl border border-line p-4 sm:p-6"
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <video
          ref={ambient}
          className="h-full w-full scale-110 object-cover blur-md"
          loop
          muted
          playsInline
          preload="none"
          poster={workflowPosterUrl(workflow.slug)}
          tabIndex={-1}
          data-ambient
        >
          <source src={workflowVideoUrl(workflow.slug)} type="video/mp4" />
        </video>
        <div className="absolute inset-0 wf-scrim" />
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-2 lg:gap-10">
        <div className="space-y-4 lg:order-last">
          {hero.taglines && (
            <h3 className="text-center text-xl font-semibold sm:text-2xl">
              {hero.taglines[0]}
            </h3>
          )}
          <div className="surface overflow-hidden p-2">
            <video
              className="aspect-video w-full rounded-lg bg-bg-elevated"
              controls
              playsInline
              preload="none"
              poster={workflowPosterUrl(workflow.slug)}
              aria-label={`${workflow.title}, the video`}
            >
              <source src={workflowVideoUrl(workflow.slug)} type="video/mp4" />
              Your browser can’t play this video.
            </video>
          </div>
          {hero.taglines && (
            <h3 className="text-center text-xl font-semibold sm:text-2xl">
              {hero.taglines[1]}
            </h3>
          )}
        </div>
        <div className="space-y-4 text-base text-fg/85 sm:text-lg lg:order-first">
          {hero.description.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </div>
    </section>
  );
}
