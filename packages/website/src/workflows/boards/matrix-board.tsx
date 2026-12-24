import type { CSSProperties } from 'react';
import type { MatrixDiagram } from '../data/agentic-workflows';
import { Kicker } from '../flow-diagram';
import { Board } from './board';

/**
 * A table built up to its last column: each row reads left to right (symptom, cause, fix;
 * or before, after) and is one button. A glow scans down the rows in turn. On phones each row
 * becomes a card with its column names inline.
 */
export function MatrixBoard({ diagram }: { diagram: MatrixDiagram }) {
  const cells = diagram.columns.length - 1;
  return (
    <Board diagram={diagram} kind="matrix" hint="Tap a row to see more.">
      {(api) => (
        <div className="board-matrix" style={{ '--cols': cells } as CSSProperties} role="presentation">
          <div className="board-matrix-head" aria-hidden>
            {diagram.columns.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
          {diagram.rows.map((row, i) => {
            const n = api.byId(row.node);
            if (!n) return null;
            return (
              <button key={row.node} {...api.node(row.node, { index: i, className: 'board-matrix-row' })}>
                {row.cells.map((text, c) => (
                  <span key={c} className="board-matrix-cell" data-col={diagram.columns[c]}>
                    {text}
                  </span>
                ))}
                <span className="board-matrix-fix">
                  <span className="board-matrix-fix-col" aria-hidden>
                    {diagram.columns[cells]}
                  </span>
                  {n.kicker ? (
                    <span className="board-kicker">
                      <Kicker text={n.kicker} html />
                    </span>
                  ) : null}
                  {n.label}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </Board>
  );
}
