// Phase 142 Theme D: the links between objects as arcs in the 3D view. The selection's are bold and labelled with the
// field; the rest faint. Never pickable: a link never steals a click from the object under it.
import { Html, Line } from '@react-three/drei';

import type { LinkArc3d } from '../level-link-curves';

const LINK = '#38bdf8';
const DANGLING = '#ef4444';

export function LinkArcs({ arcs }: { arcs: readonly LinkArc3d[] }) {
  return (
    <group name="link-arcs">
      {arcs.map((a) => {
        const bold = a.edge.selected;
        const colour = a.dangling ? DANGLING : LINK;
        return (
          <group key={`${a.edge.from.layerId}:${a.edge.from.objectId}:${a.edge.field}`}>
            <Line points={a.points} color={colour} lineWidth={bold ? 3 : 1} transparent opacity={bold ? 1 : 0.35} depthTest={false} raycast={() => null} />
            {bold ? (
              <Html position={a.mid} center style={{ pointerEvents: 'none' }}>
                <span className="whitespace-nowrap rounded bg-background/80 px-1 text-[10px] text-foreground" data-testid="link-label">
                  {a.dangling ? `${a.edge.field} (missing #${a.edge.targetId})` : a.edge.field}
                </span>
              </Html>
            ) : null}
          </group>
        );
      })}
    </group>
  );
}
