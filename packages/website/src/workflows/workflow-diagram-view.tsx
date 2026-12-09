import { isFlow, type WorkflowDiagram } from './data/agentic-workflows';
import { FlowDiagram } from './flow-diagram';
import { LadderBoard } from './boards/ladder-board';
import { MatrixBoard } from './boards/matrix-board';
import { SplitBoard } from './boards/split-board';

/** Draws any workflow diagram by its kind. `stream` only applies to flows. */
export function WorkflowDiagramView({ diagram, stream = false }: { diagram: WorkflowDiagram; stream?: boolean }) {
  if (isFlow(diagram)) return <FlowDiagram diagram={diagram} stream={stream} />;
  switch (diagram.kind) {
    case 'matrix':
      return <MatrixBoard diagram={diagram} />;
    case 'ladder':
      return <LadderBoard diagram={diagram} />;
    case 'split':
      return <SplitBoard diagram={diagram} />;
  }
}
