import { useEffect, type RefObject } from 'react';
import type { FlowEdge, FlowNode, FlowTone } from './data/agentic-workflows';

/** Each tone's colour token, so an edge can blend from one node's colour to the next. */
export const TONE_VAR: Record<FlowTone, string> = {
  trigger: '--node-trigger',
  action: '--node-action',
  logic: '--node-logic',
  data: '--node-data',
  storage: '--node-storage',
  success: '--success',
  plain: '--muted-foreground',
  core: '--glow-2',
};

/** When one edge's packet sets off and lands, in seconds into the stream. */
export interface Leg {
  edge: number;
  start: number;
  end: number;
}

/** One pass of data through a diagram: when each node lights and each edge carries its packet. */
export interface Stream {
  legs: Leg[];
  /** When each node lights, by id. */
  lit: Map<string, number>;
  /** The whole pass, including the hold at the end before it starts again. */
  cycle: number;
}

const FIRST = 0.2; // the source lights this long after the pass starts
const DWELL = 0.25; // a node holds the packet this long before sending it on
const HOLD = 1.6; // everything stays lit this long once the last node lights
const GAP = 0.6; // then fades out for this long before the next pass
const travel = (length: number) => Math.min(1.6, Math.max(0.55, length / 190));

/**
 * The stream through a diagram: from its sources (nodes no solid edge leads into, or the first
 * node of a loop), along every solid edge once, breadth first. A dashed edge carries a packet
 * only when it is the way to a node nothing solid reaches. Nodes no edge reaches light last.
 */
export function streamOf(nodes: FlowNode[], edges: { edge: FlowEdge; length: number }[]): Stream {
  const lit = new Map<string, number>();
  const legs: Leg[] = [];
  const solid = edges.map((e, i) => ({ ...e, i })).filter((e) => !e.edge.dashed);
  const dashed = edges.map((e, i) => ({ ...e, i })).filter((e) => e.edge.dashed);
  const fed = new Set(solid.map((e) => e.edge.to));
  const sources = nodes.filter((n) => !fed.has(n.id)).map((n) => n.id);
  const queue = (sources.length ? sources : nodes.slice(0, 1).map((n) => n.id)).map((id) => {
    lit.set(id, FIRST);
    return id;
  });
  const used = new Set<number>();

  const send = (from: string, pool: typeof solid, onlyNew: boolean) => {
    for (const e of pool) {
      if (e.edge.from !== from || used.has(e.i)) continue;
      if (onlyNew && lit.has(e.edge.to)) continue;
      used.add(e.i);
      const start = lit.get(from)! + DWELL;
      const end = start + travel(e.length);
      legs.push({ edge: e.i, start, end });
      if (!lit.has(e.edge.to) || lit.get(e.edge.to)! > end) {
        lit.set(e.edge.to, end);
        queue.push(e.edge.to);
      }
    }
  };

  for (let k = 0; k < queue.length; k++) send(queue[k]!, solid, false);
  // Nodes only a dashed edge reaches, then any left over.
  for (let k = 0; k < queue.length; k++) send(queue[k]!, dashed, true);
  const last = Math.max(FIRST, ...lit.values(), ...legs.map((l) => l.end));
  for (const n of nodes) if (!lit.has(n.id)) lit.set(n.id, last);

  return { legs, lit, cycle: last + HOLD + GAP };
}

/** The steady trickle of the other diagrams: each solid edge loops its own packet. */
export const loopTiming = (length: number, i: number) => ({
  dur: Math.min(5, Math.max(1.6, length / 110)),
  begin: (i * 0.37) % 1.6,
});

/**
 * Drives a diagram's packets, and in `stream` mode its node and edge lighting, from one
 * requestAnimationFrame loop that only writes attributes and CSS variables. It runs while
 * `playing` and picks up where it paused.
 */
export function useFlowMotion(
  svgRef: RefObject<SVGSVGElement | null>,
  { playing, stream, edges }: { playing: boolean; stream: Stream | null; edges: { length: number; dashed: boolean }[] },
) {
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !playing) return;
    const paths = [...svg.querySelectorAll<SVGPathElement>('[data-edge-path]')];
    const packets = new Map([...svg.querySelectorAll<SVGCircleElement>('[data-packet]')].map((d) => [Number(d.dataset.packet), d]));
    const groups = [...svg.querySelectorAll<SVGGElement>('[data-edge]')];
    const nodes = [...svg.querySelectorAll<SVGGElement>('[data-node]')];
    const total = paths.map((p) => p.getTotalLength());
    const legOf = new Map(stream?.legs.map((l) => [l.edge, l]));
    const timing = edges.map((e, i) => loopTiming(e.length, i));

    // Only touch the DOM when a value changes.
    const flag = (el: Element, name: string, on: boolean) => {
      if (on === el.hasAttribute(name)) return;
      if (on) el.setAttribute(name, '');
      else el.removeAttribute(name);
    };
    const place = (i: number, p: number | null) => {
      const dot = packets.get(i);
      if (!dot) return;
      flag(dot, 'data-moving', p !== null);
      if (p === null) return;
      const pt = paths[i]!.getPointAtLength(p * total[i]!);
      dot.setAttribute('cx', pt.x.toFixed(1));
      dot.setAttribute('cy', pt.y.toFixed(1));
      dot.style.setProperty('--p', p.toFixed(3));
    };

    let raf = 0;
    let last = performance.now();
    const clock = Number(svg.dataset.clock ?? 0);
    let t = Number.isFinite(clock) ? clock : 0;
    const frame = (now: number) => {
      t += Math.min(0.1, (now - last) / 1000);
      last = now;
      svg.dataset.clock = t.toFixed(3);
      if (stream) {
        const s = t % stream.cycle;
        const fading = s > stream.cycle - GAP;
        for (const g of nodes) {
          const at = stream.lit.get(g.dataset.node!) ?? Infinity;
          flag(g, 'data-on', s >= at && !fading);
          flag(g, 'data-hit', s >= at && s < at + 0.5);
        }
        groups.forEach((g, i) => {
          const leg = legOf.get(i);
          const moving = !!leg && s >= leg.start && s < leg.end;
          flag(g, 'data-flowing', moving);
          flag(g, 'data-done', !!leg && s >= leg.end && !fading);
          place(i, moving ? (s - leg!.start) / (leg!.end - leg!.start) : null);
        });
      } else {
        edges.forEach((e, i) => {
          if (e.dashed) return;
          const { dur, begin } = timing[i]!;
          place(i, t < begin ? null : ((t - begin) % dur) / dur);
        });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [svgRef, playing, stream, edges]);
}
