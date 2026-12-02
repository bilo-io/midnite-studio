// Phase 145 Themes C, D and F in the 3D view: the History diff, comment pins and the Measure ruler. The data is
// `level-review.ts`'s; everything here is a mesh or a line, never pickable (a review layer never steals a click).
import { Edges, Html, Line } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Group } from 'three';
import { OVERLAY_COLOUR } from '@midnite/studio-shared';

import { themeColour } from '../level-plan-draw';

// The scene is always dark, whatever the app theme (the primary token is near-black in the light one): the pins and the ruler take colours that read on it.
const PIN_COLOUR = '#f472b6';
const RULER_COLOUR = '#f8fafc';
import { pinScale, rulerPath, type DiffArrow3d, type DiffBox3d, type Pin3d } from './level-review';

const none = () => null;

const kindColour = (kind: DiffBox3d['kind']): string => {
  const c = OVERLAY_COLOUR[kind];
  return themeColour(c.token, c.fallback);
};

/** A box per changed object: the kind's colour and dash (so the kinds differ without colour), a 25% fill for the added and the removed ghost. */
export function DiffView({ boxes, arrows }: { boxes: readonly DiffBox3d[]; arrows: readonly DiffArrow3d[] }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [boxes, arrows, invalidate]);
  return (
    <group name="level-diff">
      {boxes.map((b) => {
        const colour = kindColour(b.kind);
        return (
          <group key={b.key} position={b.position} rotation={[0, b.yaw, 0]}>
            <mesh scale={b.size} raycast={none}>
              <boxGeometry />
              <meshBasicMaterial color={colour} transparent opacity={b.filled ? 0.25 : 0.1} depthWrite={false} />
              {/* Edges draws a solid outline; a dashed kind is drawn by its own line segments below. */}
              {b.dash ? null : <Edges color={colour} />}
            </mesh>
            {b.dash ? <DashedBox size={b.size} colour={colour} dash={b.dash} /> : null}
          </group>
        );
      })}
      {arrows.map((a) => (
        <Arrow key={a.key} arrow={a} colour={kindColour('moved')} />
      ))}
    </group>
  );
}

/** The twelve edges of a box as one dashed line list. */
function DashedBox({ size, colour, dash }: { size: [number, number, number]; colour: string; dash: readonly [number, number] }) {
  const [x, y, z] = [size[0] / 2, size[1] / 2, size[2] / 2];
  const c = (sx: number, sy: number, sz: number): [number, number, number] => [sx * x, sy * y, sz * z];
  const edges: Array<[[number, number, number], [number, number, number]]> = [];
  for (const sy of [-1, 1]) edges.push([c(-1, sy, -1), c(1, sy, -1)], [c(1, sy, -1), c(1, sy, 1)], [c(1, sy, 1), c(-1, sy, 1)], [c(-1, sy, 1), c(-1, sy, -1)]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) edges.push([c(sx, -1, sz), c(sx, 1, sz)]);
  return (
    <>
      {edges.map((pts, i) => (
        <Line key={i} points={pts} color={colour} lineWidth={1.5} dashed dashSize={dash[0]} gapSize={dash[1]} raycast={none} />
      ))}
    </>
  );
}

/** From where a moved object was to where it is: a dashed shaft and a cone head. */
function Arrow({ arrow, colour }: { arrow: DiffArrow3d; colour: string }) {
  const dir = useMemo(() => {
    const d: [number, number, number] = [arrow.to[0] - arrow.from[0], arrow.to[1] - arrow.from[1], arrow.to[2] - arrow.from[2]];
    const len = Math.hypot(...d) || 1;
    return { d: [d[0] / len, d[1] / len, d[2] / len] as [number, number, number], len };
  }, [arrow]);
  const head = Math.min(0.5, dir.len / 3);
  const base: [number, number, number] = [arrow.to[0] - dir.d[0] * head, arrow.to[1] - dir.d[1] * head, arrow.to[2] - dir.d[2] * head];
  // A cone points along +Y: tip it onto the direction.
  const tilt = useMemo(() => {
    const yaw = Math.atan2(dir.d[0], dir.d[2]);
    const pitch = Math.acos(Math.max(-1, Math.min(1, dir.d[1])));
    return { yaw, pitch };
  }, [dir]);
  return (
    <group>
      <Line points={[arrow.from, base]} color={colour} lineWidth={2} dashed dashSize={0.24} gapSize={0.12} depthTest={false} raycast={none} />
      <group position={[(base[0] + arrow.to[0]) / 2, (base[1] + arrow.to[1]) / 2, (base[2] + arrow.to[2]) / 2]} rotation={[0, tilt.yaw, 0]}>
        <group rotation={[tilt.pitch, 0, 0]}>
          <mesh raycast={none}>
            <coneGeometry args={[head * 0.4, head, 12]} />
            <meshBasicMaterial color={colour} depthTest={false} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/**
 * Comment pins: a disc on a stem, as in the plan. An open pin is solid; a resolved one (shown on request) is a faint
 * wireframe. Each keeps a steady size on screen whatever the zoom. Pins are never pickable: the outliner's Notes
 * list and the Pins panel are how they are read and answered.
 */
export function PinsView({ pins }: { pins: readonly Pin3d[] }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [pins, invalidate]);
  return (
    <group name="level-pins">
      {pins.map((p) => (
        <PinMarker key={p.id} pin={p} colour={PIN_COLOUR} />
      ))}
    </group>
  );
}

function PinMarker({ pin, colour }: { pin: Pin3d; colour: string }) {
  const group = useRef<Group>(null);
  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    g.scale.setScalar(pinScale(camera.position.distanceTo(g.position)));
  });
  const resolved = pin.resolved;
  return (
    <group ref={group} position={pin.position}>
      <mesh position={[0, 0.5, 0]} rotation={[Math.PI, 0, 0]} raycast={none}>
        <coneGeometry args={[0.12, 0.5, 12]} />
        <meshBasicMaterial color={colour} transparent opacity={resolved ? 0.4 : 1} wireframe={resolved} depthTest={false} />
      </mesh>
      <mesh position={[0, 0.95, 0]} raycast={none}>
        <sphereGeometry args={[0.3, 16, 12]} />
        <meshBasicMaterial color={colour} transparent opacity={resolved ? 0.4 : 1} wireframe={resolved} depthTest={false} />
      </mesh>
    </group>
  );
}

/** The Measure ruler: a line laid on the ground, a dot at each end and the readout at the middle. */
export function RulerView({ a, b, label, heightAt }: { a: [number, number, number]; b: [number, number, number]; label: string; heightAt: (x: number, z: number) => number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [a, b, label, invalidate]);
  const colour = RULER_COLOUR;
  const path = useMemo(() => rulerPath(a, b, heightAt), [a, b, heightAt]);
  const mid = path[Math.floor(path.length / 2)]!;
  return (
    <group name="level-ruler">
      <Line points={path} color={colour} lineWidth={2.5} depthTest={false} raycast={none} />
      {[path[0]!, path[path.length - 1]!].map((p, i) => (
        <mesh key={i} position={p} raycast={none}>
          <sphereGeometry args={[0.18, 12, 8]} />
          <meshBasicMaterial color={colour} depthTest={false} />
        </mesh>
      ))}
      <Html position={[mid[0], mid[1] + 0.5, mid[2]]} center style={{ pointerEvents: 'none' }}>
        <span role="status" data-testid="level-ruler-label" className="whitespace-nowrap rounded bg-background/80 px-1.5 py-0.5 text-xs tabular-nums text-foreground">
          {label}
        </span>
      </Html>
    </group>
  );
}
