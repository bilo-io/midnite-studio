import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LuBird,
  LuExternalLink,
  LuGrid3X3,
  LuOrbit,
  LuPause,
  LuPlay,
  LuRotateCcw,
  LuSquare,
  LuTriangleAlert,
} from 'react-icons/lu';

import { bridge } from '@midnite/studio-frame';
import type { SimKind, SimScenario, SimScenarioId } from '@midnite/studio-shared';

import { useSim } from '../engine/sim-worker-factory';
import type { SimFrame } from '../engine/use-sim';
import { BOIDS_DEFAULTS, BOIDS_MAX, BOIDS_STRIDE, type BoidsParams } from '../sims/boids';
import { ELEMENTARY_DEFAULTS, type ElementaryParams } from '../sims/elementary';
import { fillImage } from '../sims/grid';
import { LIFE_DEFAULTS, type LifeParams } from '../sims/life';
import { presetParams } from '../sims/nbody-presets';
import type { NBodyParams } from '../sims/nbody';
import { AGENT_CAP, PREDPREY_DEFAULTS, PREDPREY_STRIDE, type PredPreyParams } from '../sims/predprey';
import {
  parseBoidsParams,
  parseElementaryParams,
  parseLifeParams,
  parseNBodyParams,
  parsePredPreyParams,
} from '../sims/scenario-codec';
import { createTrails } from '../sims/trails';
import type { AgentStoreRef } from '../views/agents-scene';
import type { NBodyStore } from '../views/nbody-scene';
import { relativeTime } from './relative-time';

const LazyNBodyScene = lazy(async () => {
  const m = await import('../views/nbody-scene');
  return { default: m.NBodyScene };
});

const LazyAgentsScene = lazy(async () => {
  const m = await import('../views/agents-scene');
  return { default: m.AgentsScene };
});

const KIND_META: Record<SimKind, { label: string; color: string; Icon: typeof LuGrid3X3 }> = {
  life: { label: 'Game of Life', color: '#10b981', Icon: LuGrid3X3 },
  elementary: { label: 'Elementary CA', color: '#14b8a6', Icon: LuGrid3X3 },
  nbody: { label: 'N-body Gravity', color: '#8b5cf6', Icon: LuOrbit },
  boids: { label: 'Boids Flocking', color: '#6366f1', Icon: LuBird },
  predprey: { label: 'Predator–Prey', color: '#f59e0b', Icon: LuBird },
};

function formatParamValue(value: unknown): string {
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toPrecision(3);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return value.length > 24 ? `${value.slice(0, 21)}…` : value;
  if (Array.isArray(value)) return `[${value.length}]`;
  return '…';
}

export type EmbeddedSimCardProps = {
  scenarioId: SimScenarioId;
  simKind: SimKind;
  title: string;
  seed: number;
  paramsSnapshot?: Record<string, unknown>;
  notes?: string;
  active: boolean;
  onActivate: () => void;
  onDeactivate: () => void;
  onOpenInSimulator: () => void;
  onSyncParams?: (patch: { title?: string; seed?: number; paramsSnapshot?: Record<string, unknown> }) => void;
};

/**
 * Rich resting card and lazy inline preview for a Simulator scenario embedded in a host (e.g. a Science
 * notebook cell). In resting state (`active === false`) it renders zero `<canvas>` / WebGL contexts.
 */
export function EmbeddedSimCard({
  scenarioId,
  simKind,
  title,
  seed,
  paramsSnapshot,
  notes,
  active,
  onActivate,
  onDeactivate,
  onOpenInSimulator,
  onSyncParams,
}: EmbeddedSimCardProps) {
  const [scenario, setScenario] = useState<SimScenario | null>(null);
  const [missing, setMissing] = useState(false);
  const [useSnapshot, setUseSnapshot] = useState(false);

  useEffect(() => {
    let alive = true;
    const simBridge = bridge()?.simulator;
    if (!simBridge) return;
    void simBridge
      .read({ id: scenarioId })
      .then((res) => {
        if (!alive) return;
        if (res.ok) {
          setScenario(res.value.scenario);
          setMissing(false);
        } else {
          setScenario(null);
          setMissing(true);
        }
      })
      .catch(() => {
        if (!alive) return;
        setScenario(null);
        setMissing(true);
      });
    return () => {
      alive = false;
    };
  }, [scenarioId]);

  const effectiveKind = scenario?.kind ?? simKind;
  const effectiveSeed = scenario?.seed ?? seed;
  const effectiveTitle = scenario?.title ?? title;
  const effectiveParams = useMemo<Record<string, unknown>>(
    () => (useSnapshot ? (paramsSnapshot ?? {}) : (scenario?.params ?? paramsSnapshot ?? {})),
    [useSnapshot, paramsSnapshot, scenario],
  );
  const meta = KIND_META[effectiveKind];
  const KindIcon = meta.Icon;

  const paramEntries = useMemo(
    () =>
      Object.entries(effectiveParams)
        .filter(([, v]) => v !== undefined && v !== null && typeof v !== 'object')
        .slice(0, 6),
    [effectiveParams],
  );

  return (
    <div
      data-testid="embedded-sim-card"
      data-active={active ? 'true' : 'false'}
      data-sim-kind={effectiveKind}
      className="flex flex-col gap-2.5 rounded-md border border-border bg-muted/20 p-3 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium"
            style={{ borderColor: `${meta.color}66` }}
          >
            <KindIcon className="h-3 w-3" style={{ color: meta.color }} aria-hidden />
            {meta.label}
          </span>
          <h3 className="truncate font-medium">{effectiveTitle}</h3>
          <span className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] opacity-80">
            seed {effectiveSeed}
          </span>
          {scenario?.updatedAt ? (
            <span className="text-[11px] opacity-60">saved {relativeTime(scenario.updatedAt)}</span>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          {!active ? (
            <button
              type="button"
              onClick={onActivate}
              disabled={missing && !paramsSnapshot && !useSnapshot}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              <LuPlay className="h-3 w-3" style={{ color: meta.color }} aria-hidden />
              Run preview
            </button>
          ) : (
            <button
              type="button"
              onClick={onDeactivate}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted"
            >
              <LuSquare className="h-3 w-3 opacity-80" aria-hidden />
              Stop preview
            </button>
          )}
          <button
            type="button"
            onClick={onOpenInSimulator}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs hover:bg-muted"
          >
            <LuExternalLink className="h-3 w-3" aria-hidden />
            Open in Simulator
          </button>
        </div>
      </div>

      {missing ? (
        <div
          role="status"
          data-testid="embedded-sim-missing"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs"
        >
          <span className="inline-flex items-center gap-1.5">
            <LuTriangleAlert className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden />
            Scenario <span className="font-mono">{scenarioId}</span> was not found.
            {paramsSnapshot ? ' Showing saved snapshot.' : ''}
          </span>
          <div className="flex items-center gap-1.5">
            {paramsSnapshot && !useSnapshot ? (
              <button
                type="button"
                onClick={() => setUseSnapshot(true)}
                className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-muted"
              >
                Use snapshot
              </button>
            ) : null}
            {onSyncParams && scenario ? (
              <button
                type="button"
                onClick={() =>
                  onSyncParams({
                    title: scenario.title,
                    seed: scenario.seed,
                    paramsSnapshot: scenario.params,
                  })
                }
                className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-muted"
              >
                Sync
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {paramEntries.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" aria-label="Parameter pills">
          {paramEntries.map(([key, value]) => (
            <span
              key={key}
              className="rounded border border-border/70 bg-background/70 px-1.5 py-0.5 font-mono text-[11px] opacity-80"
            >
              {key}: {formatParamValue(value)}
            </span>
          ))}
        </div>
      ) : null}

      {notes ? <p className="text-xs opacity-75">{notes}</p> : null}

      {active ? (
        <InlinePreview
          kind={effectiveKind}
          seed={effectiveSeed}
          params={effectiveParams}
          onStop={onDeactivate}
        />
      ) : null}
    </div>
  );
}

function InlineControls({
  playing,
  tick,
  onPlay,
  onPause,
  onReset,
  onStop,
}: {
  playing: boolean;
  tick: number;
  onPlay: () => void;
  onPause: () => void;
  onReset: () => void;
  onStop: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-border bg-background/80 px-2 py-1 text-xs">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={playing ? 'Pause preview' : 'Play preview'}
          onClick={playing ? onPause : onPlay}
          className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 hover:bg-muted"
        >
          {playing ? <LuPause className="h-3 w-3" aria-hidden /> : <LuPlay className="h-3 w-3" aria-hidden />}
          {playing ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          aria-label="Reset preview"
          onClick={onReset}
          className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 hover:bg-muted"
        >
          <LuRotateCcw className="h-3 w-3" aria-hidden />
          Reset
        </button>
        <button
          type="button"
          aria-label="Stop preview"
          onClick={onStop}
          className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 hover:bg-muted"
        >
          <LuSquare className="h-3 w-3" aria-hidden />
          Stop
        </button>
      </div>
      <span className="font-mono text-[11px] opacity-70">tick {tick}</span>
    </div>
  );
}

function InlinePreview({
  kind,
  seed,
  params,
  onStop,
}: {
  kind: SimKind;
  seed: number;
  params: Record<string, unknown>;
  onStop: () => void;
}) {
  if (kind === 'life' || kind === 'elementary') {
    return <MiniAutomataPreview kind={kind} seed={seed} params={params} onStop={onStop} />;
  }
  if (kind === 'nbody') {
    return <MiniNBodyPreview seed={seed} params={params} onStop={onStop} />;
  }
  return <MiniAgentsPreview kind={kind} seed={seed} params={params} onStop={onStop} />;
}

function MiniAutomataPreview({
  kind,
  seed,
  params,
  onStop,
}: {
  kind: 'life' | 'elementary';
  seed: number;
  params: Record<string, unknown>;
  onStop: () => void;
}) {
  const resolved = useMemo<LifeParams | ElementaryParams>(() => {
    if (kind === 'life') return parseLifeParams(params) ?? LIFE_DEFAULTS;
    return parseElementaryParams(params) ?? ELEMENTARY_DEFAULTS;
  }, [kind, params]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<ImageData | null>(null);
  const gw = resolved.width;
  const gh = resolved.height;

  const onFrame = useCallback(
    (frame: SimFrame) => {
      if (frame.data.length !== gw * gh) return;
      const ctx = canvasRef.current?.getContext('2d');
      if (!ctx) return;
      if (!imageRef.current || imageRef.current.width !== gw || imageRef.current.height !== gh) {
        imageRef.current = ctx.createImageData(gw, gh);
      }
      fillImage(imageRef.current, frame.data, gw * gh);
      ctx.putImageData(imageRef.current, 0, 0);
    },
    [gw, gh],
  );

  const sim = useSim(kind, { params: resolved, seed, onFrame });

  return (
    <div data-testid="embedded-sim-preview" className="overflow-hidden rounded-md border border-border bg-black/90">
      <div className="flex h-48 items-center justify-center overflow-hidden">
        <canvas
          ref={canvasRef}
          width={gw}
          height={gh}
          className="max-h-full max-w-full"
          style={{ imageRendering: 'pixelated' }}
        />
      </div>
      <InlineControls
        playing={sim.playing}
        tick={sim.tick}
        onPlay={sim.play}
        onPause={sim.pause}
        onReset={sim.reset}
        onStop={onStop}
      />
    </div>
  );
}

function MiniNBodyPreview({
  seed,
  params,
  onStop,
}: {
  seed: number;
  params: Record<string, unknown>;
  onStop: () => void;
}) {
  const resolved = useMemo<NBodyParams>(() => parseNBodyParams(params) ?? presetParams('sun-earth-moon'), [params]);
  const store = useRef<NBodyStore>({
    positions: new Float32Array(3 * resolved.bodies.length),
    trails: createTrails(resolved.bodies.length),
  });
  const target = useRef({ x: 0, y: 0, z: 0 });
  const distance = useMemo(
    () => Math.max(1, ...resolved.bodies.map((b) => Math.hypot(b.x, b.y, b.z))) * 2.5,
    [resolved.bodies],
  );

  const onFrame = useCallback(({ data }: SimFrame) => {
    const s = store.current;
    if (data.length !== s.trails.count * 3) return;
    if (s.positions.length !== data.length) s.positions = new Float32Array(data.length);
    s.positions.set(data);
    s.trails.push(s.positions);
  }, []);

  const sim = useSim('nbody', { params: resolved, seed, onFrame });

  return (
    <div data-testid="embedded-sim-preview" className="overflow-hidden rounded-md border border-border bg-black/90">
      <div className="h-56 w-full">
        <Suspense fallback={<div className="flex h-full items-center justify-center text-xs opacity-60">Loading preview…</div>}>
          <LazyNBodyScene
            bodies={resolved.bodies}
            store={store}
            bodyScale={resolved.G === 1 ? 1 : 50}
            trails={true}
            distance={distance}
            target={target.current}
            showGrid={false}
            followMode="none"
            quality="standard"
            cameraPreset={null}
          />
        </Suspense>
      </div>
      <InlineControls
        playing={sim.playing}
        tick={sim.tick}
        onPlay={sim.play}
        onPause={sim.pause}
        onReset={sim.reset}
        onStop={onStop}
      />
    </div>
  );
}

function MiniAgentsPreview({
  kind,
  seed,
  params,
  onStop,
}: {
  kind: 'boids' | 'predprey';
  seed: number;
  params: Record<string, unknown>;
  onStop: () => void;
}) {
  const resolved = useMemo<BoidsParams | PredPreyParams>(() => {
    if (kind === 'boids') return parseBoidsParams(params) ?? BOIDS_DEFAULTS;
    return parsePredPreyParams(params) ?? PREDPREY_DEFAULTS;
  }, [kind, params]);

  const store = useRef<AgentStoreRef['current']>({ data: new Float32Array(0), len: 0 }) as AgentStoreRef;
  const onFrame = useCallback(({ data }: SimFrame) => {
    const s = store.current;
    if (s.data.length < data.length) s.data = new Float32Array(data.length);
    s.data.set(data);
    s.len = data.length;
  }, []);

  const sim = useSim(kind, { params: resolved, seed, onFrame });
  const colors: [string, string] = kind === 'boids' ? ['#6366f1', '#6366f1'] : ['#22c55e', '#ef4444'];

  return (
    <div data-testid="embedded-sim-preview" className="overflow-hidden rounded-md border border-border bg-black/90">
      <div className="h-56 w-full">
        <Suspense fallback={<div className="flex h-full items-center justify-center text-xs opacity-60">Loading preview…</div>}>
          <LazyAgentsScene
            store={store}
            box={resolved.box}
            stride={kind === 'boids' ? BOIDS_STRIDE : PREDPREY_STRIDE}
            max={kind === 'boids' ? BOIDS_MAX : AGENT_CAP}
            maxSpeed={kind === 'boids' ? (resolved as BoidsParams).maxSpeed : 6}
            colors={colors}
            trails={false}
            showGrid={false}
            quality="standard"
            cameraPreset={null}
          />
        </Suspense>
      </div>
      <InlineControls
        playing={sim.playing}
        tick={sim.tick}
        onPlay={sim.play}
        onPause={sim.pause}
        onReset={sim.reset}
        onStop={onStop}
      />
    </div>
  );
}
