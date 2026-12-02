// vitest (node-style file scan, no DOM needed): two source rules for the level editor's panels (Phase 145 Theme G).
//  G2: no hex or rgb() colour literal in a DOM panel file beyond the audited list below, because a panel takes its
//      colours from theme tokens; a literal is invisible in the other theme and in high contrast.
//  G3: every motion in the level editor honours reduced motion, and the helpers do what they say.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { transitionProgress, TRANSITION_MS } from './3d/camera-transition';
import { prefersReducedMotion, pulseFrame, PULSE_MS } from './level-plan-draw';

// Vite reads the sources as text, so no node builtin enters the renderer: key `./x.tsx`, `./assets/y.ts`, `./3d/z.tsx`.
const RAW = import.meta.glob<string>(['./*.{ts,tsx}', './assets/*.{ts,tsx}', './live/*.{ts,tsx}', './3d/*.{ts,tsx}', '!./**/*.test.*'], { eager: true, query: '?raw', import: 'default' });
const sources = (dir: string): string[] => Object.keys(RAW).filter((f) => f.slice(0, f.lastIndexOf('/')) === (dir === '.' ? '.' : `./${dir}`));
const read = (f: string): string => RAW[f] ?? '';

/**
 * Colour literals a panel file may carry, and why. Canvas painters (`level-canvas`, `level-plan-draw`,
 * `level-overlay-draw`, `level-plan-capture`, `level-minimap`, `3d/`) are not panels: a canvas cannot read a CSS variable, so they
 * paint with `themeColour(token, fallback)` or a per-type legend and are outside this rule.
 */
const AUDITED: Record<string, { count: number; why: string }> = {
  'wangset-editor.tsx': { count: 3, why: 'the user\'s own swatch colour: a colour input default, the slot fill and its empty-slot tint' },
  'level-fields.tsx': { count: 1, why: 'a colour field\'s own default value' },
  'level-editor.tsx': { count: 1, why: 'the colour input\'s empty value' },
  'level-outliner.tsx': { count: 1, why: 'the legend dot for an object type with no entry in PLAN_COLOURS' },
};
const PAINTERS = new Set(['level-canvas.tsx', 'level-plan-draw.ts', 'level-overlay-draw.ts', 'level-plan-capture.ts', 'level-minimap.tsx']);
const COLOUR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g;

describe('G2 no stray colour literals in the panels', () => {
  const files = ['.', 'assets', 'live'].flatMap((d) => sources(d)).filter((f) => !PAINTERS.has(f.replace(/^\.\//, '')));
  it('scans the panel files', () => {
    expect(files.length).toBeGreaterThan(30);
  });
  for (const f of files) {
    const name = f.replace(/^\.\//, '');
    it(`${name} carries only audited colour literals`, () => {
      const found = (read(f).match(COLOUR) ?? []).length;
      expect(found, AUDITED[name]?.why ?? 'use a theme token (bg-background, text-foreground, border-border ...)').toBe(AUDITED[name]?.count ?? 0);
    });
  }
});

describe('G3 reduced motion', () => {
  afterEach(() => {
    delete document.documentElement.dataset.motion;
    vi.unstubAllGlobals();
  });

  // A coarse text check, not a proof: it finds a file that animates without ever naming the helper; the behaviour is the tests below.
  it('every file that animates names the reduced-motion check', () => {
    const files = ['.', '3d'].flatMap((d) => sources(d));
    const animates = /transition:\s*'|\banimate-[a-z]|\bTRANSITION_MS\b|\bPULSE_MS\b/;
    const offenders = files.filter((f) => animates.test(read(f)) && !/prefersReducedMotion|transitionProgress|pulseFrame/.test(read(f)) && !f.endsWith('camera-transition.ts') && !f.endsWith('level-plan-draw.ts'));
    expect(offenders).toEqual([]);
  });

  it('the camera move is over at once under reduced motion, and eases otherwise', () => {
    expect(transitionProgress(10, true)).toBe(1);
    expect(transitionProgress(TRANSITION_MS / 2, false)).toBe(0.5);
  });

  it('the agent pulse is a static ring under reduced motion', () => {
    expect(pulseFrame({ ids: [1], startedAt: 0 }, PULSE_MS / 2, true)).toEqual({ grow: 0, alpha: 1 });
    expect(pulseFrame({ ids: [1], startedAt: 0 }, PULSE_MS / 2, false)?.alpha).toBeCloseTo(0.5);
  });

  it('reads data-motion first, then the OS setting', () => {
    const media = vi.fn(() => ({ matches: true }));
    vi.stubGlobal('matchMedia', media);
    expect(prefersReducedMotion()).toBe(true);
    expect(media).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
    document.documentElement.dataset.motion = 'full';
    expect(prefersReducedMotion()).toBe(false);
    document.documentElement.dataset.motion = 'reduced';
    media.mockClear();
    expect(prefersReducedMotion()).toBe(true);
    expect(media).not.toHaveBeenCalled();
  });
});
