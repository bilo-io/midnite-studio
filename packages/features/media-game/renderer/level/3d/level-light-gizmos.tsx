// Phase 144 Theme D: every `light` object draws its range sphere in its colour, and the selected one a handle to drag
// the range. The drag is one undo step (the caller wraps it in a stroke).
import type { ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef } from 'react';

import { lightCentre, lightIndices, rangeFromRay } from './level-light-gizmo';
import type { WorldItem } from './level-world';

export type LightRangePhase = 'down' | 'move' | 'up';
const cssColour = (c: string): string => (/^#[0-9a-f]{8}$/i.test(c) ? `#${c.slice(3)}` : c);

export function LightGizmos({ items, selected, readOnly, onRange }: { items: readonly WorldItem[]; selected: readonly number[]; readOnly: boolean; onRange: (index: number, range: number, phase: LightRangePhase) => void }) {
  const drawn = useMemo(() => lightIndices(items, selected), [items, selected]);
  return (
    <group name="light-gizmos">
      {drawn.map((i) => {
        const item = items[i]!;
        if (!item.light) return null;
        const centre = lightCentre(item.position, item.size[1]);
        const colour = cssColour(item.light.color);
        const range = item.light.range;
        const isSelected = selected.includes(i);
        return (
          <group key={`${item.sel.layerId}:${item.sel.objectId}`} position={centre}>
            <mesh raycast={() => null} scale={range}>
              <sphereGeometry args={[1, 24, 12]} />
              <meshBasicMaterial color={colour} wireframe transparent opacity={isSelected ? 0.45 : 0.16} depthWrite={false} fog={false} />
            </mesh>
            {isSelected && !readOnly ? <RangeHandle range={range} colour={colour} centre={centre} onRange={(r, phase) => onRange(i, r, phase)} /> : null}
          </group>
        );
      })}
    </group>
  );
}

function RangeHandle({ range, colour, centre, onRange }: { range: number; colour: string; centre: [number, number, number]; onRange: (range: number, phase: LightRangePhase) => void }) {
  const dragging = useRef(false);
  const read = (e: ThreeEvent<PointerEvent>): number | null => rangeFromRay([e.ray.origin.x, e.ray.origin.y, e.ray.origin.z], [e.ray.direction.x, e.ray.direction.y, e.ray.direction.z], centre);
  return (
    <mesh
      position={[range, 0, 0]}
      data-testid="light-range-handle"
      onPointerDown={(e) => {
        e.stopPropagation();
        dragging.current = true;
        (e.target as Element | null)?.setPointerCapture?.(e.pointerId);
        onRange(range, 'down');
      }}
      onPointerMove={(e) => {
        if (!dragging.current) return;
        e.stopPropagation();
        const r = read(e);
        if (r !== null) onRange(r, 'move');
      }}
      onPointerUp={(e) => {
        if (!dragging.current) return;
        e.stopPropagation();
        dragging.current = false;
        (e.target as Element | null)?.releasePointerCapture?.(e.pointerId);
        onRange(range, 'up');
      }}
    >
      <sphereGeometry args={[0.25, 12, 8]} />
      <meshBasicMaterial color={colour} depthTest={false} fog={false} />
    </mesh>
  );
}
