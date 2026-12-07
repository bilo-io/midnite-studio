import { hrefFor } from '../routes';
import { SITE_MODES, setSiteMode, useSiteMode, type SiteMode } from '../site-mode';

const LABELS: Record<SiteMode, string> = { apps: 'Apps', studio: 'Studio' };

export type ModeToggleProps = {
  /** Off the landing page a choice also navigates there, since that is the page it changes. */
  offLanding?: boolean;
};

/**
 * The nav's Apps / Studio pill: which product the landing page is about.
 *
 * Two toggle buttons in a labelled group (`aria-pressed`) rather than a
 * radiogroup, because each is one press with an immediate effect and a
 * radiogroup's arrow-key roving would be a second interaction model in a bar of
 * plain links. The thumb behind them slides on `data-mode`.
 *
 * On the landing page a switch scrolls back to the top, so the new hero is what
 * the visitor sees change; elsewhere it carries the choice to the landing page.
 */
export const ModeToggle = ({ offLanding = false }: ModeToggleProps) => {
  const mode = useSiteMode();

  const choose = (next: SiteMode) => {
    setSiteMode(next);
    if (offLanding) {
      window.location.assign(hrefFor('landing'));
      return;
    }
    if (next !== mode) window.scrollTo({ top: 0 });
  };

  return (
    <div
      role="group"
      aria-label="Product"
      data-mode={offLanding ? undefined : mode}
      data-testid="mode-toggle"
      className="ws-mode-toggle relative grid grid-cols-2 rounded-full border border-line/70 bg-bg-elevated/60 p-0.5 text-xs font-medium"
    >
      <span aria-hidden="true" className="ws-mode-thumb absolute inset-y-0.5 left-0.5 w-[calc(50%-0.125rem)] rounded-full" />
      {SITE_MODES.map((option) => {
        const on = option === mode && !offLanding;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={on}
            onClick={() => choose(option)}
            className={`relative z-10 rounded-full px-3 py-1 transition-colors duration-fast ${
              on ? 'text-fg' : 'text-fg-muted hover:text-fg'
            }`}
          >
            {LABELS[option]}
          </button>
        );
      })}
    </div>
  );
};
