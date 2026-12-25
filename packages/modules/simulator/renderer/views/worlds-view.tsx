import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LuPlus, LuTrash2 } from 'react-icons/lu';

import { useFrameChrome } from '@midnite/studio-frame';
import type { SimScenario } from '@midnite/studio-shared';

import { CameraPresetBar, type CameraPresetOption } from '../components/camera-preset-bar';
import { InspectorDrawer, InspectorSection, ParameterControl } from '../components/parameter-inspector';
import { NBodyIcon, PresetGallery, type PresetGalleryItem } from '../components/preset-gallery';
import { ScenarioPanel, type EmbedScenarioPayload, type ExportRunPayload } from '../components/scenario-panel';
import { TelemetryHud } from '../components/telemetry-hud';
import { SimCanvasFrame, Transport } from '../components/transport';
import { useSim } from '../engine/sim-worker-factory';
import type { TicksPerFrame } from '../engine/types';
import { MAX_BODIES, type Body, type NBodyParams } from '../sims/nbody';
import { NBODY_PRESETS, presetParams, type NBodyPresetId } from '../sims/nbody-presets';
import { decodeNBodyState, parseNBodyParams } from '../sims/scenario-codec';
import { createTrails } from '../sims/trails';
import type { CameraFollowTarget, RenderQuality } from '../sims/visual-helpers';
import {
  NBodyScene,
  type CameraPresetRequest,
  type CameraTarget,
  type NBodyCameraPreset,
  type NBodyStore,
} from './nbody-scene';

const PALETTE = ['#f472b6', '#a78bfa', '#34d399', '#fb923c', '#22d3ee', '#facc15'];

/** Four significant figures, the read-out the phase asks for. */
export const sig4 = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? '—' : v === 0 ? '0' : v.toPrecision(4));

/** The furthest body from the origin, which sets how far back the camera starts. */
const extent = (bodies: Body[]) => Math.max(1, ...bodies.map((b) => Math.hypot(b.x, b.y, b.z))) * 2.5;

const NBODY_CAMERA_OPTIONS: readonly CameraPresetOption<NBodyCameraPreset>[] = [
  { id: 'top', label: 'Top' },
  { id: 'side', label: 'Side' },
  { id: 'iso', label: 'Iso' },
  { id: 'follow-com', label: 'Follow COM' },
  { id: 'reset', label: 'Reset' },
];

const NBODY_BLURBS: Record<NBodyPresetId, string> = {
  'sun-earth-moon': 'Three-body hierarchical orbit in AU',
  'inner-solar': 'Mercury through Mars around the Sun',
  'figure-eight': 'Periodic equal-mass choreography',
  'binary-star': 'Circumbinary planet around twin suns',
};

const NBODY_GALLERY: readonly PresetGalleryItem<NBodyPresetId>[] = NBODY_PRESETS.map((p) => ({
  id: p.id,
  title: p.label,
  blurb: NBODY_BLURBS[p.id],
  badge: `${p.params().bodies.length} bodies`,
  icon: <NBodyIcon variant={p.id} />,
}));

/** The right side panel's number field: edits locally, applies a valid value on Enter or blur, otherwise reverts. */
function NumberField({ label, value, valid, onCommit }: { label: string; value: number; valid: (n: number) => boolean; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const n = Number(draft);
  const bad = draft !== null && (draft.trim() === '' || !Number.isFinite(n) || !valid(n));
  const commit = () => {
    if (draft !== null && !bad) onCommit(n);
    setDraft(null);
  };
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      <span className="font-medium text-foreground/90">{label}</span>
      <input
        aria-label={label}
        aria-invalid={bad}
        className={`w-28 rounded border bg-background px-1.5 py-0.5 text-right tabular-nums outline-none focus:ring-1 focus:ring-ring ${
          bad ? 'border-destructive' : 'border-border'
        }`}
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') setDraft(null);
        }}
        onBlur={commit}
      />
    </label>
  );
}

/** Virtual worlds: n-body gravity (Phase 127 Theme D, upgraded Phase 158 Theme H). */
export function WorldsView({
  onEmbedInNotebook,
  onExportRunToTable,
}: {
  onEmbedInNotebook?: (payload: EmbedScenarioPayload) => void | Promise<void>;
  onExportRunToTable?: (payload: ExportRunPayload) => void | Promise<void>;
} = {}) {
  const { IconButton } = useFrameChrome();
  const [presetId, setPresetId] = useState<NBodyPresetId>('sun-earth-moon');
  const [params, setParams] = useState<NBodyParams>(() => presetParams('sun-earth-moon'));
  const [seed, setSeed] = useState(1);
  const [speed, setSpeed] = useState<TicksPerFrame>(1);
  const [bodyScale, setBodyScale] = useState(100);
  const [trails, setTrails] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [followMode, setFollowMode] = useState<CameraFollowTarget>('none');
  const [quality, setQuality] = useState<RenderQuality>('standard');
  const [cameraPreset, setCameraPreset] = useState<CameraPresetRequest | null>(null);
  const target = useRef<CameraTarget>({ x: 0, y: 0, z: 0 });
  const store = useRef<NBodyStore>({ positions: new Float32Array(0), trails: createTrails(0) });

  const onFrame = useCallback(({ data }: { data: Float32Array }) => {
    const s = store.current;
    if (data.length !== s.trails.count * 3) return; // a frame from before the latest re-init
    if (s.positions.length !== data.length) s.positions = new Float32Array(data.length);
    s.positions.set(data);
    s.trails.push(s.positions);
  }, []);
  const sim = useSim('nbody', { params, seed, onFrame });

  // Every params change re-inits the engine (the hook has already done the first init on mount).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    store.current = { positions: new Float32Array(3 * params.bodies.length), trails: createTrails(params.bodies.length) };
    sim.reset();
    // `sim` is a fresh object each render; only a params or seed change should re-init.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, seed]);
  useEffect(() => {
    store.current = { positions: new Float32Array(3 * params.bodies.length), trails: createTrails(params.bodies.length) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A loaded scenario's state is restored once the reset its params trigger has run.
  const pending = useRef<unknown>(null);
  const [loadTick, setLoadTick] = useState(0);
  useEffect(() => {
    if (pending.current === null) return;
    const state = pending.current;
    pending.current = null;
    sim.restore(state);
    // `sim` is a fresh object each render; only a load should restore.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadTick]);

  const capture = async () => ({ seed, params: { ...params, presetId, bodyScale, trails }, state: await sim.serialise() });

  const apply = (scenario: SimScenario): string | null => {
    const nbody = parseNBodyParams(scenario.params);
    if (scenario.kind !== 'nbody' || nbody === null) return 'invalid';
    const extra = scenario.params as { presetId?: unknown; bodyScale?: unknown; trails?: unknown };
    const state = scenario.state === undefined ? null : decodeNBodyState(scenario.state, nbody);
    if (scenario.state !== undefined && state === null) return 'invalid';
    const preset = NBODY_PRESETS.find((p) => p.id === extra.presetId)?.id ?? presetId;
    setPresetId(preset);
    setParams(nbody);
    setSeed(scenario.seed);
    if (typeof extra.bodyScale === 'number' && extra.bodyScale >= 1 && extra.bodyScale <= 1000) setBodyScale(extra.bodyScale);
    if (typeof extra.trails === 'boolean') setTrails(extra.trails);
    pending.current = state;
    setLoadTick((n) => n + 1);
    return null;
  };

  const choose = (id: NBodyPresetId) => {
    const next = presetParams(id);
    setPresetId(id);
    setParams(next);
    setBodyScale(next.G === 1 ? 1 : 50);
    target.current = { x: 0, y: 0, z: 0 };
  };

  const selectCameraPreset = (id: NBodyCameraPreset) => {
    if (id === 'follow-com') setFollowMode('com');
    else if (id === 'reset') setFollowMode('none');
    setCameraPreset((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }));
  };

  const atLimit = params.bodies.length >= MAX_BODIES;
  const addBody = () => {
    const t = target.current;
    const mass = Math.min(...params.bodies.map((b) => b.mass), 1);
    const n = params.bodies.length;
    const radius = Math.min(...params.bodies.map((b) => b.radius), 1);
    const body: Body = { name: `Body ${n + 1}`, mass, x: t.x, y: t.y, z: t.z, vx: 0, vy: 0, vz: 0, color: PALETTE[n % PALETTE.length]!, radius };
    setParams({ ...params, bodies: [...params.bodies, body] });
  };
  const distance = useMemo(() => extent(params.bodies), [params.bodies]);

  return (
    <section aria-label="Virtual worlds" className="flex h-full flex-col">
      <h1 className="sr-only">Virtual worlds</h1>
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
        stats={{}}
        snapshotName={`nbody-${presetId}`}
      />
      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <SimCanvasFrame playing={sim.playing} onPlay={sim.play} onPause={sim.pause} onStep={sim.step}>
            <div className="h-[calc(100vh-12rem)] min-h-64">
              <NBodyScene
                key={presetId}
                bodies={params.bodies}
                store={store}
                bodyScale={bodyScale}
                trails={trails}
                distance={distance}
                target={target.current}
                showGrid={showGrid}
                followMode={followMode}
                quality={quality}
                cameraPreset={cameraPreset}
              />
            </div>
          </SimCanvasFrame>
          <div className="pointer-events-none absolute top-3 left-3 z-10">
            <CameraPresetBar
              ariaLabel="N-body camera presets"
              options={NBODY_CAMERA_OPTIONS}
              activeId={cameraPreset?.id}
              onSelect={selectCameraPreset}
            />
          </div>
          <div className="pointer-events-none absolute top-3 right-3 z-10">
            <TelemetryHud kind="nbody" storageKey="nbody" stats={sim.stats} />
          </div>
        </div>

        <InspectorDrawer label="World settings" storageKey="worlds" title="World Inspector">
          <InspectorSection title="Initial Conditions" storageKey="worlds-init" badge={String(params.bodies.length)}>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-foreground/90">Preset</span>
              <select
                aria-label="Preset"
                className="rounded border border-border bg-background px-1.5 py-1 text-xs"
                value={presetId}
                onChange={(e) => choose(e.target.value as NBodyPresetId)}
              >
                {NBODY_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <PresetGallery ariaLabel="N-body preset gallery" items={NBODY_GALLERY} selectedId={presetId} onSelect={choose} />
          </InspectorSection>

          <InspectorSection title="Physics" storageKey="worlds-physics">
            <NumberField label="dt" value={params.dt} valid={(n) => n > 0} onCommit={(dt) => setParams({ ...params, dt })} />
            <NumberField label="Softening" value={params.softening} valid={(n) => n >= 0} onCommit={(softening) => setParams({ ...params, softening })} />
            <dl aria-label="Energy" className="grid grid-cols-2 gap-x-2 gap-y-0.5 rounded border border-border/70 bg-background/60 p-2 text-xs tabular-nums">
              <dt className="text-muted-foreground">Energy</dt>
              <dd data-testid="energy" className="text-right font-mono">{sig4(sim.stats.energy)}</dd>
              <dt className="text-muted-foreground">Energy drift</dt>
              <dd data-testid="energy-drift" className="text-right font-mono">{sig4(sim.stats.energyDrift)}</dd>
            </dl>
            <table aria-label="Bodies" className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th>Name</th>
                  <th>Mass</th>
                  <th aria-label="Colour" />
                  <th aria-label="Remove" />
                </tr>
              </thead>
              <tbody>
                {params.bodies.map((b, i) => (
                  <tr key={`${i}-${b.name}`}>
                    <td className="truncate pr-1">{b.name}</td>
                    <td className="tabular-nums pr-1">{b.mass.toPrecision(3)}</td>
                    <td>
                      <span className="inline-block size-3 rounded-full align-middle" style={{ background: b.color }} />
                    </td>
                    <td>
                      <IconButton icon={LuTrash2} label={`Remove ${b.name}`} onClick={() => setParams({ ...params, bodies: params.bodies.filter((_, k) => k !== i) })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center gap-2">
              <IconButton icon={LuPlus} label="Add body" onClick={addBody} disabled={atLimit} />
              {atLimit && <span className="text-xs text-muted-foreground">{MAX_BODIES} bodies is the limit</span>}
            </div>
          </InspectorSection>

          <InspectorSection title="Visuals" storageKey="worlds-visuals">
            <ParameterControl
              label="Body scale"
              value={bodyScale}
              defaultValue={presetParams(presetId).G === 1 ? 1 : 50}
              min={1}
              max={1000}
              step={1}
              unit="×"
              onChange={setBodyScale}
            />
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" aria-label="Trails" checked={trails} onChange={(e) => setTrails(e.target.checked)} />
              Trails
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" aria-label="Reference grid" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
              Reference grid
            </label>
            <label className="flex items-center justify-between gap-2 text-xs">
              <span>Camera follow</span>
              <select
                aria-label="Camera follow"
                className="rounded border border-border bg-background px-1.5 py-0.5 text-xs"
                value={String(followMode)}
                onChange={(e) => {
                  const v = e.target.value;
                  setFollowMode(v === 'none' || v === 'com' ? v : Number(v));
                }}
              >
                <option value="none">Free orbit</option>
                <option value="com">Center of mass</option>
                {params.bodies.map((b, i) => (
                  <option key={`${i}-${b.name}`} value={String(i)}>
                    {b.name}
                  </option>
                ))}
              </select>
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

          {sim.error !== null && (
            <p role="alert" className="text-xs text-destructive">
              {sim.error}
            </p>
          )}

          <ScenarioPanel
            kinds={['nbody']}
            kind="nbody"
            capture={capture}
            apply={apply}
            onEmbedInNotebook={onEmbedInNotebook}
            onExportRunToTable={
              onExportRunToTable
                ? () =>
                    onExportRunToTable({
                      title: `N-body (${presetId}) run`,
                      simKind: 'nbody',
                      columns: ['tick', 'energy', 'energyDrift'],
                      rows: [[sim.tick, sim.stats.energy ?? null, sim.stats.energyDrift ?? null]],
                    })
                : undefined
            }
          />
        </InspectorDrawer>
      </div>
    </section>
  );
}
