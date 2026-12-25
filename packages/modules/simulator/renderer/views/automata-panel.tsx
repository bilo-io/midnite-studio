import { useMemo, useState, type ReactNode } from 'react';

import { InspectorDrawer, InspectorSection, ParameterControl } from '../components/parameter-inspector';
import { PatternIcon, PresetGallery, type PresetGalleryItem } from '../components/preset-gallery';
import { ELEMENTARY_MAX_WIDTH, ELEMENTARY_MIN_WIDTH, type ElementaryParams } from '../sims/elementary';
import { LIFE_DEFAULTS, LIFE_PRESETS, parseRule, RULE_HINT, type LifeParams } from '../sims/life';
import { parseRle, PATTERNS, fitProblem, type RlePattern } from '../sims/rle';
import type { AutomataColorMode } from '../sims/visual-helpers';

export type Mode = 'life' | 'elementary';

const SIZES = [64, 128, 256, 512, 1024];
const WIDTHS = [128, 256, 512, 1024];
const field = 'rounded border border-border bg-background px-1.5 py-0.5 text-xs';
const label = 'flex flex-col gap-1 text-xs text-muted-foreground';

const PATTERN_BLURBS: Record<string, string> = {
  Glider: 'Classic diagonal spaceship',
  'Lightweight spaceship': 'Fast orthogonal traveller',
  Pulsar: 'Period-3 symmetric oscillator',
  'R-pentomino': 'Methuselah erupting for 1103 ticks',
  'Gosper glider gun': 'First known infinite glider emitter',
};

type Props = {
  mode: Mode;
  onMode(mode: Mode): void;
  life: LifeParams;
  onLife(life: LifeParams): void;
  elementary: ElementaryParams;
  onElementary(params: ElementaryParams): void;
  /** Stamps a pattern at the grid centre; returns an error message when it cannot (too big, no grid yet). */
  onStamp(pattern: RlePattern): string | null;
  onPreviewPattern?: (pattern: RlePattern | null) => void;
  previewActive?: boolean;
  colorMode?: AutomataColorMode;
  onColorMode?: (mode: AutomataColorMode) => void;
  showGrid?: boolean;
  onShowGrid?: (show: boolean) => void;
  gridSize: [number, number];
  /** Rendered at the foot of the panel (the scenario list). */
  children?: ReactNode;
};

/** The side panel: mode toggle, collapsible sections, rule, size, density, pattern gallery and RLE paste (Phase 127 Theme C.4, upgraded Phase 158 Theme H). */
export function AutomataPanel(p: Props) {
  const [customRule, setCustomRule] = useState<string | null>(null);
  const [pattern, setPattern] = useState(PATTERNS[0]!.name);
  const [pasting, setPasting] = useState(false);
  const [rleText, setRleText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const stamp = (parsed: RlePattern | { error: string }) => {
    if ('error' in parsed) return setProblem(parsed.error);
    const fit = fitProblem(parsed, p.gridSize[0], p.gridSize[1]);
    const err = fit ?? p.onStamp(parsed);
    setProblem(err);
    if (err === null) setPasting(false);
  };

  const patternItems = useMemo<PresetGalleryItem[]>(
    () =>
      PATTERNS.map((x) => {
        const parsed = parseRle(x.rle);
        const cells = 'error' in parsed ? [] : parsed.cells;
        const w = 'error' in parsed ? 1 : parsed.width;
        const h = 'error' in parsed ? 1 : parsed.height;
        return {
          id: x.name,
          title: x.name,
          blurb: PATTERN_BLURBS[x.name] ?? `${w}×${h} RLE pattern`,
          badge: `${cells.length}`,
          icon: <PatternIcon cells={cells} width={w} height={h} />,
        };
      }),
    [],
  );

  const ruleText = customRule ?? p.life.rule;
  const ruleValid = parseRule(ruleText) !== null;
  const presetValue = LIFE_PRESETS.find((x) => x.rule === p.life.rule)?.rule ?? 'custom';

  return (
    <InspectorDrawer label="Sandbox settings" storageKey="automata" title="Automata Inspector">
      <div role="tablist" aria-label="Mode" className="flex gap-1 rounded-md border border-border bg-background/70 p-0.5">
        {(['life', 'elementary'] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={p.mode === m}
            className={`flex-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
              p.mode === m ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
            onClick={() => p.onMode(m)}
          >
            {m === 'life' ? 'Life-like' : 'Elementary'}
          </button>
        ))}
      </div>

      {p.mode === 'life' ? (
        <>
          <InspectorSection title="Physics" storageKey="automata-life-physics">
            <label className={label}>
              Rule preset
              <select
                className={field}
                value={presetValue}
                onChange={(e) => {
                  if (e.target.value === 'custom') return;
                  setCustomRule(null);
                  p.onLife({ ...p.life, rule: e.target.value });
                }}
              >
                {LIFE_PRESETS.map((x) => (
                  <option key={x.rule} value={x.rule}>
                    {x.label} ({x.rule})
                  </option>
                ))}
                <option value="custom">Custom</option>
              </select>
            </label>
            <label className={label}>
              Custom rule
              <input
                className={field}
                aria-invalid={!ruleValid}
                value={ruleText}
                onChange={(e) => {
                  setCustomRule(e.target.value);
                  if (parseRule(e.target.value) !== null) p.onLife({ ...p.life, rule: e.target.value.toUpperCase() });
                }}
                onBlur={() => ruleValid && setCustomRule(null)}
              />
              {!ruleValid && <span className="text-destructive">{RULE_HINT}</span>}
            </label>
            <label className={label}>
              Grid size
              <select
                className={field}
                value={p.life.width}
                onChange={(e) => p.onLife({ ...p.life, width: Number(e.target.value), height: Number(e.target.value) })}
              >
                {SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}×{s}
                  </option>
                ))}
              </select>
            </label>
            <ParameterControl
              label="Density"
              value={Math.round(p.life.density * 100)}
              defaultValue={Math.round(LIFE_DEFAULTS.density * 100)}
              min={0}
              max={100}
              step={5}
              unit="%"
              onChange={(pct) => p.onLife({ ...p.life, density: pct / 100 })}
            />
          </InspectorSection>

          <InspectorSection title="Initial Conditions" storageKey="automata-life-patterns" badge={String(PATTERNS.length)}>
            <PresetGallery ariaLabel="Life pattern gallery" items={patternItems} selectedId={pattern} onSelect={setPattern} />
            <div className="flex gap-1">
              <button
                type="button"
                className="flex-1 rounded bg-muted px-2 py-1 text-xs font-medium hover:bg-muted/80"
                onClick={() => stamp(parseRle(PATTERNS.find((x) => x.name === pattern)!.rle))}
              >
                Stamp
              </button>
              <button
                type="button"
                className={`flex-1 rounded px-2 py-1 text-xs font-medium ${
                  p.previewActive ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-muted/80'
                }`}
                onClick={() => {
                  if (p.previewActive) {
                    p.onPreviewPattern?.(null);
                    return;
                  }
                  const parsed = parseRle(PATTERNS.find((x) => x.name === pattern)!.rle);
                  if ('error' in parsed) setProblem(parsed.error);
                  else {
                    setProblem(null);
                    p.onPreviewPattern?.(parsed);
                  }
                }}
              >
                {p.previewActive ? 'Cancel' : 'Place…'}
              </button>
              <button
                type="button"
                className="flex-1 rounded bg-muted px-2 py-1 text-xs font-medium hover:bg-muted/80"
                onClick={() => setPasting(true)}
              >
                Paste RLE…
              </button>
            </div>
            {pasting && (
              <div role="dialog" aria-label="Paste RLE" className="flex flex-col gap-1 rounded border border-border p-2">
                <textarea aria-label="RLE" rows={6} className={field} value={rleText} onChange={(e) => setRleText(e.target.value)} />
                <div className="flex gap-1">
                  <button
                    type="button"
                    className="flex-1 rounded bg-primary px-2 py-1 text-xs text-primary-foreground"
                    onClick={() => stamp(parseRle(rleText))}
                  >
                    Stamp
                  </button>
                  <button
                    type="button"
                    className="flex-1 rounded bg-muted px-2 py-1 text-xs"
                    onClick={() => {
                      setPasting(false);
                      setProblem(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {problem !== null && (
              <span role="alert" className="text-xs text-destructive">
                {problem}
              </span>
            )}
            <p className="text-[11px] text-muted-foreground">
              Drag to draw, right-drag or Alt to erase, middle/Space/Shift-drag to pan, wheel to zoom.
            </p>
          </InspectorSection>
        </>
      ) : (
        <InspectorSection title="Physics" storageKey="automata-elem-physics">
          <label className={label}>
            Rule (0–255)
            <input
              type="number"
              min={0}
              max={255}
              className={field}
              value={p.elementary.rule}
              onChange={(e) =>
                p.onElementary({ ...p.elementary, rule: Math.min(255, Math.max(0, Math.round(Number(e.target.value) || 0))) })
              }
            />
          </label>
          <label className={label}>
            Width
            <select
              className={field}
              value={p.elementary.width}
              onChange={(e) => p.onElementary({ ...p.elementary, width: Number(e.target.value) })}
            >
              {WIDTHS.filter((x) => x >= ELEMENTARY_MIN_WIDTH && x <= ELEMENTARY_MAX_WIDTH).map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Start
            <select
              className={field}
              value={p.elementary.start}
              onChange={(e) => p.onElementary({ ...p.elementary, start: e.target.value as ElementaryParams['start'] })}
            >
              <option value="single">Single cell</option>
              <option value="random">Random</option>
            </select>
          </label>
        </InspectorSection>
      )}

      <InspectorSection title="Visuals" storageKey="automata-visuals">
        <label className={label}>
          Coloring
          <select
            aria-label="Coloring"
            className={field}
            value={p.colorMode ?? 'classic'}
            onChange={(e) => p.onColorMode?.(e.target.value as AutomataColorMode)}
          >
            <option value="classic">Classic monochrome</option>
            <option value="heatmap">Age heatmap</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            aria-label="Gridlines"
            checked={p.showGrid ?? true}
            onChange={(e) => p.onShowGrid?.(e.target.checked)}
          />
          Gridlines (when zoomed in)
        </label>
      </InspectorSection>
      {p.children}
    </InspectorDrawer>
  );
}
