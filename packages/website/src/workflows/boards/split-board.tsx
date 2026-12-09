import type { CSSProperties } from 'react';
import type { SplitDiagram } from '../data/agentic-workflows';
import { cn } from '../cn';
import { Kicker } from '../flow-diagram';
import { Board, toneStyle } from './board';

/**
 * One input, several lanes: the shared starting point on top, then each lane runs its steps
 * down to its outcome, side by side (stacked on phones). A packet of data runs down every
 * lane's rail, so the lanes read as the same input taking different paths.
 */
export function SplitBoard({ diagram }: { diagram: SplitDiagram }) {
  return (
    <Board diagram={diagram} kind="split" hint="Tap a step to see what happened.">
      {(api) => (
        <div className="board-split">
          <div className="board-split-given">
            <span className="board-kicker">
              <Kicker text={diagram.given.kicker} html />
            </span>
            <p>{diagram.given.text}</p>
          </div>
          <div className="board-split-lanes" style={{ '--lanes': diagram.lanes.length } as CSSProperties}>
            {diagram.lanes.map((lane, l) => (
              <section key={lane.title} className="board-split-lane" style={{ ...toneStyle(lane.tone), '--lane': l } as CSSProperties} aria-label={lane.title}>
                <header>
                  <p className="board-split-title">{lane.title}</p>
                  <p className="board-split-sub">{lane.sub}</p>
                </header>
                <ol className="board-split-rail">
                  {[...lane.steps, lane.outcome].map((id) => {
                    const node = api.byId(id);
                    if (!node) return null;
                    const outcome = id === lane.outcome;
                    return (
                      <li key={id}>
                        <button {...api.node(id, { className: cn('board-split-step', outcome && 'board-split-outcome') })}>
                          {node.kicker ? (
                            <span className="board-kicker">
                              <Kicker text={node.kicker} html />
                            </span>
                          ) : null}
                          <span>{node.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        </div>
      )}
    </Board>
  );
}
