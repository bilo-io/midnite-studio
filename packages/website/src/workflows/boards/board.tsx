import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cn } from '../cn';
import { nodeName, type FlowNode, type WorkflowDiagram } from '../data/agentic-workflows';
import { useIsVisible } from '../../hooks/use-is-visible';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
import { NodeInfo } from '../flow-diagram';
import { TONE_VAR } from '../flow-motion';

/**
 * Hover, focus and tap for a board's nodes, the same as a flow diagram's: hover or focus shows
 * a node, a click or Enter pins it, a second click, Escape or a press outside the board unpins.
 */
function useBoardFocus(nodes: FlowNode[]) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const pointerType = useRef('mouse');

  useEffect(() => {
    if (!pinned) return;
    const onRelease = (e: Event) => {
      const t = e.target as Element | null;
      if (t?.closest('.board-node') && rootRef.current?.contains(t)) return;
      setPinned(null);
      setActive(null);
    };
    document.addEventListener('pointerup', onRelease);
    return () => document.removeEventListener('pointerup', onRelease);
  }, [pinned]);

  const lit = (() => {
    if (!active) return null;
    return new Set<string>([active, ...(nodes.find((n) => n.id === active)?.related ?? [])]);
  })();

  const handlers = (id: string) => ({
    'aria-pressed': pinned === id,
    onPointerEnter: () => setActive(id),
    onPointerLeave: (e: PointerEvent) => e.pointerType !== 'touch' && setActive(pinned),
    onPointerDown: (e: PointerEvent) => (pointerType.current = e.pointerType),
    onFocus: () => setActive(id),
    onBlur: () => setActive(pinned),
    onClick: () => {
      const next = pinned === id ? null : id;
      setPinned(next);
      setActive(next ?? (pointerType.current === 'touch' ? null : id));
    },
    onKeyDown: (e: KeyboardEvent) => {
      // Unpin, but focus stays here, so the node stays shown.
      if (e.key === 'Escape') setPinned(null);
    },
  });

  return { rootRef, active, lit, handlers };
}

export type BoardApi = {
  /** Props for the element that is a node: a real button, named like a flow diagram's node. */
  node: (id: string, opts?: { className?: string; style?: CSSProperties; index?: number }) => Record<string, unknown>;
  byId: (id: string) => FlowNode | undefined;
};

export const toneStyle = (tone: FlowNode['tone']) => ({ '--tone': `var(${TONE_VAR[tone ?? 'plain']})` }) as CSSProperties;

/**
 * The shell every non-flow diagram shares: visibility and play state for its CSS motion
 * (paused off screen, left out under reduced motion), the node focus, and the info panel under
 * it, shown at every width. `children` lays the nodes out.
 */
export function Board({
  diagram,
  kind,
  hint,
  children,
}: {
  diagram: WorkflowDiagram;
  kind: string;
  hint: string;
  children: (api: BoardApi) => ReactNode;
}) {
  const reduced = useReducedMotion();
  const { rootRef, active, lit, handlers } = useBoardFocus(diagram.nodes);
  const onScreen = useIsVisible(rootRef, { repeat: true, rootMargin: '0px' });
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (onScreen) setSeen(true);
  }, [onScreen]);

  const byId = (id: string) => diagram.nodes.find((n) => n.id === id);
  const activeNode = active ? byId(active) ?? null : null;
  // Like the flow panel, it keeps the last node so its height never jumps under a tap.
  const [shown, setShown] = useState<FlowNode | null>(null);
  if (activeNode && activeNode !== shown) setShown(activeNode);

  const api: BoardApi = {
    byId,
    node: (id, opts = {}) => {
      const n = byId(id);
      if (!n) {
        // eslint-disable-next-line no-console -- dev-only diagnostic for a malformed diagram, as on bilo.dev
        if (import.meta.env.DEV) console.warn(`[board] ${diagram.id}: unknown node "${id}"`);
        return {};
      }
      return {
        type: 'button',
        'data-node': id,
        'aria-label': nodeName(diagram, n),
        className: cn('board-node', id === active && 'is-active', lit?.has(id) && 'is-lit', opts.className),
        style: { ...toneStyle(n.tone), '--i': opts.index ?? diagram.nodes.indexOf(n), ...opts.style },
        ...handlers(id),
      };
    },
  };

  return (
    <div
      ref={rootRef}
      className={cn('flow board', `board--${kind}`, seen && 'is-visible', onScreen && !reduced && 'is-playing')}
      data-diagram={diagram.id}
      data-active={active ? '' : undefined}
      role="group"
      aria-label={`${diagram.title} diagram`}
      style={{ '--n': diagram.nodes.length } as CSSProperties}
    >
      {children(api)}
      <div className={cn('flow-panel board-panel', !activeNode && shown && 'is-idle')} aria-live="polite">
        {shown ? <NodeInfo node={shown} /> : <p className="text-fg-muted">{hint}</p>}
      </div>
    </div>
  );
}
