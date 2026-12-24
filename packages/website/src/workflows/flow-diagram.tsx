import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from './cn';
import type { FlowDiagram as Diagram, FlowNode } from './data/agentic-workflows';
import { useIsVisible } from '../hooks/use-is-visible';
import { useMediaQuery } from '../hooks/use-media-query';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { boxOf, edgeGeometry, routedEdge, type Box } from './flow-geometry';
import { streamOf, TONE_VAR, useFlowMotion } from './flow-motion';

/** Kicker copy; σ keeps its case (uppercasing turns it into Σ). */
export function Kicker({ text, html = false }: { text: string; html?: boolean }) {
  const Tag = html ? 'span' : 'tspan';
  return (
    <>
      {text.split('σ').map((p, i) => (
        <Tag key={i}>
          {i > 0 ? <Tag className="normal-case">σ</Tag> : null}
          {p}
        </Tag>
      ))}
    </>
  );
}

function NodeText({ node, box }: { node: FlowNode; box: Box }) {
  if (node.shape === 'ring') {
    const top = box.y - box.r;
    return (
      <>
        {node.kicker ? (
          <text x={box.x} y={top + 26} textAnchor="middle" className="flow-kicker">
            <Kicker text={node.kicker} />
          </text>
        ) : null}
        <text x={box.x} y={top + 46} textAnchor="middle" className="flow-label">
          {node.label}
        </text>
      </>
    );
  }
  if (node.shape === 'circle' || !node.kicker) {
    const dy = node.kicker ? 12 : 5;
    return (
      <>
        {node.kicker ? (
          <text x={box.x} y={box.y - 8} textAnchor="middle" className="flow-kicker">
            <Kicker text={node.kicker} />
          </text>
        ) : null}
        <text x={box.x} y={box.y + dy} textAnchor="middle" className="flow-label">
          {node.label}
        </text>
      </>
    );
  }
  const left = box.x - box.w / 2 + 14;
  return (
    <>
      <text x={left} y={box.y - 7} className="flow-kicker">
        <Kicker text={node.kicker ?? ''} />
      </text>
      <text x={left} y={box.y + 14} className="flow-label">
        {node.label}
      </text>
    </>
  );
}

/** A node's kicker, label and info, for the hover tip and the phone panel. */
export function NodeInfo({ node }: { node: FlowNode }) {
  return (
    <>
      {node.kicker ? (
        <p className="flow-tip-kicker">
          <Kicker text={node.kicker} html />
        </p>
      ) : null}
      <p className="font-semibold text-fg">{node.label}</p>
      <p className="mt-1 text-fg-muted">{node.info}</p>
    </>
  );
}

function NodeShape({ node, box }: { node: FlowNode; box: Box }) {
  if (node.shape === 'circle' || node.shape === 'ring') {
    return (
      <>
        <circle cx={box.x} cy={box.y} r={box.r} className="flow-base" />
        <circle cx={box.x} cy={box.y} r={box.r} className="flow-shape" />
        {node.shape === 'ring' ? <circle cx={box.x} cy={box.y} r={box.r - 6} className="flow-orbit" /> : null}
      </>
    );
  }
  const x = box.x - box.w / 2;
  const y = box.y - box.h / 2;
  return (
    <>
      <rect x={x} y={y} width={box.w} height={box.h} rx={12} className="flow-base" />
      <rect x={x} y={y} width={box.w} height={box.h} rx={12} className="flow-shape" />
    </>
  );
}

/**
 * One workflow diagram as an animated SVG. Nodes highlight their edges and show more on
 * hover, focus or tap. Each edge blends from one node's colour to the next. Motion runs in one
 * requestAnimationFrame loop that writes attributes only (no React renders per frame), pauses
 * off screen and is left out under reduced motion. `preview` is the card art; `stream` sends
 * one packet of data through the whole diagram at a time, lighting each node as it lands,
 * instead of every edge looping its own.
 */
export function FlowDiagram({
  diagram,
  preview = false,
  stream = false,
  className,
}: {
  diagram: Diagram;
  preview?: boolean;
  stream?: boolean;
  className?: string;
}) {
  const narrow = useMediaQuery('(max-width: 639px)');
  const reduced = useReducedMotion();
  const useNarrow = !preview && narrow && !!diagram.narrow;
  const layout = useNarrow ? diagram.narrow! : diagram.wide;

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const onScreen = useIsVisible(wrapRef, { repeat: true, rootMargin: '0px' });
  const [seen, setSeen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const pointerType = useRef('mouse');

  useEffect(() => {
    if (onScreen) setSeen(true);
  }, [onScreen]);

  // Bad data (a node missing from this layout, an edge to an unknown id) drops that piece
  // with a dev warning instead of breaking the page; e2e/workflows.spec.ts checks the data.
  const geo = useMemo(() => {
    const boxes = new Map<string, Box>();
    for (const n of diagram.nodes) {
      const at = layout.nodes[n.id];
      if (at) boxes.set(n.id, boxOf(n, at));
      // eslint-disable-next-line no-console -- dev-only diagnostic for a malformed diagram, as on bilo.dev
      else if (import.meta.env.DEV) console.warn(`[flow] ${diagram.id}: node "${n.id}" has no position in this layout`);
    }
    const edges = diagram.edges.flatMap((edge) => {
      const e = routedEdge(edge, layout);
      const a = boxes.get(e.from);
      const b = boxes.get(e.to);
      if (a && b) return [{ edge: e, ...edgeGeometry(e, a, b) }];
      // eslint-disable-next-line no-console -- dev-only diagnostic for a malformed diagram, as on bilo.dev
      if (import.meta.env.DEV) console.warn(`[flow] ${diagram.id}: edge ${e.from}>${e.to} has an unplaced end`);
      return [];
    });
    return { boxes, edges };
  }, [diagram, layout]);

  const animate = !reduced;
  const flow = useMemo(() => (stream ? streamOf(diagram.nodes, geo.edges) : null), [stream, diagram, geo]);
  const motionEdges = useMemo(() => geo.edges.map((e) => ({ length: e.length, dashed: !!e.edge.dashed })), [geo]);
  const carries = useMemo(() => new Set(flow?.legs.map((l) => l.edge)), [flow]);
  useFlowMotion(svgRef, { playing: onScreen && animate, stream: flow, edges: motionEdges });
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const toneOf = (id: string) => TONE_VAR[diagram.nodes.find((n) => n.id === id)?.tone ?? 'plain'];

  // A pinned node clears when a press ends outside the diagram's nodes (on release, so the
  // panel shrinking above cannot shift a tap that is landing on another diagram).
  useEffect(() => {
    if (!pinned) return;
    const onRelease = (e: Event) => {
      const t = e.target as Element | null;
      if (t?.closest('.flow-node') && svgRef.current?.contains(t)) return;
      setPinned(null);
      setActive(null);
    };
    document.addEventListener('pointerup', onRelease);
    return () => document.removeEventListener('pointerup', onRelease);
  }, [pinned]);

  const lit = useMemo(() => {
    if (!active) return null;
    const set = new Set<string>([active, ...(diagram.nodes.find((n) => n.id === active)?.related ?? [])]);
    for (const { edge } of geo.edges) {
      if (edge.from === active) set.add(edge.to);
      if (edge.to === active) set.add(edge.from);
    }
    return set;
  }, [active, geo, diagram]);

  const activeNode = diagram.nodes.find((n) => n.id === active) ?? null;
  // The phone panel keeps the last node it showed, so clearing a pin never changes its
  // height: a shrinking panel would move the page under a tap landing further down.
  const [shown, setShown] = useState<FlowNode | null>(null);
  if (activeNode && activeNode !== shown) setShown(activeNode);
  const activeBox = active ? geo.boxes.get(active) : undefined;
  // Rings draw first so the circles inside them stay on top and clickable.
  const order = [...diagram.nodes].sort((a, b) => Number(b.shape === 'ring') - Number(a.shape === 'ring'));

  const onKey = (e: KeyboardEvent, id: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setPinned((p) => (p === id ? null : id));
      setActive(id);
    } else if (e.key === 'Escape') {
      setPinned(null);
      setActive(null);
    }
  };

  const tipStyle: CSSProperties | undefined = activeBox
    ? (() => {
        const left = (activeBox.x / layout.width) * 100;
        const below = activeBox.y / layout.height < 0.62;
        const y = below ? activeBox.y + activeBox.h / 2 : activeBox.y - activeBox.h / 2;
        const shiftX = left < 22 ? '0%' : left > 78 ? '-100%' : '-50%';
        const anchorX = left < 22 ? activeBox.x - activeBox.w / 2 : left > 78 ? activeBox.x + activeBox.w / 2 : activeBox.x;
        return {
          left: `${(anchorX / layout.width) * 100}%`,
          top: `${(y / layout.height) * 100}%`,
          transform: `translate(${shiftX}, ${below ? '10px' : 'calc(-100% - 10px)'})`,
        };
      })()
    : undefined;

  return (
    <div
      ref={wrapRef}
      className={cn('flow', useNarrow && 'flow--narrow', stream && 'flow--stream', seen && 'is-visible', onScreen && animate && 'is-playing', className)}
      data-diagram={diagram.id}
      style={{ '--n': diagram.nodes.length } as CSSProperties}
    >
      <div className="relative mx-auto" style={{ maxWidth: layout.width }}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="block h-auto w-full overflow-visible"
          role={preview ? undefined : 'group'}
          aria-hidden={preview || undefined}
          aria-label={preview ? undefined : `${diagram.title} diagram`}
          data-active={active ? '' : undefined}
        >
          {layout.notes?.map((n) => (
            <text key={`${n.x}-${n.y}`} x={n.x} y={n.y} textAnchor={n.anchor ?? 'start'} className={cn('flow-note', n.strong && 'flow-note--strong')}>
              {n.text}
            </text>
          ))}

          <defs>
            {geo.edges.map(({ edge }, i) => {
              const a = geo.boxes.get(edge.from)!;
              const b = geo.boxes.get(edge.to)!;
              return (
                <linearGradient key={i} id={`${uid}-e${i}`} gradientUnits="userSpaceOnUse" x1={a.x} y1={a.y} x2={b.x} y2={b.y}>
                  <stop offset="0" style={{ stopColor: `hsl(var(${toneOf(edge.from)}))` }} />
                  <stop offset="1" style={{ stopColor: `hsl(var(${toneOf(edge.to)}))` }} />
                </linearGradient>
              );
            })}
          </defs>

          {geo.edges.map(({ edge, d, arrow }, i) => {
            const on = active !== null && (edge.from === active || edge.to === active);
            const packet = animate && (stream ? carries.has(i) : !edge.dashed);
            const start = d.match(/^M\s*([-\d.]+)[ ,]([-\d.]+)/);
            return (
              <g
                key={i}
                data-edge={i}
                className={cn('flow-edge', edge.dashed && 'flow-edge--dashed', on && 'is-lit')}
                style={
                  {
                    '--from': `var(${toneOf(edge.from)})`,
                    '--to': `var(${toneOf(edge.to)})`,
                    '--edge-stroke': `url(#${uid}-e${i})`,
                  } as CSSProperties
                }
              >
                <path d={d} data-edge-path className="flow-edge-line" />
                <polygon points={arrow} className="flow-edge-arrow" />
                {packet ? <circle r={preview ? 3 : 4} cx={start?.[1]} cy={start?.[2]} data-packet={i} className="flow-packet" /> : null}
              </g>
            );
          })}

          {order.map((node) => {
            const box = geo.boxes.get(node.id);
            if (!box) return null;
            const i = diagram.nodes.indexOf(node);
            const isActive = node.id === active;
            return (
              <g
                key={node.id}
                data-node={node.id}
                className={cn(
                  'flow-node',
                  `flow-node--${node.tone ?? 'plain'}`,
                  node.shape === 'ring' && 'flow-node--ring',
                  isActive && 'is-active',
                  lit?.has(node.id) && 'is-lit',
                )}
                style={{ '--i': i } as CSSProperties}
                {...(preview
                  ? {}
                  : {
                      role: 'button',
                      tabIndex: 0,
                      'aria-label': `${node.kicker ? `${node.kicker}: ` : ''}${node.label}. ${node.info}`,
                      'aria-pressed': pinned === node.id,
                      onPointerEnter: () => setActive(node.id),
                      // Touch fires leave before click, with a stale `pinned`; click owns touch.
                      onPointerLeave: (e: PointerEvent<SVGGElement>) => e.pointerType !== 'touch' && setActive(pinned),
                      onPointerDown: (e: PointerEvent<SVGGElement>) => (pointerType.current = e.pointerType),
                      onFocus: () => setActive(node.id),
                      onBlur: () => setActive(pinned),
                      onClick: () => {
                        const next = pinned === node.id ? null : node.id;
                        setPinned(next);
                        // Unpinning by mouse leaves the hover; by touch there is no hover left.
                        setActive(next ?? (pointerType.current === 'touch' ? null : node.id));
                      },
                      onKeyDown: (e: KeyboardEvent) => onKey(e, node.id),
                    })}
              >
                <NodeShape node={node} box={box} />
                <NodeText node={node} box={box} />
              </g>
            );
          })}
        </svg>

        {!preview && activeNode ? (
          <div className="flow-tip" style={tipStyle} aria-hidden>
            <NodeInfo node={activeNode} />
          </div>
        ) : null}
      </div>

      {!preview ? (
        <div className={cn('flow-panel', !activeNode && shown && 'is-idle')} aria-live="polite">
          {shown ? (
            <NodeInfo node={shown} />
          ) : (
            <p className="text-fg-muted">Tap a step to see what it does.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
