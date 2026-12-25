import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LuBird,
  LuExternalLink,
  LuGrid3X3,
  LuOrbit,
  LuPause,
  LuPlay,
  LuRefreshCw,
  LuRotateCcw,
  LuSquare,
  LuTriangleAlert,
} from 'react-icons/lu';

import { bridge } from '@midnite/studio-frame';
import type { SimKind, SimScenario, SimScenarioId, SimScenarioSummary } from '@midnite/studio-shared';

import { useSim } from '../engine/sim-worker-factory';
import type { SimFrame, SimHandle } from '../engine/use-sim';
import { useOnScenariosChanged } from '../scenario-events';
import { BOIDS_DEFAULTS, BOIDS_MAX, BOIDS_STRIDE, type BoidsParams } from '../sims/boids';
import { ELEMENTARY_DEFAULTS, type ElementaryParams } from '../sims/elementary';
import { fillImage } from '../sims/grid';
import { LIFE_DEFAULTS, type LifeParams } from '../sims/life';
import { presetParams } from '../sims/nbody-presets';
import type { NBodyParams } from '../sims/nbody';
import { AGENT_CAP, PREDPREY_DEFAULTS, PREDPREY_STRIDE, type PredPreyParams } from '../sims/predprey';
import {
  decodeScenarioState,
  parseBoidsParams,
  parseElementaryParams,
  parseLifeParams,
  parseNBodyParams,
  parsePredPreyParams,
  sameJson,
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

/** What Sync and re-linking write back to the cell: the whole scenario reference, so no field is left behind. */
export type ScenarioPatch = {
  scenarioId: SimScenarioId;
  simKind: SimKind;
  title: string;
  seed: number;
  paramsSnapshot: Record<string, unknown>;
};

const patchFrom = (s: SimScenario): ScenarioPatch => ({
  scenarioId: s.id,
  simKind: s.kind,
  title: s.title,
  seed: s.seed,
  paramsSnapshot: s.params,
});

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
  onSyncParams?: (patch: ScenarioPatch) => void;
};

/**
 * Rich resting card and lazy inline preview for a Simulator scenario embedded in a host (e.g. a Science
 * notebook cell). In resting state (`active === false`) it renders zero `<canvas>` / WebGL contexts.
 *
 * It shows and runs what the cell stores, so a notebook keeps saying what it said when it was written. When the
 * saved scenario has since changed, a notice offers Sync, which copies the scenario into the cell.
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

  const load = useCallback(async (isCurrent: () => boolean) => {
    const simBridge = bridge()?.simulator;
    if (!simBridge) return;
    let found: SimScenario | null = null;
    try {
      const res = await simBridge.read({ id: scenarioId });
      if (res.ok) found = res.value.scenario;
    } catch {
      // Reads as missing, below.
    }
    if (!isCurrent()) return;
    setScenario(found);
    setMissing(found === null);
  }, [scenarioId]);

  const currentLoad = useRef<symbol | null>(null);
  const reload = useCallback(() => {
    const token = Symbol('load');
    currentLoad.current = token;
    void load(() => currentLoad.current === token);
  }, [load]);
  useEffect(() => {
    reload();
    return () => void (currentLoad.current = null);
  }, [reload]);
  // The notebook stays mounted beside Simulator in Studio, so a save there has to reach this card.
  useOnScenariosChanged(reload);

  const params = useMemo<Record<string, unknown>>(() => paramsSnapshot ?? scenario?.params ?? {}, [paramsSnapshot, scenario]);
  const outOfSync =
    scenario !== null &&
    (scenario.kind !== simKind || scenario.title !== title || scenario.seed !== seed || !sameJson(scenario.params, params));
  const meta = KIND_META[simKind];
  const KindIcon = meta.Icon;

  const paramEntries = useMemo(
    () =>
      Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== null && typeof v !== 'object')
        .slice(0, 6),
    [params],
  );

  return (
    <div
      data-testid="embedded-sim-card"
      data-active={active ? 'true' : 'false'}
      data-sim-kind={simKind}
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
          <h3 className="truncate font-medium">{title}</h3>
          <span className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] opacity-80">
            seed {seed}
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
              disabled={missing && !paramsSnapshot}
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
            {paramsSnapshot ? (
              <span>
                Scenario <span className="font-mono">{scenarioId}</span> was not found. Showing the parameters saved in this cell.
              </span>
            ) : (
              'No saved scenario is linked to this cell.'
            )}
          </span>
          {onSyncParams ? <LinkScenario onLink={(s) => onSyncParams(patchFrom(s))} /> : null}
        </div>
      ) : outOfSync ? (
        <div
          role="status"
          data-testid="embedded-sim-out-of-sync"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs"
        >
          <span>The saved scenario is different from this cell.</span>
          {onSyncParams ? (
            <button
              type="button"
              title="Copy the saved scenario into this cell"
              onClick={() => onSyncParams(patchFrom(scenario))}
              className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-muted"
            >
              <LuRefreshCw className="h-3 w-3" aria-hidden />
              Sync
            </button>
          ) : null}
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
          // A sim reads its params once, at the start: other params are another run.
          key={JSON.stringify([simKind, seed, params])}
          kind={simKind}
          seed={seed}
          params={params}
          state={scenario !== null && !outOfSync ? scenario.state : undefined}
          onStop={onDeactivate}
        />
      ) : null}
    </div>
  );
}

/** Picks a saved scenario for a cell whose own is gone, or that never had one. */
function LinkScenario({ onLink }: { onLink: (scenario: SimScenario) => void }) {
  const [saved, setSaved] = useState<SimScenarioSummary[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const alive = useRef(true);
  const refresh = useCallback(() => {
    void bridge()
      ?.simulator?.list()
      .then(
        (res) => alive.current && setSaved(res.ok ? res.value.scenarios : []),
        () => alive.current && setSaved([]),
      );
  }, []);
  useEffect(() => {
    alive.current = true;
    refresh();
    return () => void (alive.current = false);
  }, [refresh]);
  useOnScenariosChanged(refresh);

  const link = async (id: SimScenarioId) => {
    setProblem(null);
    const res = await bridge()?.simulator?.read({ id });
    if (!alive.current) return;
    if (res?.ok) onLink(res.value.scenario);
    else setProblem('That scenario could not be read.');
  };

  if (saved === null) return null;
  if (saved.length === 0) return <span className="opacity-70">Save one in Simulator to link it here.</span>;
  return (
    <span className="inline-flex items-center gap-2">
      {problem !== null ? (
        <span role="alert" className="text-destructive">
          {problem}
        </span>
      ) : null}
      <select
        aria-label="Link a saved scenario"
        value=""
        onChange={(e) => void link(e.target.value)}
        className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px]"
      >
        <option value="" disabled>
          Link a scenario…
        </option>
        {saved.map((s) => (
          <option key={s.id} value={s.id}>
            {s.title} · {KIND_META[s.kind].label}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Starts a preview from the scenario's saved state (a drawn Life pattern, a run in progress), and again on Reset. */
function useStartState(sim: SimHandle, kind: SimKind, raw: unknown, params: unknown): () => void {
  const start = useMemo(() => decodeScenarioState(kind, raw, params), [kind, raw, params]);
  const latest = useRef(sim);
  latest.current = sim;
  useEffect(() => {
    if (start !== null) latest.current.restore(start);
  }, [start]);
  return () => {
    sim.reset();
    if (start !== null) sim.restore(start);
  };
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
  state,
  onStop,
}: {
  kind: SimKind;
  seed: number;
  params: Record<string, unknown>;
  state: unknown;
  onStop: () => void;
}) {
  if (kind === 'life' || kind === 'elementary') {
    return <MiniAutomataPreview kind={kind} seed={seed} params={params} state={state} onStop={onStop} />;
  }
  if (kind === 'nbody') {
    return <MiniNBodyPreview seed={seed} params={params} state={state} onStop={onStop} />;
  }
  return <MiniAgentsPreview kind={kind} seed={seed} params={params} state={state} onStop={onStop} />;
}

function MiniAutomataPreview({
  kind,
  seed,
  params,
  state,
  onStop,
}: {
  kind: 'life' | 'elementary';
  seed: number;
  params: Record<string, unknown>;
  state: unknown;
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
  const reset = useStartState(sim, kind, state, resolved);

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
        onReset={reset}
        onStop={onStop}
      />
    </div>
  );
}

function MiniNBodyPreview({
  seed,
  params,
  state,
  onStop,
}: {
  seed: number;
  params: Record<string, unknown>;
  state: unknown;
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
  const reset = useStartState(sim, 'nbody', state, resolved);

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
        onReset={reset}
        onStop={onStop}
      />
    </div>
  );
}

function MiniAgentsPreview({
  kind,
  seed,
  params,
  state,
  onStop,
}: {
  kind: 'boids' | 'predprey';
  seed: number;
  params: Record<string, unknown>;
  state: unknown;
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
  const reset = useStartState(sim, kind, state, resolved);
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
        onReset={reset}
        onStop={onStop}
      />
    </div>
  );
}
