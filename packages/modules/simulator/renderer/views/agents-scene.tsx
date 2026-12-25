import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  EdgesGeometry,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';

import { PostEffects } from '../components/post-effects';
import { boidSpeedColor, predPreyColor, type RenderQuality } from '../sims/visual-helpers';

/** What the view's frame callback fills and the scene reads: `len` floats of `stride`-float agents. */
export type AgentStore = { data: Float32Array; len: number };
export type AgentStoreRef = { current: AgentStore };

const UP = new Vector3(0, 1, 0);
const THEME_BG = '#070b14';
const TRAIL_AGENTS_CAP = 240;
const TRAIL_HISTORY = 14;

/**
 * Builds a sleek directional dart/arrowhead geometry pointing along +Y with swept wings and smooth normals.
 */
function createDartGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  const vertices = new Float32Array([
    // Nose (0, 1.35, 0), Left wing (-0.75, -0.75, 0), Right wing (0.75, -0.75, 0),
    // Dorsal crest (0, -0.25, 0.38), Ventral keel (0, -0.25, -0.22), Tail notch (0, -0.45, 0)
    // Top-left face
    0, 1.35, 0, -0.75, -0.75, 0, 0, -0.25, 0.38,
    // Top-right face
    0, 1.35, 0, 0, -0.25, 0.38, 0.75, -0.75, 0,
    // Rear top-left
    0, -0.25, 0.38, -0.75, -0.75, 0, 0, -0.45, 0,
    // Rear top-right
    0, -0.25, 0.38, 0, -0.45, 0, 0.75, -0.75, 0,
    // Bottom-left face
    0, 1.35, 0, 0, -0.25, -0.22, -0.75, -0.75, 0,
    // Bottom-right face
    0, 1.35, 0, 0.75, -0.75, 0, 0, -0.25, -0.22,
    // Rear bottom-left
    0, -0.25, -0.22, 0, -0.45, 0, -0.75, -0.75, 0,
    // Rear bottom-right
    0, -0.25, -0.22, 0.75, -0.75, 0, 0, -0.45, 0,
  ]);
  g.setAttribute('position', new BufferAttribute(vertices, 3));
  g.computeVertexNormals();
  return g;
}

function Agents({
  store,
  stride,
  max,
  maxSpeed = 6,
  colors,
}: {
  store: AgentStoreRef;
  stride: number;
  max: number;
  maxSpeed?: number;
  colors: [string, string];
}) {
  const ref = useRef<InstancedMesh>(null);
  const dart = useMemo(() => createDartGeometry(), []);
  const material = useMemo(() => new MeshStandardMaterial({ roughness: 0.32, metalness: 0.25 }), []);
  const dummy = useMemo(() => new Object3D(), []);
  const dir = useMemo(() => new Vector3(), []);
  const quat = useMemo(() => new Quaternion(), []);
  const tmpColor = useMemo(() => new Color(), []);

  useEffect(
    () => () => {
      dart.dispose();
      material.dispose();
    },
    [dart, material],
  );

  // Keep `colors` referenced for backward compatibility; custom palettes are derived per mode.
  const isPredPrey = stride > 6;
  const _colors = colors;
  void _colors;

  useFrame(() => {
    const m = ref.current;
    if (m === null) return;
    const { data, len } = store.current;
    const n = Math.min(max, Math.floor(len / stride));
    const speedDenom = Math.max(0.1, maxSpeed);
    for (let i = 0; i < n; i++) {
      const o = i * stride;
      const vx = data[o + 3]!;
      const vy = data[o + 4]!;
      const vz = data[o + 5]!;
      dummy.position.set(data[o]!, data[o + 1]!, data[o + 2]!);
      const sp = Math.hypot(vx, vy, vz);
      if (sp > 1e-6) {
        dir.set(vx / sp, vy / sp, vz / sp);
        quat.setFromUnitVectors(UP, dir);
      }
      dummy.quaternion.copy(quat);
      const isPredator = isPredPrey && data[o + 6] === 1;
      const s = isPredator ? 1.25 : 0.95;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);

      if (isPredPrey) {
        const energyNorm = Math.min(1, Math.max(0.2, sp / (isPredator ? 7 : 5.5)));
        const [r, g, b] = predPreyColor(isPredator, energyNorm);
        tmpColor.setRGB(r, g, b);
      } else {
        const [r, g, b] = boidSpeedColor(Math.min(1, sp / speedDenom));
        tmpColor.setRGB(r, g, b);
      }
      m.setColorAt(i, tmpColor);
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });

  return <instancedMesh ref={ref} args={[dart, material, max]} frustumCulled={false} />;
}

function AgentTrails({ store, stride, max }: { store: AgentStoreRef; stride: number; max: number }) {
  const cap = Math.min(max, TRAIL_AGENTS_CAP);
  const segCount = cap * (TRAIL_HISTORY - 1);
  const history = useRef<Float32Array>(new Float32Array(cap * TRAIL_HISTORY * 3));
  const filled = useRef<number>(0);
  const head = useRef<number>(0);

  const lines = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(segCount * 6), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(segCount * 6), 3));
    const mat = new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    return new LineSegments(g, mat);
  }, [segCount]);

  useEffect(
    () => () => {
      lines.geometry.dispose();
      (lines.material as LineBasicMaterial).dispose();
    },
    [lines],
  );

  useFrame(() => {
    const { data, len } = store.current;
    const count = Math.min(cap, Math.floor(len / stride));
    if (count === 0) {
      filled.current = 0;
      head.current = 0;
      lines.geometry.setDrawRange(0, 0);
      return;
    }
    const hist = history.current;
    const h = head.current;
    for (let i = 0; i < count; i++) {
      const o = i * stride;
      const ho = (i * TRAIL_HISTORY + h) * 3;
      hist[ho] = data[o]!;
      hist[ho + 1] = data[o + 1]!;
      hist[ho + 2] = data[o + 2]!;
    }
    head.current = (h + 1) % TRAIL_HISTORY;
    filled.current = Math.min(TRAIL_HISTORY, filled.current + 1);

    const posAttr = lines.geometry.getAttribute('position') as BufferAttribute;
    const colAttr = lines.geometry.getAttribute('color') as BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const colArr = colAttr.array as Float32Array;
    const isPredPrey = stride > 6;
    const steps = Math.max(0, filled.current - 1);
    let outIdx = 0;
    for (let i = 0; i < count; i++) {
      const isPredator = isPredPrey && data[i * stride + 6] === 1;
      const [br, bg, bb] = isPredPrey ? predPreyColor(isPredator, 0.7) : boidSpeedColor(0.6);
      for (let k = 0; k < steps; k++) {
        const aSlot = (head.current - filled.current + k + TRAIL_HISTORY) % TRAIL_HISTORY;
        const bSlot = (aSlot + 1) % TRAIL_HISTORY;
        const ao = (i * TRAIL_HISTORY + aSlot) * 3;
        const bo = (i * TRAIL_HISTORY + bSlot) * 3;
        const f0 = k / steps;
        const f1 = (k + 1) / steps;
        posArr[outIdx] = hist[ao]!;
        posArr[outIdx + 1] = hist[ao + 1]!;
        posArr[outIdx + 2] = hist[ao + 2]!;
        posArr[outIdx + 3] = hist[bo]!;
        posArr[outIdx + 4] = hist[bo + 1]!;
        posArr[outIdx + 5] = hist[bo + 2]!;
        colArr[outIdx] = br * f0;
        colArr[outIdx + 1] = bg * f0;
        colArr[outIdx + 2] = bb * f0;
        colArr[outIdx + 3] = br * f1;
        colArr[outIdx + 4] = bg * f1;
        colArr[outIdx + 5] = bb * f1;
        outIdx += 6;
      }
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    lines.geometry.setDrawRange(0, outIdx / 3);
  });

  return <primitive object={lines} />;
}

function EnclosureFrame({ box, showGrid }: { box: number; showGrid: boolean }) {
  const { boxGeo, edges } = useMemo(() => {
    const bg = new BoxGeometry(box, box, box);
    return { boxGeo: bg, edges: new EdgesGeometry(bg) };
  }, [box]);
  useEffect(
    () => () => {
      edges.dispose();
      boxGeo.dispose();
    },
    [boxGeo, edges],
  );
  const c = box / 2;
  return (
    <group>
      <lineSegments geometry={edges} position={[c, c, c]}>
        <lineBasicMaterial color="#64748b" transparent opacity={0.55} />
      </lineSegments>
      <mesh geometry={boxGeo} position={[c, c, c]}>
        <meshPhysicalMaterial color="#1e293b" transparent opacity={0.045} depthWrite={false} roughness={0.2} metalness={0.1} />
      </mesh>
      {showGrid && (
        <gridHelper args={[box, 12, '#334155', '#1e293b']} position={[c, c, 0]} rotation={[Math.PI / 2, 0, 0]} />
      )}
    </group>
  );
}

export type AgentsCameraPreset = 'corner' | 'top' | 'side' | 'reset';
export type AgentsCameraPresetRequest = { id: AgentsCameraPreset; seq: number };

function agentPresetPose(preset: AgentsCameraPreset, box: number): [number, number, number] {
  const c = box / 2;
  switch (preset) {
    case 'top':
      return [c, c - box * 0.02, box * 2.1];
    case 'side':
      return [c + box * 1.9, c, c];
    case 'corner':
    case 'reset':
    default:
      return [c + box * 1.3, c - box * 1.3, c + box];
  }
}

function AgentsCameraController({
  box,
  cameraPreset,
}: {
  box: number;
  cameraPreset?: AgentsCameraPresetRequest | null;
}) {
  const c = box / 2;
  const { camera } = useThree();
  const controlsRef = useRef<{ target: { x: number; y: number; z: number }; update(): void } | null>(null);
  const goalPos = useRef<Vector3 | null>(null);
  const goalTarget = useRef<Vector3 | null>(null);
  const lastSeq = useRef<number>(-1);

  useEffect(() => {
    if (!cameraPreset || cameraPreset.seq === lastSeq.current) return;
    lastSeq.current = cameraPreset.seq;
    const pose = agentPresetPose(cameraPreset.id, box);
    goalPos.current = new Vector3(pose[0], pose[1], pose[2]);
    goalTarget.current = new Vector3(c, c, c);
  }, [cameraPreset, box, c]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const alpha = Math.min(1, delta * 6);
    if (goalPos.current) {
      camera.position.lerp(goalPos.current, alpha);
      if (camera.position.distanceTo(goalPos.current) < box * 0.01) {
        camera.position.copy(goalPos.current);
        goalPos.current = null;
      }
      controls.update();
    }
    if (goalTarget.current) {
      controls.target.x += (goalTarget.current.x - controls.target.x) * alpha;
      controls.target.y += (goalTarget.current.y - controls.target.y) * alpha;
      controls.target.z += (goalTarget.current.z - controls.target.z) * alpha;
      if (
        Math.hypot(
          controls.target.x - goalTarget.current.x,
          controls.target.y - goalTarget.current.y,
          controls.target.z - goalTarget.current.z,
        ) < box * 0.01
      ) {
        controls.target.x = goalTarget.current.x;
        controls.target.y = goalTarget.current.y;
        controls.target.z = goalTarget.current.z;
        goalTarget.current = null;
      }
      controls.update();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef as never}
      makeDefault
      target={[c, c, c]}
      enableDamping
      dampingFactor={0.08}
      onStart={() => {
        goalPos.current = null;
        goalTarget.current = null;
      }}
    />
  );
}

export type AgentsSceneProps = {
  store: AgentStoreRef;
  box: number;
  stride: number;
  max: number;
  colors: [string, string];
  maxSpeed?: number;
  trails?: boolean;
  showGrid?: boolean;
  quality?: RenderQuality;
  cameraPreset?: AgentsCameraPresetRequest | null;
};

/**
 * The agents scene (Phase 127 Theme E.4, upgraded Phase 158 Theme G): hemisphere + key/rim lighting,
 * subtle depth fog, translucent enclosure frame + ground grid at z = 0, sleek instanced dart geometry,
 * speed/species/energy tinting, and optional capped fading motion trails.
 */
export function AgentsScene(p: AgentsSceneProps) {
  const c = p.box / 2;
  const trails = p.trails ?? false;
  const showGrid = p.showGrid ?? true;
  const quality = p.quality ?? 'standard';
  return (
    <Canvas
      camera={{ position: [c + p.box * 1.3, c - p.box * 1.3, c + p.box], up: [0, 0, 1], fov: 50, near: p.box / 1e3, far: p.box * 100 }}
      data-quality={quality}
      data-grid={showGrid ? 'on' : 'off'}
      data-trails={trails ? 'on' : 'off'}
    >
      <color attach="background" args={[THEME_BG]} />
      <fog attach="fog" args={[THEME_BG, p.box * 2.2, p.box * 8.5]} />
      <hemisphereLight args={['#cbd5e1', '#0f172a', 0.7]} />
      <directionalLight position={[c + p.box, c - p.box, p.box * 2]} intensity={1.35} color="#f8fafc" />
      <directionalLight position={[-p.box, c + p.box * 1.4, p.box * 0.8]} intensity={0.65} color="#818cf8" />
      <AgentsCameraController box={p.box} cameraPreset={p.cameraPreset} />
      <EnclosureFrame box={p.box} showGrid={showGrid} />
      <Agents store={p.store} stride={p.stride} max={p.max} maxSpeed={p.maxSpeed} colors={p.colors} />
      {trails && <AgentTrails store={p.store} stride={p.stride} max={p.max} />}
      <PostEffects quality={quality} intensity={0.35} luminanceThreshold={1.0} />
    </Canvas>
  );
}
