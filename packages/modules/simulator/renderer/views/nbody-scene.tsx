import { OrbitControls, Stars } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Line,
  LineBasicMaterial,
  SpriteMaterial,
  Vector3,
  type Group,
} from 'three';

import { PostEffects } from '../components/post-effects';
import type { Body } from '../sims/nbody';
import { TRAIL_LENGTH, type Trails } from '../sims/trails';
import {
  isStarBody,
  lerpCameraTarget,
  resolveCameraFollowTarget,
  writeTrailColorRamp,
  type CameraFollowTarget,
  type RenderQuality,
} from '../sims/visual-helpers';

/** What the view's frame callback fills and the scene reads each render frame. */
export type NBodyStore = { positions: Float32Array; trails: Trails };
/** The store sits in a ref because a params change replaces it. */
export type StoreRef = { current: NBodyStore };
export type CameraTarget = { x: number; y: number; z: number };

const COSMIC_BG = '#050814';

/** Builds a soft radial glow texture for star coronas (returns `null` outside a DOM canvas). */
function createCoronaTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.22, 'rgba(255,248,220,0.75)');
  grad.addColorStop(0.55, 'rgba(255,210,130,0.18)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function BodyMesh({
  body,
  index,
  store,
  scale,
  isStar,
  coronaTexture,
}: {
  body: Body;
  index: number;
  store: StoreRef;
  scale: number;
  isStar: boolean;
  coronaTexture: CanvasTexture | null;
}) {
  const groupRef = useRef<Group>(null);
  const haloMaterial = useMemo(() => {
    if (!isStar || !coronaTexture) return null;
    return new SpriteMaterial({
      map: coronaTexture,
      color: body.color,
      transparent: true,
      opacity: 0.72,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
  }, [body.color, coronaTexture, isStar]);

  useEffect(() => () => haloMaterial?.dispose(), [haloMaterial]);

  useFrame(() => {
    const g = groupRef.current;
    const p = store.current.positions;
    if (g === null || p.length < 3 * index + 3) return;
    g.position.set(p[3 * index]!, p[3 * index + 1]!, p[3 * index + 2]!);
  });

  const radius = Math.max(body.radius * scale, 1e-4);
  return (
    <group ref={groupRef}>
      <mesh scale={radius}>
        <sphereGeometry args={[1, 48, 32]} />
        {isStar ? (
          <meshStandardMaterial color={body.color} emissive={body.color} emissiveIntensity={1.6} roughness={0.25} metalness={0.05} toneMapped={false} />
        ) : (
          <meshStandardMaterial color={body.color} emissive={body.color} emissiveIntensity={0.28} roughness={0.55} metalness={0.18} />
        )}
      </mesh>
      {haloMaterial && <sprite material={haloMaterial} scale={[radius * 5.2, radius * 5.2, 1]} />}
    </group>
  );
}

function TrailLine({ body, index, store }: { body: Body; index: number; store: StoreRef }) {
  const line = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(TRAIL_LENGTH * 3), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(TRAIL_LENGTH * 3), 3));
    const mat = new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    return new Line(g, mat);
  }, []);

  useEffect(
    () => () => {
      line.geometry.dispose();
      (line.material as LineBasicMaterial).dispose();
    },
    [line],
  );

  useFrame(() => {
    const posAttr = line.geometry.getAttribute('position') as BufferAttribute;
    const colAttr = line.geometry.getAttribute('color') as BufferAttribute;
    const t = store.current.trails;
    const n = t.count > index ? t.write(index, posAttr.array as Float32Array) : 0;
    writeTrailColorRamp(colAttr.array as Float32Array, n, body.color);
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    line.geometry.setDrawRange(0, n);
  });

  return <primitive object={line} />;
}

function OrbitalReferenceGrid({ distance }: { distance: number }) {
  const gridSize = Math.max(2, distance * 2.2);
  return (
    <group>
      <gridHelper args={[gridSize, 24, '#334155', '#1e293b']} rotation={[Math.PI / 2, 0, 0]} />
      <axesHelper args={[gridSize * 0.35]} />
    </group>
  );
}

export type NBodyCameraPreset = 'top' | 'side' | 'iso' | 'follow-com' | 'reset';
export type CameraPresetRequest = { id: NBodyCameraPreset; seq: number };

function presetPose(preset: NBodyCameraPreset, distance: number): { pos: [number, number, number]; target: [number, number, number] } {
  switch (preset) {
    case 'top':
      return { pos: [0, -distance * 0.01, distance * 1.4], target: [0, 0, 0] };
    case 'side':
      return { pos: [distance * 1.25, 0, distance * 0.08], target: [0, 0, 0] };
    case 'iso':
      return { pos: [distance * 0.85, -distance * 0.85, distance * 0.72], target: [0, 0, 0] };
    case 'follow-com':
    case 'reset':
    default:
      return { pos: [0, -distance, distance * 0.6], target: [0, 0, 0] };
  }
}

function CameraController({
  bodies,
  store,
  target,
  followMode,
  distance,
  cameraPreset,
}: {
  bodies: Body[];
  store: StoreRef;
  target: CameraTarget;
  followMode: CameraFollowTarget;
  distance: number;
  cameraPreset?: CameraPresetRequest | null;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<{ target: { x: number; y: number; z: number }; update(): void } | null>(null);
  const goalPos = useRef<Vector3 | null>(null);
  const goalTarget = useRef<Vector3 | null>(null);
  const lastSeq = useRef<number>(-1);

  useEffect(() => {
    if (!cameraPreset || cameraPreset.seq === lastSeq.current) return;
    lastSeq.current = cameraPreset.seq;
    const pose = presetPose(cameraPreset.id, distance);
    goalPos.current = new Vector3(pose.pos[0], pose.pos[1], pose.pos[2]);
    goalTarget.current = new Vector3(pose.target[0], pose.target[1], pose.target[2]);
  }, [cameraPreset, distance]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const alpha = Math.min(1, delta * 6);

    if (goalPos.current) {
      camera.position.lerp(goalPos.current, alpha);
      if (camera.position.distanceTo(goalPos.current) < distance * 0.005) {
        camera.position.copy(goalPos.current);
        goalPos.current = null;
      }
      controls.update();
    }

    const followDesired = resolveCameraFollowTarget(followMode, bodies, store.current.positions);
    if (followDesired) {
      goalTarget.current = null;
      const next = lerpCameraTarget(controls.target, followDesired, Math.min(1, delta * 5));
      controls.target.x = next.x;
      controls.target.y = next.y;
      controls.target.z = next.z;
      controls.update();
      Object.assign(target, next);
    } else if (goalTarget.current) {
      const next = lerpCameraTarget(
        controls.target,
        { x: goalTarget.current.x, y: goalTarget.current.y, z: goalTarget.current.z },
        alpha,
      );
      controls.target.x = next.x;
      controls.target.y = next.y;
      controls.target.z = next.z;
      if (
        Math.hypot(
          next.x - goalTarget.current.x,
          next.y - goalTarget.current.y,
          next.z - goalTarget.current.z,
        ) < distance * 0.005
      ) {
        controls.target.x = goalTarget.current.x;
        controls.target.y = goalTarget.current.y;
        controls.target.z = goalTarget.current.z;
        goalTarget.current = null;
      }
      controls.update();
      Object.assign(target, { x: controls.target.x, y: controls.target.y, z: controls.target.z });
    }
  });

  return (
    <OrbitControls
      ref={controlsRef as never}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      onStart={() => {
        goalPos.current = null;
        goalTarget.current = null;
      }}
      onChange={(e) => {
        const t = (e?.target as { target: CameraTarget } | undefined)?.target;
        if (t) Object.assign(target, { x: t.x, y: t.y, z: t.z });
      }}
    />
  );
}

export type NBodySceneProps = {
  bodies: Body[];
  store: StoreRef;
  bodyScale: number;
  trails: boolean;
  distance: number;
  target: CameraTarget;
  showGrid?: boolean;
  followMode?: CameraFollowTarget;
  quality?: RenderQuality;
  cameraPreset?: CameraPresetRequest | null;
};

/**
 * The 3D n-body scene (Phase 127 Theme D.3, upgraded Phase 158 Theme G): z-up, cosmic starfield,
 * luminous star halos with optional selective bloom, vertex-color fading trails, reference grid,
 * and smooth camera follow.
 */
export function NBodyScene(p: NBodySceneProps) {
  const showGrid = p.showGrid ?? false;
  const followMode = p.followMode ?? 'none';
  const quality = p.quality ?? 'standard';
  const coronaTexture = useMemo(() => createCoronaTexture(), []);

  useEffect(() => () => coronaTexture?.dispose(), [coronaTexture]);

  const starsRadius = Math.max(100, p.distance * 12);

  return (
    <Canvas
      camera={{ position: [0, -p.distance, p.distance * 0.6], up: [0, 0, 1], fov: 50, near: p.distance / 1e4, far: p.distance * 1e3 }}
      data-quality={quality}
      data-grid={showGrid ? 'on' : 'off'}
      data-trails={p.trails ? 'on' : 'off'}
    >
      <color attach="background" args={[COSMIC_BG]} />
      <fog attach="fog" args={[COSMIC_BG, p.distance * 4, p.distance * 24]} />
      <Stars radius={starsRadius} depth={starsRadius * 0.5} count={2400} factor={3.2} saturation={0.15} fade speed={0.25} />
      <ambientLight intensity={0.35} />
      <hemisphereLight args={['#93c5fd', '#0f172a', 0.45]} />
      <directionalLight position={[p.distance, -p.distance, p.distance * 1.6]} intensity={1.35} color="#f8fafc" />
      <CameraController
        bodies={p.bodies}
        store={p.store}
        target={p.target}
        followMode={followMode}
        distance={p.distance}
        cameraPreset={p.cameraPreset}
      />
      {showGrid && <OrbitalReferenceGrid distance={p.distance} />}
      {p.bodies.map((b, i) => (
        <BodyMesh
          key={`${i}-${b.name}`}
          body={b}
          index={i}
          store={p.store}
          scale={p.bodyScale}
          isStar={isStarBody(p.bodies, i)}
          coronaTexture={coronaTexture}
        />
      ))}
      {p.trails && p.bodies.map((b, i) => <TrailLine key={`t${i}-${b.name}`} body={b} index={i} store={p.store} />)}
      <PostEffects quality={quality} intensity={0.58} luminanceThreshold={1.0} />
    </Canvas>
  );
}
