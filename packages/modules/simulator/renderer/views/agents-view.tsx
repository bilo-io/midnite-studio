import { useCallback, useEffect, useRef, useState } from 'react';

import type { SimScenario } from '@midnite/studio-shared';

import { CameraPresetBar, type CameraPresetOption } from '../components/camera-preset-bar';
import { InspectorDrawer, InspectorSection, ParameterControl } from '../components/parameter-inspector';
import { AgentIcon, PresetGallery, type PresetGalleryItem } from '../components/preset-gallery';
import { ScenarioPanel, type EmbedScenarioPayload, type ExportRunPayload } from '../components/scenario-panel';
import { Sparkline } from '../components/sparkline';
import { TelemetryHud } from '../components/telemetry-hud';
import { SimCanvasFrame, Transport } from '../components/transport';
import { useSim } from '../engine/sim-worker-factory';
import type { TicksPerFrame } from '../engine/types';
import { BOIDS_DEFAULTS, BOIDS_MAX, BOIDS_MIN, BOIDS_STRIDE, type BoidsParams } from '../sims/boids';
import { AGENT_CAP, PREDPREY_DEFAULTS, PREDPREY_STRIDE, type PredPreyParams } from '../sims/predprey';
import { decodeBoidsState, decodePredPreyState, parseBoidsParams, parsePredPreyParams } from '../sims/scenario-codec';
import type { RenderQuality } from '../sims/visual-helpers';
import {
  AgentsScene,
  type AgentsCameraPreset,
  type AgentsCameraPresetRequest,
  type AgentStoreRef,
} from './agents-scene';

type Env = 'boids' | 'predprey';

const ACCENT = '#6366f1';
const BOID_COLOURS: [string, string] = [ACCENT, ACCENT];
const PREDPREY_COLOURS: [string, string] = ['#22c55e', '#ef4444'];
/** The last stretch of population counts the sparkline keeps (one sample per drawn frame). */
export const HISTORY = 2000;

const AGENT_CAMERA_OPTIONS: readonly CameraPresetOption<AgentsCameraPreset>[] = [
  { id: 'corner', label: 'Corner' },
  { id: 'top', label: 'Top' },
  { id: 'side', label: 'Side' },
  { id: 'reset', label: 'Reset' },
];

type BoidsArchetypeId = 'tight-flock' | 'murmuration' | 'loose-swarm';
const BOIDS_ARCHETYPES: Record<BoidsArchetypeId, BoidsParams> = {
  'tight-flock': { ...BOIDS_DEFAULTS, count: 400, separation: 1.5, alignment: 1.6, cohesion: 1.4, radius: 6, maxSpeed: 4.5 },
  murmuration: { ...BOIDS_DEFAULTS, count: 900, separation: 1.2, alignment: 2.2, cohesion: 1.1, radius: 7, maxSpeed: 6 },
  'loose-swarm': { ...BOIDS_DEFAULTS, count: 250, separation: 2.4, alignment: 0.4, cohesion: 0.6, radius: 4, maxSpeed: 3.5 },
};

const BOIDS_GALLERY: readonly PresetGalleryItem<BoidsArchetypeId>[] = [
  { id: 'tight-flock', title: 'Tight flock', blurb: 'High alignment and cohesive turns', badge: '400', icon: <AgentIcon kind="flock" /> },
  { id: 'murmuration', title: 'Murmuration', blurb: 'Dense fast ribboning starlings', badge: '900', icon: <AgentIcon kind="murmur" /> },
  { id: 'loose-swarm', title: 'Loose swarm', blurb: 'Strong separation, agile dispersion', badge: '250', icon: <AgentIcon kind="swarm" /> },
];

type PPArchetypeId = 'balanced' | 'predator-boom' | 'prey-surge';
const PP_ARCHETYPES: Record<PPArchetypeId, PredPreyParams> = {
  balanced: { ...PREDPREY_DEFAULTS },
  'predator-boom': { ...PREDPREY_DEFAULTS, prey: 220, predators: 60, predatorBirth: 0.08, eatGain: 50 },
  'prey-surge': { ...PREDPREY_DEFAULTS, prey: 600, predators: 12, preyBirth: 0.012, eatGain: 35 },
};

const PP_GALLERY: readonly PresetGalleryItem<PPArchetypeId>[] = [
  { id: 'balanced', title: 'Balanced cycle', blurb: 'Classic oscillating ecosystem', badge: '300 / 20', icon: <AgentIcon kind="ecosystem" /> },
  { id: 'predator-boom', title: 'Predator boom', blurb: 'Dense hunters with high gain', badge: '220 / 60', icon: <AgentIcon kind="boom" /> },
  { id: 'prey-surge', title: 'Prey surge', blurb: 'Rapid grazing and few predators', badge: '600 / 12', icon: <AgentIcon kind="surge" /> },
];

/** Agent environments: flocking and predator-prey (Phase 127 Theme E, upgraded Phase 158 Theme H). */
export function AgentsView({
  onEmbedInNotebook,
  onExportRunToTable,
}: {
  onEmbedInNotebook?: (payload: EmbedScenarioPayload) => void | Promise<void>;
  onExportRunToTable?: (payload: ExportRunPayload) => void | Promise<void>;
} = {}) {
  const [env, setEnv] = useState<Env>('boids');
  const [boids, setBoids] = useState<BoidsParams>(BOIDS_DEFAULTS);
  const [pp, setPP] = useState<PredPreyParams>(PREDPREY_DEFAULTS);
  const [boidsArchetype, setBoidsArchetype] = useState<BoidsArchetypeId | undefined>(undefined);
  const [ppArchetype, setPpArchetype] = useState<PPArchetypeId | undefined>('balanced');
  const [seed, setSeed] = useState(1);
  const [speed, setSpeed] = useState<TicksPerFrame>(1);
  const [trails, setTrails] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [quality, setQuality] = useState<RenderQuality>('standard');
  const [cameraPreset, setCameraPreset] = useState<AgentsCameraPresetRequest | null>(null);
  const [, setHistoryVer] = useState(0);
  const params = env === 'boids' ? boids : pp;
  const store = useRef<AgentStoreRef['current']>({ data: new Float32Array(0), len: 0 }) as AgentStoreRef;
  const history = useRef<{ prey: number[]; predators: number[] }>({ prey: [], predators: [] });

  const clearHistory = () => {
    history.current = { prey: [], predators: [] };
    setHistoryVer((n) => n + 1);
  };

  const onFrame = useCallback(({ data, stats }: { data: Float32Array; stats: Record<string, number> }) => {
    const s = store.current;
    if (s.data.length < data.length) s.data = new Float32Array(data.length);
    s.data.set(data);
    s.len = data.length;
    if (stats.prey !== undefined) {
      const h = history.current;
      h.prey.push(stats.prey);
      h.predators.push(stats.predators ?? 0);
      if (h.prey.length > HISTORY) {
        h.prey.shift();
        h.predators.shift();
      }
    }
  }, []);
  const sim = useSim(env, { params, seed, onFrame });

  // A params, seed or environment change re-inits the engine (the hook did the first init on mount).
  const first = useRef(true);
  useEffect(() => {
    store.current.len = 0;
    history.current = { prey: [], predators: [] };
    if (first.current) {
      first.current = false;
      return;
    }
    sim.reset();
    // `sim` is a fresh object each render; only these inputs should re-init.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, seed]);

  // A loaded scenario's state is restored once the reset its params trigger has run.
  const pending = useRef<{ env: Env; state: unknown } | null>(null);
  const [loadTick, setLoadTick] = useState(0);
  useEffect(() => {
    const p = pending.current;
    if (p === null || p.env !== env) return;
    pending.current = null;
    sim.restore(p.state);
    // `sim` is a fresh object each render; only a load should restore.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadTick]);

  const capture = async () => ({ seed, params: { ...params }, state: await sim.serialise() });

  const apply = (scenario: SimScenario): string | null => {
    if (scenario.kind === 'boids') {
      const next = parseBoidsParams(scenario.params);
      const state = next === null || scenario.state === undefined ? null : decodeBoidsState(scenario.state, next);
      if (next === null || (scenario.state !== undefined && state === null)) return 'invalid';
      setEnv('boids');
      setBoids(next);
      pending.current = state === null ? null : { env: 'boids', state };
    } else if (scenario.kind === 'predprey') {
      const next = parsePredPreyParams(scenario.params);
      const state = next === null || scenario.state === undefined ? null : decodePredPreyState(scenario.state);
      if (next === null || (scenario.state !== undefined && state === null)) return 'invalid';
      setEnv('predprey');
      setPP(next);
      pending.current = state === null ? null : { env: 'predprey', state };
    } else return 'invalid';
    setSeed(scenario.seed);
    setLoadTick((n) => n + 1);
    return null;
  };

  const series = [
    { label: 'Prey', color: PREDPREY_COLOURS[0], values: history.current.prey },
    { label: 'Predators', color: PREDPREY_COLOURS[1], values: history.current.predators },
  ];
  const stride = env === 'boids' ? BOIDS_STRIDE : PREDPREY_STRIDE;

  return (
    <section aria-label="Agent environments" className="flex h-full flex-col">
      <h1 className="sr-only">Agent environments</h1>
      <Transport
        playing={sim.playing}
        onPlay={sim.play}
        onPause={sim.pause}
        onStep={sim.step}
        onReset={sim.reset}
        speed={speed}
        onSpeed={(s) => {
          setSpeed(s);
          sim.setSpeed(s);
        }}
        seed={seed}
        onSeed={setSeed}
        tick={sim.tick}
        stats={env === 'boids' ? sim.stats : { prey: sim.stats.prey ?? 0, predators: sim.stats.predators ?? 0 }}
        snapshotName={`agents-${env}`}
      />
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative flex-1 min-h-64">
            <SimCanvasFrame className="h-full" playing={sim.playing} onPlay={sim.play} onPause={sim.pause} onStep={sim.step}>
              <div className="h-[calc(100vh-18rem)] min-h-64">
                <AgentsScene
                  key={env}
                  store={store}
                  box={params.box}
                  stride={stride}
                  max={env === 'boids' ? BOIDS_MAX : AGENT_CAP}
                  maxSpeed={env === 'boids' ? boids.maxSpeed : 6}
                  colors={env === 'boids' ? BOID_COLOURS : PREDPREY_COLOURS}
                  trails={trails}
                  showGrid={showGrid}
                  quality={quality}
                  cameraPreset={cameraPreset}
                />
              </div>
            </SimCanvasFrame>
            <div className="pointer-events-none absolute top-3 left-3 z-10">
              <CameraPresetBar
                ariaLabel="Agent camera presets"
                options={AGENT_CAMERA_OPTIONS}
                activeId={cameraPreset?.id}
                onSelect={(id) => setCameraPreset((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }))}
              />
            </div>
            <div className="pointer-events-none absolute top-3 right-3 z-10">
              <TelemetryHud kind={env} storageKey={`agents-${env}`} stats={sim.stats} />
            </div>
          </div>
          {env === 'predprey' && (
            <div className="border-t border-border bg-card/40 p-2">
              <Sparkline series={series} onClear={clearHistory} />
              {sim.stats.atCap === 1 && (
                <p role="status" className="text-xs text-muted-foreground">
                  Population cap reached
                </p>
              )}
            </div>
          )}
        </div>

        <InspectorDrawer label="Environment settings" storageKey="agents" title="Agent Inspector">
          <div role="radiogroup" aria-label="Environment" className="flex gap-1 rounded-md border border-border bg-background/70 p-0.5">
            {(['boids', 'predprey'] as const).map((e) => (
              <button
                key={e}
                type="button"
                role="radio"
                aria-checked={env === e}
                onClick={() => setEnv(e)}
                className={`flex-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
                  env === e ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {e === 'boids' ? 'Flocking' : 'Predator–prey'}
              </button>
            ))}
          </div>

          {sim.error !== null && (
            <p role="alert" className="text-xs text-destructive">
              {sim.error}
            </p>
          )}

          <InspectorSection title="Initial Conditions" storageKey={`agents-init-${env}`}>
            {env === 'boids' ? (
              <PresetGallery
                ariaLabel="Flocking archetypes"
                items={BOIDS_GALLERY}
                selectedId={boidsArchetype}
                onSelect={(id) => {
                  setBoidsArchetype(id);
                  setBoids(BOIDS_ARCHETYPES[id]);
                }}
              />
            ) : (
              <PresetGallery
                ariaLabel="Predator-prey archetypes"
                items={PP_GALLERY}
                selectedId={ppArchetype}
                onSelect={(id) => {
                  setPpArchetype(id);
                  setPP(PP_ARCHETYPES[id]);
                }}
              />
            )}
          </InspectorSection>

          <InspectorSection title="Physics" storageKey={`agents-physics-${env}`}>
            {env === 'boids' ? (
              <>
                <ParameterControl label="Count" value={boids.count} defaultValue={BOIDS_DEFAULTS.count} min={BOIDS_MIN} max={BOIDS_MAX} step={10} onChange={(count) => { setBoidsArchetype(undefined); setBoids({ ...boids, count }); }} />
                <ParameterControl label="Separation" value={boids.separation} defaultValue={BOIDS_DEFAULTS.separation} min={0} max={5} step={0.1} onChange={(separation) => { setBoidsArchetype(undefined); setBoids({ ...boids, separation }); }} />
                <ParameterControl label="Alignment" value={boids.alignment} defaultValue={BOIDS_DEFAULTS.alignment} min={0} max={5} step={0.1} onChange={(alignment) => { setBoidsArchetype(undefined); setBoids({ ...boids, alignment }); }} />
                <ParameterControl label="Cohesion" value={boids.cohesion} defaultValue={BOIDS_DEFAULTS.cohesion} min={0} max={5} step={0.1} onChange={(cohesion) => { setBoidsArchetype(undefined); setBoids({ ...boids, cohesion }); }} />
                <ParameterControl label="Radius" value={boids.radius} defaultValue={BOIDS_DEFAULTS.radius} min={1} max={20} step={0.5} unit="u" onChange={(radius) => { setBoidsArchetype(undefined); setBoids({ ...boids, radius }); }} />
                <ParameterControl label="Max speed" value={boids.maxSpeed} defaultValue={BOIDS_DEFAULTS.maxSpeed} min={1} max={12} step={0.5} unit="u/s" onChange={(maxSpeed) => { setBoidsArchetype(undefined); setBoids({ ...boids, maxSpeed }); }} />
              </>
            ) : (
              <>
                <ParameterControl label="Prey" value={pp.prey} defaultValue={PREDPREY_DEFAULTS.prey} min={0} max={2000} step={10} onChange={(prey) => { setPpArchetype(undefined); setPP({ ...pp, prey }); }} />
                <ParameterControl label="Predators" value={pp.predators} defaultValue={PREDPREY_DEFAULTS.predators} min={0} max={500} step={5} onChange={(predators) => { setPpArchetype(undefined); setPP({ ...pp, predators }); }} />
                <ParameterControl label="Prey birth" value={pp.preyBirth} defaultValue={PREDPREY_DEFAULTS.preyBirth} min={0} max={0.05} step={0.001} onChange={(preyBirth) => { setPpArchetype(undefined); setPP({ ...pp, preyBirth }); }} />
                <ParameterControl label="Predator birth" value={pp.predatorBirth} defaultValue={PREDPREY_DEFAULTS.predatorBirth} min={0} max={0.2} step={0.005} onChange={(predatorBirth) => { setPpArchetype(undefined); setPP({ ...pp, predatorBirth }); }} />
                <ParameterControl label="Eat gain" value={pp.eatGain} defaultValue={PREDPREY_DEFAULTS.eatGain} min={5} max={80} step={5} onChange={(eatGain) => { setPpArchetype(undefined); setPP({ ...pp, eatGain }); }} />
              </>
            )}
          </InspectorSection>

          <InspectorSection title="Visuals" storageKey="agents-visuals">
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" aria-label="Motion trails" checked={trails} onChange={(e) => setTrails(e.target.checked)} />
              Motion trails
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" aria-label="Ground grid" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
              Ground grid
            </label>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>Quality</span>
              <select
                aria-label="Quality"
                className="rounded border border-border bg-background px-1.5 py-0.5 text-xs"
                value={quality}
                onChange={(e) => setQuality(e.target.value as RenderQuality)}
              >
                <option value="standard">Standard</option>
                <option value="high">High (bloom)</option>
              </select>
            </label>
          </InspectorSection>

          <ScenarioPanel
            kinds={['boids', 'predprey']}
            kind={env}
            capture={capture}
            apply={apply}
            onEmbedInNotebook={onEmbedInNotebook}
            onExportRunToTable={
              onExportRunToTable
                ? () => {
                    if (env === 'predprey' && history.current.prey.length > 0) {
                      const rows = history.current.prey.map((prey, i) => [
                        i,
                        prey,
                        history.current.predators[i] ?? 0,
                      ]);
                      return onExportRunToTable({
                        title: 'Predator–Prey population',
                        simKind: 'predprey',
                        columns: ['sample', 'prey', 'predators'],
                        rows,
                      });
                    }
                    return onExportRunToTable({
                      title: `${env === 'boids' ? 'Boids' : 'Predator–Prey'} run`,
                      simKind: env,
                      columns: ['tick', ...Object.keys(sim.stats)],
                      rows: [[sim.tick, ...Object.values(sim.stats)]],
                    });
                  }
                : undefined
            }
          />
        </InspectorDrawer>
      </div>
    </section>
  );
}
