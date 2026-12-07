import type { ReactNode } from 'react';

import logoUrl from '../assets/logo.png';
import { useUiStore } from '../store/ui-store';

/**
 * The midnite crescent and wordmark.
 *
 * The mark comes straight from the midnite app (its `logo.PNG`), and the
 * wordmark is set in Damion (SIL OFL), the brand face every midnite surface
 * wears — the website, the launcher and the videos set the same word in the
 * same file. Sharing the assets rather than approximating them is the point:
 * this is one product family, and a near-miss logo reads worse than none.
 *
 * midnite's own <Wordmark> carries a live font/case/size picker for trialling
 * faces; that machinery is deliberately not copied. Here the brand is settled,
 * so it is one face and one spelling.
 */

/**
 * The crescent, treated as midnite treats it: a rounded coin with a hairline
 * ring.
 *
 * Rendered as an image, not a CSS mask. The source is an *opaque* disc — a black
 * crescent on a white ground, transparent only outside the circle — so a mask
 * (which reads only the alpha channel) flattens it to a featureless dot. The
 * white ground is deliberate; it is what makes one asset work on both themes,
 * and the ring keeps it from floating on a light surface.
 */
export function BrandMark({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <img
      src={logoUrl}
      alt=""
      aria-hidden
      draggable={false}
      className={`${className} shrink-0 select-none rounded-full object-cover ring-1 ring-border/60`}
    />
  );
}

/**
 * "Midnite Studio" — the brand face for the name, the UI face for the qualifier.
 *
 * The two words are weighted differently on purpose: `Midnite` is the brand and
 * is set in Damion, the brand face (`--font-brand`, `styles.css`). `Studio` says which of its apps this is, so it
 * stays in the UI face — setting both in the display face would read as one
 * made-up word.
 *
 * Matches the display name everywhere else: electron-builder's `productName`,
 * `app.setName`, and the document title.
 */
export function Wordmark({
  className = '',
  gradient = false,
  animated = false,
  word = 'Midnite',
}: {
  className?: string;
  /** Paints the brand word in the brand gradient (the setup finale); "Studio" never wears it. */
  gradient?: boolean;
  /** The gradient, drifting (`.brand-gradient-flow`; static under reduced motion). Implies `gradient`. */
  animated?: boolean;
  /** The brand word's spelling; the side nav sets "Midnyte". */
  word?: string;
}) {
  return (
    <span className={`select-none whitespace-nowrap leading-none ${className}`}>
      <span
        className={`font-brand text-[1.35em] tracking-wide ${gradient || animated ? 'setup-brand-gradient' : ''} ${animated ? 'brand-gradient-flow' : ''}`}
      >
        {word}
      </span>
      <span className="ml-1.5 font-medium text-muted-foreground">Studio</span>
    </span>
  );
}

/** Mark + wordmark, the pairing used in the rail and the title bar. */
export function Brand({
  className = '',
  showWordmark = true,
  markClassName,
  wordmarkClassName = 'text-sm',
  animated = false,
  word,
  'data-testid': testId,
}: {
  /** Forwarded to `<Wordmark>`: the animated brand gradient. */
  animated?: boolean;
  /** Forwarded to `<Wordmark>`: the brand word's spelling. */
  word?: string;
  className?: string;
  showWordmark?: boolean;
  markClassName?: string;
  wordmarkClassName?: string;
  'data-testid'?: string;
}) {
  return (
    <span data-testid={testId} className={`flex items-center gap-2 ${className}`}>
      <BrandMark className={markClassName} />
      {showWordmark ? <Wordmark className={wordmarkClassName} animated={animated} word={word} /> : null}
    </span>
  );
}

/**
 * The brand, as the way home.
 *
 * Clicking a product's mark going to its front page is a convention old
 * enough that leaving it inert reads as a broken link — so both places the
 * brand appears (the rail's header and the title bar's wordmark) wrap it in
 * this. It navigates to the `landing` view, whose path is `/`.
 *
 * A wrapper rather than a prop on `<Brand>`/`<Wordmark>`: the mark also
 * appears on the empty workspace, the browser's new-tab page, the dashboard
 * header and the collapsed FAB, none of which is a link, and a `linkToHome`
 * flag defaulting to off would put the decision in five call sites instead of
 * two.
 */
export function BrandHomeButton({
  children,
  className = '',
  label = 'Go to the landing page',
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  const setActiveView = useUiStore((s) => s.setActiveView);
  const isHome = useUiStore((s) => s.activeView === 'landing');
  return (
    <button
      type="button"
      onClick={() => setActiveView('landing')}
      aria-label={label}
      aria-current={isHome ? 'page' : undefined}
      title={label}
      className={`flex min-w-0 items-center rounded-md transition-opacity hover:opacity-80 ${className}`}
    >
      {children}
    </button>
  );
}
