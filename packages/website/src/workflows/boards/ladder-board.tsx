import type { CSSProperties } from 'react';
import type { LadderDiagram } from '../data/agentic-workflows';
import { Kicker } from '../flow-diagram';
import { Board } from './board';

/**
 * A staircase of levels, lowest on the left, each a button with its note under it; a glow
 * climbs it one step at a time. `bands` sit under the stairs as bars spanning the levels a job
 * needs. On phones the stairs become a list, lowest first, and each band names its range.
 */
export function LadderBoard({ diagram }: { diagram: LadderDiagram }) {
  const n = diagram.steps.length;
  const at = (id: string) => diagram.steps.findIndex((s) => s.node === id);
  const kickerOf = (id: string) => diagram.nodes.find((x) => x.id === id)?.kicker ?? id;
  return (
    <Board diagram={diagram} kind="ladder" hint="Tap a level to see what still breaks there.">
      {(api) => (
        <div className="board-ladder" style={{ '--steps': n } as CSSProperties}>
          <ol className="board-ladder-steps">
            {diagram.steps.map((s, i) => {
              const node = api.byId(s.node);
              if (!node) return null;
              return (
                <li key={s.node} style={{ '--rise': n - 1 - i } as CSSProperties}>
                  <button {...api.node(s.node, { index: i, className: 'board-ladder-step' })}>
                    {node.kicker ? (
                      <span className="board-kicker">
                        <Kicker text={node.kicker} html />
                      </span>
                    ) : null}
                    <span className="board-ladder-label">{node.label}</span>
                    <span className="board-ladder-note">{s.note}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          {diagram.bands?.length ? (
            <ul className="board-ladder-bands" aria-label="What each job needs">
              {diagram.bands.map((b) => {
                const from = at(b.from);
                const to = at(b.to);
                if (from < 0 || to < 0) return null;
                const range = from === to ? kickerOf(b.from) : `${kickerOf(b.from)} to ${kickerOf(b.to)}`;
                return (
                  <li key={b.label} style={{ gridColumn: `${from + 1} / ${to + 2}` }}>
                    <span className="board-ladder-band-label">{b.label}</span>
                    <span className="board-ladder-band-range">{range}</span>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      )}
    </Board>
  );
}
