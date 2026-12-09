/**
 * Agentic workflows: ways of working with coding agents, each redrawn as interactive diagrams.
 * Copy is summarised from the linked sources; keep it faithful to them and credit them.
 * An entry with no source is the owner's own: an offering (with a contact link) or his own
 * skills. Its copy uses only what he has supplied, and keeps to the house style
 * (e2e/workflows.spec.ts checks it).
 */

/** Colour family of a node, mapped to Midnite node tokens in CSS. */
export type FlowTone = 'trigger' | 'action' | 'logic' | 'data' | 'storage' | 'success' | 'plain' | 'core';
export type FlowSide = 'top' | 'bottom' | 'left' | 'right';

export interface FlowNode {
  id: string;
  label: string;
  /** Small mono line above the label, e.g. the SDLC stage. */
  kicker?: string;
  /** Shown on hover, focus or tap. */
  info: string;
  tone?: FlowTone;
  shape?: 'rect' | 'circle' | 'ring';
  /** Nodes to highlight with this one even without an edge between them. */
  related?: string[];
}

export interface FlowEdge {
  from: string;
  to: string;
  dashed?: boolean;
  /** Bow a straight edge sideways by this many units (sign picks the side). */
  bend?: number;
  fromSide?: FlowSide;
  toSide?: FlowSide;
  /** Slide the anchor along its side, -0.5 to 0.5 of the side's length. */
  fromOffset?: number;
  toOffset?: number;
  /** Absolute cubic control points, for edges that must route around nodes. */
  c1?: [number, number];
  c2?: [number, number];
}

/** A node's centre and size in layout units. Circles and rings use `r`. */
export interface NodeBox {
  x: number;
  y: number;
  w?: number;
  h?: number;
  r?: number;
}

export interface FlowNote {
  x: number;
  y: number;
  text: string;
  anchor?: 'start' | 'middle' | 'end';
  strong?: boolean;
}

export interface FlowLayout {
  width: number;
  height: number;
  nodes: Record<string, NodeBox>;
  notes?: FlowNote[];
  /** Per-edge routing overrides for this layout, keyed `from>to`. */
  edges?: Record<`${string}>${string}`, Partial<FlowEdge>>;
}

interface DiagramBase {
  id: string;
  title: string;
  caption: string;
  /** Every interactive piece of the diagram: each is a button that explains itself. */
  nodes: FlowNode[];
}

/** Nodes placed by hand and joined by animated edges. The default kind. */
export interface FlowDiagram extends DiagramBase {
  kind?: 'flow';
  edges: FlowEdge[];
  wide: FlowLayout;
  /** Layout for phones (under 640px). Falls back to `wide`. */
  narrow?: FlowLayout;
}

/**
 * Rows of a table, one node per row. `columns` heads the row's `cells` (plain text) and then
 * the node itself, which always comes last: the column the table is building up to.
 * Good for symptom → cause → fix, or before → after.
 */
export interface MatrixDiagram extends DiagramBase {
  kind: 'matrix';
  columns: string[];
  rows: { node: string; cells: string[] }[];
}

/**
 * Levels climbed one at a time, lowest first, each with a short note (what still breaks at
 * that level). `bands` mark the span of levels a kind of job needs.
 */
export interface LadderDiagram extends DiagramBase {
  kind: 'ladder';
  steps: { node: string; note: string }[];
  bands?: { label: string; from: string; to: string }[];
}

/**
 * One shared starting point, then two or more lanes run side by side to their outcomes:
 * the same input under different conditions.
 */
export interface SplitDiagram extends DiagramBase {
  kind: 'split';
  /** The shared input, shown above every lane. */
  given: { kicker: string; text: string };
  lanes: { title: string; sub: string; tone: FlowTone; steps: string[]; outcome: string }[];
}

export type WorkflowDiagram = FlowDiagram | MatrixDiagram | LadderDiagram | SplitDiagram;

export const isFlow = (d: WorkflowDiagram): d is FlowDiagram => d.kind === undefined || d.kind === 'flow';

/**
 * A node's accessible name: kicker, label and info. A matrix row leads with its cells, so a
 * screen reader hears the whole row it sees.
 */
export function nodeName(d: WorkflowDiagram, n: FlowNode): string {
  const own = `${n.kicker ? `${n.kicker}: ` : ''}${n.label}. ${n.info}`;
  const row = d.kind === 'matrix' ? d.rows.find((r) => r.node === n.id) : undefined;
  return row?.cells.length ? `${row.cells.join(', ')}: ${own}` : own;
}

/** Every piece of copy a diagram shows, of whatever kind (for house-style checks). */
export function diagramTexts(d: WorkflowDiagram): string[] {
  const nodes = d.nodes.flatMap((n) => [n.label, n.kicker ?? '', n.info]);
  const own = (() => {
    switch (d.kind) {
      case 'matrix':
        return [...d.columns, ...d.rows.flatMap((r) => r.cells)];
      case 'ladder':
        return [...d.steps.map((s) => s.note), ...(d.bands ?? []).map((b) => b.label)];
      case 'split':
        return [d.given.kicker, d.given.text, ...d.lanes.flatMap((l) => [l.title, l.sub])];
      default:
        return [d.wide, d.narrow].flatMap((l) => l?.notes?.map((x) => x.text) ?? []);
    }
  })();
  return [d.title, d.caption, ...nodes, ...own];
}

export interface Workflow {
  slug: string;
  title: string;
  tagline: string;
  /** `pending` until the source has been read: shown as coming soon, no detail page. */
  status: 'ready' | 'pending';
  summary: string[];
  quote?: { text: string; by: string };
  /** Where the copy comes from. Left out for the owner's own offerings. */
  source?: { label: string; by: string; url: string };
  /** For the owner's own offerings: a link to the CV's contact section, shown where a source would be. Left out for his own skills. */
  contact?: { label: string; text: string };
  /** The first is a flow: it is the card art and streams one packet on the page. */
  diagrams: [FlowDiagram, ...WorkflowDiagram[]];
  takeaways: string[];
}

// ── Prompt engineering ────────────────────────────────────────────────────────

const promptBefore: FlowDiagram = {
  id: 'prompt-before',
  title: 'Before you prompt',
  caption: 'The guide assumes three things first. Then it asks whether a prompt is even the right fix.',
  nodes: [
    {
      id: 'criteria',
      label: 'Success criteria',
      kicker: '1 · define',
      tone: 'trigger',
      info: 'A clear definition of what success means for your use case. The guide assumes you have it before tuning anything.',
    },
    {
      id: 'tests',
      label: 'Empirical tests',
      kicker: '2 · measure',
      tone: 'data',
      info: 'Some way to test empirically against those criteria. If you don’t have one yet, set it up first.',
    },
    {
      id: 'draft',
      label: 'First draft',
      kicker: '3 · start',
      tone: 'action',
      info: 'A first draft prompt to improve. No draft yet? The metaprompt recipe in the Claude Cookbook can generate one.',
    },
    {
      id: 'gate',
      label: 'Prompt fix?',
      tone: 'logic',
      shape: 'circle',
      info: 'Only some success criteria are controllable through the prompt. Not every failing eval is best solved by prompt engineering.',
    },
    {
      id: 'prompt',
      label: 'Prompt engineer',
      kicker: 'the techniques',
      tone: 'success',
      info: 'Work on the criteria a prompt can control, with the techniques in Anthropic’s Prompting best practices.',
    },
    {
      id: 'model',
      label: 'Change model',
      kicker: 'latency · cost',
      tone: 'plain',
      info: 'Some fixes live elsewhere: latency and cost are sometimes easier to improve by choosing a different model.',
    },
  ],
  edges: [
    { from: 'criteria', to: 'tests' },
    { from: 'tests', to: 'draft' },
    { from: 'draft', to: 'gate' },
    { from: 'gate', to: 'prompt' },
    { from: 'gate', to: 'model', dashed: true },
    { from: 'prompt', to: 'tests', dashed: true },
  ],
  wide: {
    width: 1000,
    height: 290,
    nodes: {
      criteria: { x: 105, y: 160, w: 180 },
      tests: { x: 330, y: 160, w: 176 },
      draft: { x: 530, y: 160, w: 150 },
      gate: { x: 700, y: 160, r: 56 },
      prompt: { x: 895, y: 90, w: 180 },
      model: { x: 895, y: 230, w: 180 },
    },
    edges: {
      'gate>prompt': { toSide: 'left' },
      'gate>model': { toSide: 'left' },
      'prompt>tests': { fromSide: 'top', toSide: 'top', c1: [895, 10], c2: [330, 10] },
    },
    notes: [
      { x: 612, y: 54, text: 'test again', anchor: 'middle' },
      { x: 762, y: 110, text: 'yes', anchor: 'middle' },
      { x: 762, y: 222, text: 'no', anchor: 'middle' },
    ],
  },
  narrow: {
    width: 360,
    height: 480,
    nodes: {
      criteria: { x: 180, y: 36, w: 200, h: 52 },
      tests: { x: 180, y: 122, w: 200, h: 52 },
      draft: { x: 180, y: 208, w: 200, h: 52 },
      gate: { x: 100, y: 322, r: 54 },
      model: { x: 272, y: 322, w: 150, h: 52 },
      prompt: { x: 100, y: 440, w: 180, h: 52 },
    },
    edges: { 'prompt>tests': { fromSide: 'left', toSide: 'left', c1: [-4, 440], c2: [-4, 122] } },
    notes: [
      { x: 112, y: 400, text: 'yes' },
      { x: 175, y: 310, text: 'no', anchor: 'middle' },
    ],
  },
};

const PROMPT_PARTS = ['clear', 'context', 'examples', 'xml', 'role', 'docs'] as const;

const promptAnatomy: FlowDiagram = {
  id: 'prompt-anatomy',
  title: 'What goes into a prompt',
  caption: 'Brief Claude like a brilliant new employee who lacks context on your norms. Each part closes a gap.',
  nodes: [
    {
      id: 'clear',
      label: 'Clear steps',
      kicker: 'be direct',
      tone: 'trigger',
      info: 'Explicit, specific instructions, as numbered steps when order or completeness matters. If you want more than the minimum, ask for it.',
    },
    {
      id: 'context',
      label: 'Context & why',
      kicker: 'motivation',
      tone: 'action',
      info: 'Say why a rule matters: “read aloud by a text-to-speech engine, so no ellipses” beats “NEVER use ellipses”. Claude generalises from the reason.',
    },
    {
      id: 'examples',
      label: 'Examples',
      kicker: '3–5 · multishot',
      tone: 'data',
      info: 'One of the most reliable ways to steer format, tone and structure. Make them relevant and diverse, and wrap them in <example> tags.',
    },
    {
      id: 'xml',
      label: 'XML tags',
      kicker: 'structure',
      tone: 'logic',
      info: 'Wrap instructions, context, examples and inputs in their own tags, with consistent, descriptive names, so nothing gets misread.',
    },
    {
      id: 'role',
      label: 'Role',
      kicker: 'system prompt',
      tone: 'storage',
      info: 'A role in the system prompt focuses Claude’s behaviour and tone. Even a single sentence makes a difference.',
    },
    {
      id: 'docs',
      label: 'Docs on top',
      kicker: 'long context',
      tone: 'success',
      info: 'With 20k+ tokens of input, put the documents at the top and the question at the end: up to 30 percent better in tests.',
    },
    {
      id: 'core',
      label: 'Prompt',
      tone: 'core',
      shape: 'circle',
      info: 'The key test: show it to a colleague with little context on the task. If they’d be confused, Claude will be too.',
    },
  ],
  edges: PROMPT_PARTS.map((p) => ({ from: p, to: 'core' })),
  wide: {
    width: 900,
    height: 380,
    nodes: {
      clear: { x: 140, y: 70, w: 200 },
      context: { x: 140, y: 190, w: 200 },
      examples: { x: 140, y: 310, w: 200 },
      xml: { x: 760, y: 70, w: 200 },
      role: { x: 760, y: 190, w: 200 },
      docs: { x: 760, y: 310, w: 200 },
      core: { x: 450, y: 190, r: 72 },
    },
  },
  narrow: {
    width: 360,
    height: 420,
    nodes: {
      clear: { x: 90, y: 50, w: 150 },
      context: { x: 270, y: 50, w: 150 },
      role: { x: 65, y: 210, w: 110 },
      xml: { x: 295, y: 210, w: 110 },
      examples: { x: 90, y: 370, w: 150 },
      docs: { x: 270, y: 370, w: 150 },
      core: { x: 180, y: 210, r: 32 },
    },
  },
};

const promptChain: FlowDiagram = {
  id: 'prompt-chain',
  title: 'One call or a chain',
  caption: 'Claude handles most multistep reasoning inside one call. Chain prompts when you need to see the steps.',
  nodes: [
    {
      id: 'task',
      label: 'Task',
      tone: 'trigger',
      info: 'A job with several steps. With adaptive thinking and subagent orchestration, Claude handles most multistep reasoning internally.',
    },
    {
      id: 'gate',
      label: 'Chain?',
      tone: 'logic',
      shape: 'circle',
      info: 'Explicit prompt chaining still pays when you need to inspect intermediate outputs or enforce a specific pipeline.',
    },
    {
      id: 'single',
      label: 'One call',
      kicker: 'adaptive thinking',
      tone: 'plain',
      info: 'Otherwise, one request: Claude works out how much to think and reasons through the steps itself.',
    },
    {
      id: 'draft',
      label: 'Draft',
      kicker: 'call 1 · generate',
      tone: 'action',
      info: 'The most common chain is self-correction. It starts with Claude generating a draft.',
    },
    {
      id: 'review',
      label: 'Review',
      kicker: 'call 2 · critique',
      tone: 'storage',
      info: 'A separate call has Claude review the draft against your criteria.',
    },
    {
      id: 'refine',
      label: 'Refine',
      kicker: 'call 3 · revise',
      tone: 'success',
      info: 'A third call refines the draft from the review. Each step is its own API call, so you can log, evaluate or branch at any point.',
    },
    {
      id: 'criteria',
      label: 'Criteria',
      tone: 'data',
      info: 'What the review holds the draft to.',
    },
  ],
  edges: [
    { from: 'task', to: 'gate' },
    { from: 'gate', to: 'single', dashed: true },
    { from: 'gate', to: 'draft' },
    { from: 'draft', to: 'review' },
    { from: 'criteria', to: 'review' },
    { from: 'review', to: 'refine' },
  ],
  wide: {
    width: 1000,
    height: 335,
    nodes: {
      task: { x: 90, y: 170, w: 130 },
      gate: { x: 270, y: 170, r: 50 },
      single: { x: 480, y: 70, w: 210 },
      draft: { x: 470, y: 260, w: 170 },
      review: { x: 680, y: 260, w: 170 },
      refine: { x: 890, y: 260, w: 170 },
      criteria: { x: 680, y: 140, w: 170 },
    },
    edges: { 'gate>single': { toSide: 'left' }, 'gate>draft': { toSide: 'left' } },
    notes: [
      { x: 322, y: 108, text: 'no', anchor: 'end' },
      { x: 335, y: 256, text: 'yes', anchor: 'end' },
      { x: 680, y: 322, text: 'each step is a separate API call', anchor: 'middle' },
    ],
  },
  narrow: {
    width: 360,
    height: 480,
    nodes: {
      task: { x: 180, y: 36, w: 160, h: 52 },
      gate: { x: 100, y: 140, r: 44 },
      single: { x: 270, y: 140, w: 150 },
      draft: { x: 100, y: 250, w: 170, h: 52 },
      review: { x: 100, y: 345, w: 170, h: 52 },
      refine: { x: 100, y: 440, w: 170, h: 52 },
      criteria: { x: 280, y: 345, w: 120, h: 52 },
    },
    notes: [
      { x: 170, y: 128, text: 'no', anchor: 'middle' },
      { x: 112, y: 208, text: 'yes' },
    ],
  },
};

const promptWindows: FlowDiagram = {
  id: 'prompt-windows',
  title: 'Across context windows',
  caption: 'For work longer than one context window: set up once, keep state in files and git, and let a fresh window pick it up.',
  nodes: [
    {
      id: 'setup',
      label: 'Set up',
      kicker: 'first window',
      tone: 'trigger',
      info: 'Give the first context window its own prompt: set up the framework, write the tests and setup scripts such as init.sh.',
    },
    {
      id: 'work',
      label: 'Work the list',
      kicker: 'iterate',
      tone: 'action',
      info: 'Later windows iterate on a todo list, finishing components before moving on and keeping track of progress.',
    },
    {
      id: 'save',
      label: 'Save state',
      kicker: 'files + git',
      tone: 'data',
      info: 'Test status in a structured file like tests.json, freeform notes in progress.txt, and git as a log with checkpoints. Remind Claude that removing or editing tests is unacceptable.',
    },
    {
      id: 'fresh',
      label: 'Fresh window',
      kicker: 'instead of compacting',
      tone: 'logic',
      info: 'When a window is cleared, a brand new one can beat compaction: Claude’s latest models are very good at finding state in the local filesystem.',
    },
    {
      id: 'read',
      label: 'Read state',
      kicker: 'rediscover',
      tone: 'success',
      info: 'Be prescriptive about how it starts: call pwd, review progress.txt, tests.json and the git logs, and run a basic integration test before new features.',
    },
  ],
  edges: [
    { from: 'setup', to: 'work' },
    { from: 'work', to: 'save' },
    { from: 'save', to: 'fresh' },
    { from: 'fresh', to: 'read' },
    { from: 'read', to: 'work' },
  ],
  wide: {
    width: 1000,
    height: 240,
    nodes: {
      setup: { x: 90, y: 100, w: 140 },
      work: { x: 285, y: 100, w: 170 },
      save: { x: 490, y: 100, w: 160 },
      fresh: { x: 700, y: 100, w: 180 },
      read: { x: 905, y: 100, w: 150 },
    },
    edges: { 'read>work': { fromSide: 'bottom', toSide: 'bottom', c1: [905, 210], c2: [285, 210] } },
    notes: [{ x: 595, y: 226, text: 'every new window carries on', anchor: 'middle' }],
  },
  narrow: {
    width: 360,
    height: 440,
    nodes: {
      setup: { x: 180, y: 36, w: 200, h: 52 },
      work: { x: 180, y: 126, w: 200, h: 52 },
      save: { x: 180, y: 216, w: 200, h: 52 },
      fresh: { x: 180, y: 306, w: 200, h: 52 },
      read: { x: 180, y: 396, w: 200, h: 52 },
    },
    edges: { 'read>work': { fromSide: 'right', toSide: 'right', c1: [340, 396], c2: [340, 126] } },
  },
};

// ── Context engineering ───────────────────────────────────────────────────────

const contextWindow: FlowDiagram = {
  id: 'context-window',
  title: 'What fills the window',
  caption: 'Prompt engineering writes the instructions. Context engineering curates every token the model sees, every time it runs.',
  nodes: [
    { id: 'system', label: 'System prompt', tone: 'trigger', info: 'The instructions: written at the right altitude, specific enough to guide behaviour, flexible enough to leave room for judgment.' },
    { id: 'tools', label: 'Tools', tone: 'action', info: 'Self-contained, clearly scoped and token-efficient. If a human can’t say which tool to use, an agent can’t either.' },
    { id: 'examples', label: 'Examples', tone: 'data', info: 'A few diverse, canonical examples instead of a laundry list of edge cases.' },
    { id: 'history', label: 'Message history', tone: 'storage', info: 'Every turn, every tool call and every tool result piles up here as the agent works in a loop.' },
    { id: 'data', label: 'External data', tone: 'plain', info: 'Files, search results and documents the agent pulls in while it works.' },
    {
      id: 'window',
      label: 'Context window',
      kicker: 'attention budget',
      tone: 'core',
      shape: 'ring',
      info: 'A finite resource with diminishing returns. Every new token draws down the model’s attention budget, and recall falls as the window fills: context rot.',
    },
    { id: 'model', label: 'Next step', tone: 'success', info: 'The goal: the smallest possible set of high-signal tokens that makes the outcome you want most likely.' },
  ],
  edges: [
    { from: 'system', to: 'window' },
    { from: 'tools', to: 'window' },
    { from: 'examples', to: 'window' },
    { from: 'history', to: 'window' },
    { from: 'data', to: 'window' },
    { from: 'window', to: 'model' },
  ],
  wide: {
    width: 1000,
    height: 380,
    nodes: {
      system: { x: 120, y: 50, w: 190 },
      tools: { x: 120, y: 120, w: 190 },
      examples: { x: 120, y: 190, w: 190 },
      history: { x: 120, y: 260, w: 190 },
      data: { x: 120, y: 330, w: 190 },
      window: { x: 530, y: 190, r: 110 },
      model: { x: 870, y: 190, w: 170 },
    },
    notes: [{ x: 530, y: 345, text: 'smallest set of high-signal tokens', anchor: 'middle' }],
  },
  narrow: {
    width: 360,
    height: 520,
    nodes: {
      system: { x: 85, y: 36, w: 150, h: 52 },
      tools: { x: 85, y: 112, w: 150, h: 52 },
      examples: { x: 85, y: 188, w: 150, h: 52 },
      history: { x: 85, y: 264, w: 150, h: 52 },
      data: { x: 85, y: 340, w: 150, h: 52 },
      window: { x: 280, y: 188, r: 64 },
      model: { x: 230, y: 470, w: 170, h: 52 },
    },
    edges: {
      'system>window': { fromSide: 'right' },
      'tools>window': { fromSide: 'right' },
      'examples>window': { fromSide: 'right' },
      'history>window': { fromSide: 'right' },
      'data>window': { fromSide: 'right' },
      'window>model': { fromSide: 'bottom', toSide: 'top' },
    },
  },
};

const contextAltitude: FlowDiagram = {
  id: 'context-altitude',
  title: 'The right altitude',
  caption: 'A system prompt sits between brittle hardcoded logic and vague guidance. Start minimal and add only what failures show is missing.',
  nodes: [
    { id: 'brittle', label: 'Too specific', kicker: 'hardcoded if-else', tone: 'plain', info: 'Hardcoding complex, brittle logic into the prompt makes the agent fragile and harder to maintain.' },
    { id: 'altitude', label: 'Right altitude', kicker: 'clear heuristics', tone: 'core', info: 'Specific enough to guide behaviour, flexible enough to give the model strong heuristics. Organise it in sections with XML tags or Markdown headers.' },
    { id: 'vague', label: 'Too vague', kicker: 'assumes context', tone: 'plain', info: 'High-level guidance that wrongly assumes the model shares your context gives it no concrete signal.' },
    { id: 'minimal', label: 'Start minimal', tone: 'trigger', info: 'Begin with a minimal prompt on the best model available. Minimal does not necessarily mean short.' },
    { id: 'test', label: 'Test', tone: 'action', info: 'See how it performs on your task.' },
    { id: 'failures', label: 'Add from failures', tone: 'success', info: 'Add clear instructions and examples to fix the failure modes you found, then test again.' },
  ],
  edges: [
    { from: 'brittle', to: 'altitude', dashed: true },
    { from: 'vague', to: 'altitude', dashed: true },
    { from: 'altitude', to: 'minimal' },
    { from: 'minimal', to: 'test' },
    { from: 'test', to: 'failures' },
    { from: 'failures', to: 'test' },
  ],
  wide: {
    width: 1000,
    height: 320,
    nodes: {
      brittle: { x: 140, y: 70, w: 200 },
      altitude: { x: 500, y: 70, w: 220 },
      vague: { x: 860, y: 70, w: 200 },
      minimal: { x: 260, y: 240, w: 180 },
      test: { x: 500, y: 240, w: 140 },
      failures: { x: 740, y: 240, w: 200 },
    },
    edges: {
      'altitude>minimal': { fromSide: 'bottom', toSide: 'top' },
      'failures>test': { fromSide: 'bottom', toSide: 'bottom', c1: [740, 310], c2: [500, 310] },
    },
  },
  narrow: {
    width: 360,
    height: 470,
    nodes: {
      brittle: { x: 95, y: 36, w: 160, h: 56 },
      vague: { x: 265, y: 36, w: 160, h: 56 },
      altitude: { x: 180, y: 140, w: 200, h: 56 },
      minimal: { x: 180, y: 240, w: 200, h: 52 },
      test: { x: 180, y: 330, w: 200, h: 52 },
      failures: { x: 180, y: 420, w: 200, h: 52 },
    },
    edges: { 'failures>test': { fromSide: 'right', toSide: 'right', c1: [340, 420], c2: [340, 330] } },
  },
};

const contextRetrieval: FlowDiagram = {
  id: 'context-retrieval',
  title: 'Just in time',
  caption: 'Instead of loading everything up front, the agent keeps lightweight references and pulls data in only when it needs it.',
  nodes: [
    { id: 'upfront', label: 'Up front', kicker: 'CLAUDE.md', tone: 'trigger', info: 'The hybrid strategy: some data is retrieved up front for speed. Claude Code drops CLAUDE.md files into context from the start.' },
    { id: 'agent', label: 'Agent', kicker: 'tools in a loop', tone: 'core', shape: 'circle', info: 'LLMs autonomously using tools in a loop.' },
    { id: 'refs', label: 'References', kicker: 'paths · queries · links', tone: 'data', info: 'Lightweight identifiers such as file paths, stored queries and web links, instead of the data itself.' },
    { id: 'explore', label: 'Explore', kicker: 'glob · grep · head', tone: 'action', info: 'Progressive disclosure: each interaction yields context that informs the next. Folder structure, names and timestamps are signals too.' },
    { id: 'load', label: 'Load what matters', tone: 'success', info: 'Only the relevant data enters the window, at runtime. The trade-off: exploring is slower than pre-computed retrieval and needs good tools.' },
  ],
  edges: [
    { from: 'upfront', to: 'agent' },
    { from: 'agent', to: 'refs' },
    { from: 'refs', to: 'explore' },
    { from: 'explore', to: 'load' },
    { from: 'load', to: 'agent' },
  ],
  wide: {
    width: 1000,
    height: 300,
    nodes: {
      upfront: { x: 110, y: 110, w: 160 },
      agent: { x: 320, y: 110, r: 62 },
      refs: { x: 550, y: 110, w: 200 },
      explore: { x: 820, y: 110, w: 200 },
      load: { x: 550, y: 250, w: 220 },
    },
    edges: {
      'explore>load': { fromSide: 'bottom', toSide: 'right' },
      'load>agent': { fromSide: 'left', toSide: 'bottom' },
    },
  },
  narrow: {
    width: 360,
    height: 480,
    nodes: {
      upfront: { x: 180, y: 36, w: 200, h: 52 },
      agent: { x: 180, y: 140, r: 48 },
      refs: { x: 180, y: 250, w: 220, h: 56 },
      explore: { x: 180, y: 340, w: 220, h: 56 },
      load: { x: 180, y: 430, w: 220, h: 52 },
    },
    edges: { 'load>agent': { fromSide: 'right', toSide: 'right', c1: [345, 430], c2: [345, 140] } },
  },
};

const contextLong: FlowDiagram = {
  id: 'context-long',
  title: 'Beyond one window',
  caption: 'Long tasks outgrow any window. Three techniques keep the context small: compaction, structured notes and sub-agents.',
  nodes: [
    { id: 'long', label: 'Long-horizon task', kicker: 'window fills', tone: 'trigger', info: 'Tasks that run for tens of minutes to hours, past the size of any context window.' },
    { id: 'compact', label: 'Compaction', kicker: 'summarise · restart', tone: 'action', info: 'Summarise a conversation near the limit and start a new window from the summary. Keep decisions and unresolved bugs, drop redundant tool output. Clearing old tool results is the lightest form.' },
    { id: 'notes', label: 'Structured notes', kicker: 'NOTES.md · to-dos', tone: 'data', info: 'The agent writes notes to memory outside the window and reads them back later: progress across many steps with little overhead.' },
    { id: 'subs', label: 'Sub-agents', kicker: 'clean contexts', tone: 'storage', info: 'Focused sub-agents explore with clean windows and hand back a condensed summary, often 1,000 to 2,000 tokens.' },
    { id: 'focus', label: 'Small, focused context', tone: 'success', info: 'Compaction for long back-and-forth, notes for work with clear milestones, sub-agents for parallel research.' },
  ],
  edges: [
    { from: 'long', to: 'compact' },
    { from: 'long', to: 'notes' },
    { from: 'long', to: 'subs' },
    { from: 'compact', to: 'focus' },
    { from: 'notes', to: 'focus' },
    { from: 'subs', to: 'focus' },
  ],
  wide: {
    width: 1000,
    height: 300,
    nodes: {
      long: { x: 130, y: 150, w: 200 },
      compact: { x: 500, y: 50, w: 220 },
      notes: { x: 500, y: 150, w: 220 },
      subs: { x: 500, y: 250, w: 220 },
      focus: { x: 860, y: 150, w: 220 },
    },
  },
  narrow: {
    width: 360,
    height: 420,
    nodes: {
      long: { x: 180, y: 36, w: 220, h: 52 },
      compact: { x: 180, y: 140, w: 220, h: 56 },
      notes: { x: 180, y: 220, w: 220, h: 56 },
      subs: { x: 180, y: 300, w: 220, h: 56 },
      focus: { x: 180, y: 390, w: 220, h: 52 },
    },
    edges: {
      'long>notes': { fromSide: 'left', toSide: 'left', c1: [30, 36], c2: [30, 220] },
      'long>subs': { fromSide: 'left', toSide: 'left', c1: [15, 36], c2: [15, 300] },
      'notes>focus': { fromSide: 'right', toSide: 'right', c1: [335, 220], c2: [335, 390] },
      'compact>focus': { fromSide: 'right', toSide: 'right', c1: [350, 140], c2: [350, 390] },
    },
  },
};

// ── Skill engineering ─────────────────────────────────────────────────────────

const skillStack: FlowDiagram = {
  id: 'stack',
  title: 'Moving up the stack',
  caption: 'Anthropic builds the inner layers. The layer you control is the outer one: skills.',
  nodes: [
    {
      id: 'skills',
      label: 'Skills',
      kicker: 'Layer 3 · applications',
      tone: 'action',
      shape: 'ring',
      info: 'The application layer. Anthropic builds the phone and you build the apps, so this is the layer you control.',
    },
    {
      id: 'agents',
      label: 'Agents & prompts',
      kicker: 'Layer 2 · operating system',
      tone: 'trigger',
      shape: 'ring',
      info: 'Agents and one-off prompts: how most people have worked with AI so far.',
    },
    {
      id: 'model',
      label: 'Model',
      kicker: 'Layer 1',
      tone: 'core',
      shape: 'circle',
      info: 'The model itself, the AI you are using. On Anthropic’s slide it is the processor.',
    },
  ],
  edges: [],
  wide: {
    width: 560,
    height: 460,
    nodes: { skills: { x: 280, y: 230, r: 215 }, agents: { x: 280, y: 250, r: 145 }, model: { x: 280, y: 280, r: 68 } },
  },
  narrow: {
    width: 360,
    height: 360,
    nodes: { skills: { x: 180, y: 180, r: 172 }, agents: { x: 180, y: 200, r: 116 }, model: { x: 180, y: 232, r: 56 } },
  },
};

const skillAnatomy: FlowDiagram = {
  id: 'anatomy',
  title: 'Anatomy of a skill',
  caption: 'Progressive disclosure: only what the task needs ends up in the context window.',
  nodes: [
    {
      id: 'folder',
      label: 'Skill folder',
      kicker: 'just a folder',
      tone: 'plain',
      info: 'A SKILL.md plus the docs, templates and scripts it needs, for example anthropic_brand/ with SKILL.md, slide-decks.md and apply_template.py.',
    },
    {
      id: 'description',
      label: 'Description',
      kicker: 'L1 · always',
      tone: 'trigger',
      info: 'Always loaded, about 100 tokens a skill: the name and description Claude checks on every request to decide whether to use it. A vague label means a missed skill.',
    },
    {
      id: 'instructions',
      label: 'Instructions',
      kicker: 'L2 · on trigger',
      tone: 'action',
      info: 'Loaded when the skill fires, under 5k tokens: the SKILL.md body, a step-by-step playbook. Most people stop here.',
    },
    {
      id: 'tools',
      label: 'Tools & resources',
      kicker: 'L3+ · as needed',
      tone: 'data',
      info: 'Scripts, API calls and reference files, run without loading them into context. This is where most of the leverage lives.',
    },
    {
      id: 'scripts',
      label: 'Saved scripts',
      kicker: 'pattern 1',
      tone: 'data',
      info: 'If Claude keeps rewriting the same code, save it in the skill. Code is cheaper, faster and repeatable; keep the AI for the steps that need judgment.',
    },
    {
      id: 'agent-only',
      label: 'Agent only',
      kicker: 'hidden from menu',
      tone: 'logic',
      info: 'user-invocable: false hides the skill from the slash menu, so only Claude reaches for it: background knowledge such as a legacy system’s context.',
    },
    {
      id: 'user-only',
      label: 'You only',
      kicker: 'model can’t invoke',
      tone: 'logic',
      info: 'disable-model-invocation: true means Claude never runs it on its own. For risky actions like /deploy, /commit or sending a message.',
    },
  ],
  edges: [
    { from: 'folder', to: 'description' },
    { from: 'description', to: 'instructions' },
    { from: 'instructions', to: 'tools' },
    { from: 'tools', to: 'scripts' },
    { from: 'folder', to: 'agent-only', dashed: true },
    { from: 'folder', to: 'user-only', dashed: true },
  ],
  wide: {
    width: 900,
    height: 360,
    nodes: {
      folder: { x: 100, y: 110, w: 160 },
      description: { x: 320, y: 110, w: 180 },
      instructions: { x: 545, y: 110, w: 180 },
      tools: { x: 780, y: 110, w: 190 },
      scripts: { x: 780, y: 270, w: 190 },
      'agent-only': { x: 320, y: 270, w: 190 },
      'user-only': { x: 545, y: 270, w: 210 },
    },
    edges: { 'folder>agent-only': { fromSide: 'bottom', toSide: 'left' }, 'folder>user-only': { fromSide: 'bottom', toSide: 'left', fromOffset: 0.3 } },
    notes: [{ x: 450, y: 40, text: 'LOADED ONLY WHEN NEEDED →', anchor: 'middle' }],
  },
  narrow: {
    width: 360,
    height: 560,
    nodes: {
      folder: { x: 180, y: 45, w: 170 },
      'agent-only': { x: 92, y: 140, w: 168 },
      'user-only': { x: 268, y: 140, w: 168 },
      description: { x: 180, y: 245, w: 210 },
      instructions: { x: 180, y: 335, w: 210 },
      tools: { x: 180, y: 425, w: 210 },
      scripts: { x: 180, y: 515, w: 210 },
    },
  },
};

const skillLoop: FlowDiagram = {
  id: 'loop',
  title: 'Skills get better every session',
  caption: 'A prompt is gone when the chat closes. A skill stays, and every correction makes it better.',
  nodes: [
    {
      id: 'use',
      label: 'Use the skill',
      tone: 'trigger',
      info: 'Run the skill instead of writing a fresh prompt: /draft-email rather than paragraphs about your voice every time.',
    },
    {
      id: 'output',
      label: 'Get the output',
      tone: 'action',
      info: 'Check the result. Anything you had to fix by hand is something the skill doesn’t know yet.',
    },
    {
      id: 'update',
      label: 'Update the skill',
      tone: 'success',
      info: 'Write the rule, example or edge case back into the skill. Ask: one-time fix, or part of the skill for good?',
    },
    {
      id: 'day30',
      label: 'Day 30',
      kicker: 'many skills · useful',
      tone: 'core',
      info: 'Day 1: no skills, just intelligent. Day 5: a few skills, capable. Day 30: many skills, and Claude is far more useful than on day one.',
    },
  ],
  edges: [
    { from: 'use', to: 'output', bend: -40 },
    { from: 'output', to: 'update', bend: -40 },
    { from: 'update', to: 'use', bend: -40 },
    { from: 'update', to: 'day30', dashed: true },
  ],
  wide: {
    width: 760,
    height: 340,
    nodes: {
      use: { x: 250, y: 60, w: 170 },
      output: { x: 420, y: 260, w: 170 },
      update: { x: 90, y: 260, w: 170 },
      day30: { x: 640, y: 160, w: 190, h: 64 },
    },
    edges: { 'update>day30': { fromSide: 'bottom', toSide: 'bottom', c1: [120, 340], c2: [640, 330] } },
    notes: [{ x: 250, y: 175, text: 'every session', anchor: 'middle' }],
  },
  narrow: {
    width: 360,
    height: 430,
    nodes: {
      use: { x: 180, y: 45, w: 160 },
      output: { x: 275, y: 225, w: 160 },
      update: { x: 85, y: 225, w: 160 },
      day30: { x: 180, y: 380, w: 190, h: 64 },
    },
    edges: { 'update>day30': {} },
    notes: [{ x: 180, y: 150, text: 'every session', anchor: 'middle' }],
  },
};

const skillCompose: FlowDiagram = {
  id: 'compose',
  title: 'Small skills, not one big one',
  caption: 'Focused skills that call each other: problems are easy to spot, fixes compound, nothing is rebuilt.',
  nodes: [
    {
      id: 'monolith',
      label: '/content-creation',
      kicker: 'one big skill',
      tone: 'plain',
      info: 'One skill that did everything. It grew until it was unmanageable, so it was split up.',
    },
    {
      id: 'research',
      label: 'youtube-idea-research',
      tone: 'trigger',
      info: 'One focused job. When a small skill misbehaves, the problem is easy to find.',
    },
    {
      id: 'script',
      label: 'youtube-script-writer',
      tone: 'action',
      info: 'Calls the research skill instead of repeating its logic.',
    },
    {
      id: 'post',
      label: 'linkedin-post',
      tone: 'data',
      info: 'Reuses the same pieces for another channel instead of rebuilding them.',
    },
  ],
  edges: [
    { from: 'monolith', to: 'research', dashed: true },
    { from: 'monolith', to: 'script', dashed: true },
    { from: 'monolith', to: 'post', dashed: true },
    { from: 'research', to: 'script' },
    { from: 'script', to: 'post' },
  ],
  wide: {
    width: 780,
    height: 320,
    nodes: {
      monolith: { x: 130, y: 160, w: 200, h: 64 },
      research: { x: 560, y: 55, w: 240 },
      script: { x: 560, y: 160, w: 240 },
      post: { x: 560, y: 265, w: 240 },
    },
    edges: { 'monolith>research': { toSide: 'left' }, 'monolith>post': { toSide: 'left' } },
    notes: [{ x: 345, y: 150, text: 'split', anchor: 'middle' }],
  },
  narrow: {
    width: 360,
    height: 400,
    nodes: {
      monolith: { x: 180, y: 45, w: 210, h: 64 },
      research: { x: 180, y: 160, w: 230 },
      script: { x: 180, y: 260, w: 230 },
      post: { x: 180, y: 360, w: 230 },
    },
    edges: {
      'monolith>script': { fromSide: 'left', toSide: 'left', fromOffset: 0.2 },
      'monolith>post': { fromSide: 'right', toSide: 'right', fromOffset: 0.2 },
    },
  },
};

// ── AI-native SDLC ────────────────────────────────────────────────────────────

const STAGES = ['Plan', 'Design', 'Build', 'Test', 'Deploy', 'Maintain'] as const;
type Stage = (typeof STAGES)[number];
const STAGE_TONE: Record<Stage, FlowTone> = {
  Plan: 'trigger',
  Design: 'storage',
  Build: 'action',
  Test: 'data',
  Deploy: 'logic',
  Maintain: 'success',
};

const LOOP_INFO: Record<Stage, string> = {
  Plan: 'An idea, ticket or alert starts a brainstorm with Claude that ends as a markdown proto-spec, intent.md. The product owner corrects it before it is committed.',
  Design:
    'Requirements and design become one session: Claude turns intent.md into spec.md, held to the org’s skills for brand, security, compliance and UX. The product owner reviews it rather than writing it.',
  Build:
    'Engineers start in plan mode and commit an approved plan.md, then build with CLAUDE.md, skills, hooks and parallel sessions or subagents.',
  Test: 'Claude checks its own work with tests, builds or screenshot diffs until they pass, and continuous evals in CI guard the whole setup.',
  Deploy:
    'Claude reviews PRs against REVIEW.md and hooks enforce approval gates. The agent can go up to the production gate; a person opens it.',
  Maintain:
    'A plain script watches metrics. When they drift, Claude diagnoses, opens a PR or runs a pre-approved runbook, and the finding comes back as a new intent.md.',
};

const lineVsLoop: FlowDiagram = {
  id: 'line-vs-loop',
  title: 'The line and the loop',
  caption:
    'Traditional: a line, where one slow loop back is a new release cycle. AI-native: a loop measured in hours, with people above it instigating, directing and governing.',
  nodes: [
    ...STAGES.map((s) => ({
      id: `line-${s}`,
      label: s,
      tone: 'plain' as const,
      info:
        s === 'Plan'
          ? 'Traditional planning: backlog entries, user stories, story points and refinement meetings, with requirements gathered by committee.'
          : `Traditional ${s.toLowerCase()}: a human-speed hand-off from the stage before. Going back means waiting for the next release cycle.`,
    })),
    ...STAGES.map((s) => ({ id: `loop-${s}`, label: s, tone: STAGE_TONE[s], shape: 'circle' as const, info: LOOP_INFO[s] })),
    {
      id: 'claude',
      label: 'Claude',
      tone: 'core',
      shape: 'circle',
      related: STAGES.map((s) => `loop-${s}`),
      info: 'Claude works inside every stage, and each accepted artifact sets off the next one. People stay above the loop and own the judgment calls.',
    },
  ],
  edges: [
    ...STAGES.slice(1).map((s, i) => ({ from: `line-${STAGES[i]}`, to: `line-${s}` })),
    ...STAGES.map((s, i) => ({ from: `loop-${s}`, to: `loop-${STAGES[(i + 1) % 6]}`, bend: -26 })),
  ],
  wide: {
    width: 960,
    height: 620,
    nodes: {
      ...Object.fromEntries(STAGES.map((s, i) => [`line-${s}`, { x: 170, y: 60 + i * 84, w: 240, h: 52 }])),
      ...Object.fromEntries(
        STAGES.map((s, i) => {
          const a = (-90 + i * 60) * (Math.PI / 180);
          return [`loop-${s}`, { x: 650 + 205 * Math.cos(a), y: 275 + 205 * Math.sin(a), r: 52 }];
        }),
      ),
      claude: { x: 650, y: 275, r: 92 },
    },
    notes: [
      { x: 170, y: 560, text: 'TRADITIONAL · THE LINE', anchor: 'middle', strong: true },
      { x: 170, y: 584, text: 'weeks per pass', anchor: 'middle' },
      { x: 650, y: 560, text: 'AI-NATIVE · THE LOOP', anchor: 'middle', strong: true },
      { x: 650, y: 584, text: 'hours per pass', anchor: 'middle' },
    ],
  },
  narrow: {
    width: 360,
    height: 860,
    nodes: {
      ...Object.fromEntries(STAGES.map((s, i) => [`line-${s}`, { x: 180, y: 34 + i * 58, w: 210, h: 42 }])),
      ...Object.fromEntries(
        STAGES.map((s, i) => {
          const a = (-90 + i * 60) * (Math.PI / 180);
          return [`loop-${s}`, { x: 180 + 128 * Math.cos(a), y: 600 + 128 * Math.sin(a), r: 40 }];
        }),
      ),
      claude: { x: 180, y: 600, r: 58 },
    },
    edges: Object.fromEntries(STAGES.map((s, i) => [`loop-${s}>loop-${STAGES[(i + 1) % 6]}`, { bend: -18 }])),
    notes: [
      { x: 180, y: 382, text: 'TRADITIONAL · THE LINE', anchor: 'middle', strong: true },
      { x: 180, y: 820, text: 'AI-NATIVE · THE LOOP', anchor: 'middle', strong: true },
    ],
  },
};

const plays: FlowDiagram = {
  id: 'plays',
  title: 'Start anywhere',
  caption:
    'The plays in adoption order. Start with any play nothing points into; the arrows show what each one unlocks. Dotted arrows are softer dependencies.',
  nodes: [
    {
      id: 'capture',
      label: 'Capture intent',
      kicker: 'Plan',
      tone: 'trigger',
      info: 'Play 01, no prerequisites. Brainstorm the idea with Claude into a markdown proto-spec, intent.md, which the product owner corrects before it is committed.',
    },
    {
      id: 'claude-md',
      label: 'CLAUDE.md',
      kicker: 'Build',
      tone: 'action',
      info: 'Read at the start of every session: conventions, commands, architecture and recurring mistakes. Start with /init, keep it under a page, and when Claude makes a mistake twice the fix goes in here.',
    },
    {
      id: 'feedback',
      label: 'Feedback loop',
      kicker: 'Test',
      tone: 'data',
      info: 'Give Claude a way to check its own work (tests, a build, a screenshot diff) and let it iterate until the check passes. Wrap the checks in one command.',
    },
    {
      id: 'hooks',
      label: 'Hooks',
      kicker: 'Deploy',
      tone: 'logic',
      info: 'Commands that run on matching actions: block edits to protected paths, run formatters and linters, keep secrets out of the diff. At deploy they become approval gates.',
    },
    {
      id: 'plan-mode',
      label: 'Plan mode',
      kicker: 'Build',
      tone: 'action',
      info: 'The default way to start building: Claude reads the codebase without changing anything, and the approved plan is committed as plan.md. Nothing gets built without one.',
    },
    {
      id: 'skills',
      label: 'Skills',
      kicker: 'Build',
      tone: 'action',
      info: 'Folders with a SKILL.md in .claude/skills/ for knowledge that must be applied the same way every time. A skill is advisory; pair it with a hook when a rule must always hold.',
    },
    {
      id: 'subagents',
      label: 'Subagents',
      kicker: 'Build',
      tone: 'action',
      info: 'One engineer runs several sessions, each in its own git worktree. Repeated jobs become subagents in .claude/agents/ with their own context and tool limits.',
    },
    {
      id: 'evals',
      label: 'Evals',
      kicker: 'Test',
      tone: 'data',
      info: 'The AI-native stage-gate QA: 20 to 50 real tasks with accepted outcomes, run in CI on a schedule and whenever CLAUDE.md, skills or hooks change. Every incident becomes a new eval.',
    },
    {
      id: 'requirements',
      label: 'Requirements & design',
      kicker: 'Design',
      tone: 'storage',
      info: 'One session instead of two: Claude turns intent.md into spec.md, held to org skills for brand, security, compliance and UX, and the product owner reviews it.',
    },
    {
      id: 'pr-review',
      label: 'PR review',
      kicker: 'Deploy',
      tone: 'logic',
      info: 'Claude reviews every PR against REVIEW.md (bugs, security, compliance) and answers @claude comments. Code owners still approve, and findings feed back into CLAUDE.md.',
    },
    {
      id: 'ci-cd',
      label: 'CI/CD',
      kicker: 'Deploy',
      tone: 'logic',
      info: 'Claude runs headless in pipelines, starting with read-only work like triaging a failed build. Its changes arrive as PRs, and a release manager still authorises production.',
    },
    {
      id: 'closing',
      label: 'Closing the loop',
      kicker: 'Maintain',
      tone: 'success',
      info: 'A deterministic script watches metrics against a baseline. Small drift is logged, bigger drift gets a read-only diagnosis, and the worst may get a PR or a pre-approved runbook.',
    },
  ],
  edges: [
    { from: 'capture', to: 'requirements' },
    { from: 'capture', to: 'closing' },
    { from: 'claude-md', to: 'skills' },
    { from: 'claude-md', to: 'subagents' },
    { from: 'claude-md', to: 'evals' },
    { from: 'feedback', to: 'subagents', dashed: true },
    { from: 'feedback', to: 'evals' },
    { from: 'hooks', to: 'ci-cd' },
    { from: 'skills', to: 'requirements' },
    { from: 'skills', to: 'pr-review', dashed: true },
    { from: 'evals', to: 'pr-review' },
    { from: 'pr-review', to: 'ci-cd' },
    { from: 'ci-cd', to: 'closing' },
  ],
  wide: {
    width: 1000,
    height: 790,
    nodes: {
      capture: { x: 110, y: 85, w: 172, h: 62 },
      'claude-md': { x: 300, y: 85, w: 172, h: 62 },
      feedback: { x: 490, y: 85, w: 172, h: 62 },
      hooks: { x: 680, y: 85, w: 172, h: 62 },
      'plan-mode': { x: 870, y: 85, w: 172, h: 62 },
      skills: { x: 250, y: 245, w: 172, h: 62 },
      subagents: { x: 462, y: 245, w: 172, h: 62 },
      evals: { x: 675, y: 245, w: 172, h: 62 },
      requirements: { x: 180, y: 405, w: 210, h: 62 },
      'pr-review': { x: 675, y: 405, w: 172, h: 62 },
      'ci-cd': { x: 675, y: 565, w: 172, h: 62 },
      closing: { x: 675, y: 725, w: 210, h: 62 },
    },
    edges: {
      'capture>requirements': { fromOffset: 0.1 },
      'capture>closing': { fromSide: 'bottom', toSide: 'left', fromOffset: -0.35, c1: [20, 640], c2: [300, 725] },
      'feedback>subagents': { toOffset: 0.15 },
      'hooks>ci-cd': { fromSide: 'bottom', toSide: 'right', fromOffset: 0.3, c1: [900, 300], c2: [900, 560] },
      'skills>requirements': { fromOffset: -0.1 },
      'skills>pr-review': { fromSide: 'bottom', toSide: 'top', fromOffset: 0.3, toOffset: -0.3, c1: [330, 340], c2: [620, 330] },
      'evals>pr-review': { toOffset: 0 },
    },
    notes: [
      { x: 24, y: 34, text: '1 · START ANYWHERE', strong: true },
      { x: 24, y: 250, text: '2' },
      { x: 24, y: 410, text: '3' },
      { x: 24, y: 570, text: '4' },
      { x: 24, y: 730, text: '5' },
    ],
  },
  narrow: {
    width: 360,
    height: 830,
    nodes: {
      capture: { x: 92, y: 60, w: 160, h: 52 },
      'claude-md': { x: 268, y: 60, w: 160, h: 52 },
      feedback: { x: 92, y: 128, w: 160, h: 52 },
      hooks: { x: 268, y: 128, w: 160, h: 52 },
      'plan-mode': { x: 92, y: 196, w: 160, h: 52 },
      skills: { x: 92, y: 320, w: 160, h: 52 },
      subagents: { x: 268, y: 320, w: 160, h: 52 },
      evals: { x: 268, y: 400, w: 160, h: 52 },
      requirements: { x: 110, y: 510, w: 196, h: 52 },
      'pr-review': { x: 268, y: 590, w: 160, h: 52 },
      'ci-cd': { x: 268, y: 680, w: 160, h: 52 },
      closing: { x: 180, y: 780, w: 200, h: 52 },
    },
    edges: {
      'capture>requirements': { fromSide: 'left', toSide: 'left', c1: [-6, 200], c2: [-6, 510] },
      'capture>closing': { fromSide: 'left', toSide: 'left', fromOffset: 0.3, c1: [-14, 380], c2: [40, 780] },
      'claude-md>skills': { fromSide: 'bottom', toSide: 'top', fromOffset: -0.4, c1: [180, 240], c2: [92, 240] },
      'claude-md>subagents': { fromSide: 'bottom', toSide: 'top', fromOffset: -0.25, c1: [186, 200], c2: [268, 250] },
      'claude-md>evals': { fromSide: 'right', toSide: 'right', c1: [372, 90], c2: [372, 400] },
      'feedback>subagents': { fromSide: 'right', toSide: 'top', toOffset: -0.2, c1: [200, 160], c2: [236, 250] },
      'feedback>evals': { fromSide: 'right', toSide: 'left', fromOffset: 0.3, c1: [186, 250], c2: [186, 400] },
      'hooks>ci-cd': { fromSide: 'right', toSide: 'right', c1: [366, 200], c2: [366, 680] },
      'skills>pr-review': { fromSide: 'right', toSide: 'top', fromOffset: 0.3, c1: [200, 450], c2: [268, 540] },
      'ci-cd>closing': { fromSide: 'bottom', toSide: 'top' },
    },
    notes: [
      { x: 12, y: 22, text: '1 · START ANYWHERE', strong: true },
      { x: 12, y: 280, text: '2' },
      { x: 12, y: 470, text: '3' },
      { x: 12, y: 650, text: '4' },
      { x: 12, y: 745, text: '5' },
    ],
  },
};

const artifacts: FlowDiagram = {
  id: 'artifacts',
  title: 'The artifact chain',
  caption:
    'Every stage commits a file the next stage reads, and each accepted artifact fires the next gate. The chain of commits doubles as the audit trail.',
  nodes: [
    { id: 'intent', label: 'intent.md', kicker: 'Plan', tone: 'trigger', info: 'The idea as a markdown proto-spec, reviewed by the product owner. Findings from Maintain come back in as new intent.md files.' },
    { id: 'spec', label: 'spec.md', kicker: 'Design', tone: 'storage', info: 'Claude’s spec, written from intent.md and checked against org skills. The product owner reviews it rather than writing it.' },
    { id: 'plan', label: 'plan.md', kicker: 'Build', tone: 'action', info: 'The plan agreed in plan mode, committed before any code is written.' },
    { id: 'diff', label: 'diff + tests', kicker: 'Test', tone: 'data', info: 'The change and the checks Claude ran against it until they passed.' },
    { id: 'pr', label: 'PR + review', kicker: 'Deploy', tone: 'logic', info: 'The pull request with Claude’s review findings. The agent that wrote the code can’t approve it; a human code owner does.' },
    { id: 'incident', label: 'incident record', kicker: 'Maintain', tone: 'success', info: 'What was detected, Claude’s diagnosis and the fix, kept where the incident was handled.' },
  ],
  edges: [
    { from: 'intent', to: 'spec' },
    { from: 'spec', to: 'plan' },
    { from: 'plan', to: 'diff' },
    { from: 'diff', to: 'pr' },
    { from: 'pr', to: 'incident' },
    { from: 'incident', to: 'intent', dashed: true },
  ],
  wide: {
    width: 1000,
    height: 250,
    nodes: Object.fromEntries(['intent', 'spec', 'plan', 'diff', 'pr', 'incident'].map((id, i) => [id, { x: 90 + i * 164, y: 90, w: 142, h: 62 }])),
    edges: { 'incident>intent': { fromSide: 'bottom', toSide: 'bottom', c1: [910, 250], c2: [90, 250] } },
    notes: [{ x: 500, y: 222, text: 'findings re-enter as new intent', anchor: 'middle' }],
  },
  narrow: {
    width: 360,
    height: 540,
    nodes: Object.fromEntries(['intent', 'spec', 'plan', 'diff', 'pr', 'incident'].map((id, i) => [id, { x: 200, y: 45 + i * 88, w: 200, h: 56 }])),
    edges: { 'incident>intent': { fromSide: 'left', toSide: 'left', c1: [10, 485], c2: [10, 45] } },
  },
};

const bands: FlowDiagram = {
  id: 'bands',
  title: 'Closing the loop',
  caption: 'Detection is a plain script with no model in it. Claude’s freedom to act grows with how far a metric has drifted.',
  nodes: [
    { id: 'watch', label: 'Metric watch', kicker: 'no model', tone: 'plain', info: 'A deterministic script compares a metric, such as the CI failure rate or post-deploy 5xx rate, with its rolling baseline using rules like Western Electric.' },
    { id: 'log', label: 'Log it', kicker: '1σ', tone: 'trigger', info: 'A small drift is only logged.' },
    { id: 'diagnose', label: 'Diagnose', kicker: '2σ · read-only', tone: 'logic', info: 'Claude investigates without changing anything and writes the diagnosis up as an intent.md.' },
    { id: 'act', label: 'PR or runbook', kicker: '3σ', tone: 'storage', info: 'Claude may open a PR or trigger a runbook approved in advance, still behind the usual gates.' },
    { id: 'replan', label: 'intent.md', kicker: 'back to Plan', tone: 'success', info: 'The finding re-enters the loop at Plan. The thresholds live in a bands.yaml file.' },
  ],
  edges: [
    { from: 'watch', to: 'log' },
    { from: 'log', to: 'diagnose' },
    { from: 'diagnose', to: 'act' },
    { from: 'diagnose', to: 'replan', dashed: true },
    { from: 'act', to: 'replan' },
  ],
  wide: {
    width: 960,
    height: 260,
    nodes: {
      watch: { x: 100, y: 130, w: 160 },
      log: { x: 300, y: 130, w: 150 },
      diagnose: { x: 490, y: 130, w: 160 },
      act: { x: 680, y: 130, w: 160 },
      replan: { x: 870, y: 130, w: 150 },
    },
    edges: { 'diagnose>replan': { fromSide: 'top', toSide: 'top', c1: [490, 20], c2: [870, 20] } },
    notes: [{ x: 490, y: 240, text: 'drift grows →', anchor: 'middle' }],
  },
  narrow: {
    width: 360,
    height: 470,
    nodes: {
      watch: { x: 180, y: 40, w: 190 },
      log: { x: 180, y: 130, w: 190 },
      diagnose: { x: 180, y: 220, w: 190 },
      act: { x: 180, y: 310, w: 190 },
      replan: { x: 180, y: 420, w: 190 },
    },
    edges: { 'diagnose>replan': { fromSide: 'right', toSide: 'right', c1: [350, 230], c2: [350, 420] } },
  },
};

// ── Loop engineering ──────────────────────────────────────────────────────────

const loopCycle: FlowDiagram = {
  id: 'loop-cycle',
  title: 'The loop',
  caption: 'An automation starts it. A maker agent does the work, a separate checker verifies it, and failures go back to planning until the work passes.',
  nodes: [
    { id: 'trigger', label: 'Trigger', kicker: 'automation', tone: 'trigger', info: 'Starts the loop without anyone remembering to: a schedule, a new PR, a changed file or a new ticket.' },
    { id: 'discover', label: 'Discover', kicker: 'stage 1', tone: 'data', shape: 'circle', info: 'Work out what the goal needs before doing anything.' },
    { id: 'plan', label: 'Plan', kicker: 'stage 2', tone: 'logic', shape: 'circle', info: 'Plan the next change. Failed checks come back here as feedback.' },
    { id: 'execute', label: 'Execute', kicker: 'maker', tone: 'action', shape: 'circle', info: 'The maker agent does the work: edits the code, writes the draft, runs the tools.' },
    { id: 'verify', label: 'Verify', kicker: 'checker', tone: 'storage', shape: 'circle', info: 'A separate checker agent tests the result. The agent that made the work is too generous judging it.' },
    { id: 'ship', label: 'Ship result', kicker: 'if pass', tone: 'success', info: 'The output passed, so the loop ships it and stops.' },
  ],
  edges: [
    { from: 'trigger', to: 'discover' },
    { from: 'discover', to: 'plan' },
    { from: 'plan', to: 'execute' },
    { from: 'execute', to: 'verify' },
    { from: 'verify', to: 'ship' },
    { from: 'verify', to: 'plan' },
  ],
  wide: {
    width: 980,
    height: 275,
    nodes: {
      trigger: { x: 85, y: 120, w: 140 },
      discover: { x: 270, y: 120, r: 54 },
      plan: { x: 420, y: 120, r: 54 },
      execute: { x: 570, y: 120, r: 54 },
      verify: { x: 720, y: 120, r: 54 },
      ship: { x: 895, y: 120, w: 150 },
    },
    edges: { 'verify>plan': { fromSide: 'bottom', toSide: 'bottom', c1: [720, 270], c2: [420, 270] } },
    notes: [{ x: 570, y: 262, text: 'if fail → feedback cycle', anchor: 'middle' }],
  },
  narrow: {
    width: 360,
    height: 600,
    nodes: {
      trigger: { x: 180, y: 36, w: 200, h: 52 },
      discover: { x: 180, y: 135, r: 44 },
      plan: { x: 180, y: 240, r: 44 },
      execute: { x: 180, y: 345, r: 44 },
      verify: { x: 180, y: 450, r: 44 },
      ship: { x: 180, y: 560, w: 200, h: 52 },
    },
    edges: { 'verify>plan': { fromSide: 'right', toSide: 'right', c1: [320, 450], c2: [320, 240] } },
    notes: [{ x: 352, y: 300, text: 'if fail', anchor: 'end' }],
  },
};

const LOOP_BLOCKS = ['automations', 'worktrees', 'skills', 'connectors', 'subagents', 'memory'] as const;

const loopBlocks: FlowDiagram = {
  id: 'loop-blocks',
  title: 'Six building blocks',
  caption: 'The five stages say what a loop does. These six pieces are what make it run.',
  nodes: [
    { id: 'automations', label: 'Automations', kicker: '1 · heartbeat', tone: 'trigger', info: 'Start the loop for you: every morning, when a PR opens, when a file changes, when a ticket appears, or until all tests pass.' },
    { id: 'worktrees', label: 'Worktrees', kicker: '2 · isolation', tone: 'action', info: 'Each agent gets its own workspace and branch, so parallel agents never overwrite each other’s files.' },
    { id: 'skills', label: 'Skills', kicker: '3 · context', tone: 'data', info: 'Project knowledge written once: vision, architecture, rules, build and test steps, and what the agent must never do. Without it every run starts cold.' },
    { id: 'connectors', label: 'Connectors', kicker: '4 · plugins', tone: 'logic', info: 'Plugins and connectors reach real tools like GitHub, Slack, Linear or a staging API, so the loop opens the PR and posts the update instead of suggesting it.' },
    { id: 'subagents', label: 'Subagents', kicker: '5 · checkers', tone: 'storage', info: 'Separate agents to explore, build, review, test and fact-check. Quality improves when the reviewer is not the agent that made the work.' },
    { id: 'memory', label: 'Memory', kicker: '6 · across runs', tone: 'success', info: 'Notes, logs, tickets or a database that record what was tried, what passed and what is left. The model forgets; the repo does not.' },
    { id: 'core', label: 'Loop', kicker: '5 stages', tone: 'core', shape: 'circle', info: 'Discover, plan, execute, verify, iterate: the cycle each block keeps running.' },
  ],
  edges: LOOP_BLOCKS.map((b) => ({ from: b, to: 'core' })),
  wide: {
    width: 900,
    height: 380,
    nodes: {
      automations: { x: 140, y: 70, w: 200 },
      worktrees: { x: 140, y: 190, w: 200 },
      skills: { x: 140, y: 310, w: 200 },
      connectors: { x: 760, y: 70, w: 200 },
      subagents: { x: 760, y: 190, w: 200 },
      memory: { x: 760, y: 310, w: 200 },
      core: { x: 450, y: 190, r: 72 },
    },
  },
  narrow: {
    width: 360,
    height: 420,
    nodes: {
      automations: { x: 90, y: 50, w: 150 },
      connectors: { x: 270, y: 50, w: 150 },
      worktrees: { x: 65, y: 210, w: 110 },
      subagents: { x: 295, y: 210, w: 110 },
      skills: { x: 90, y: 370, w: 150 },
      memory: { x: 270, y: 370, w: 150 },
      core: { x: 180, y: 210, r: 32 },
    },
  },
};

const loopFleet: FlowDiagram = {
  id: 'loop-fleet',
  title: 'Single agent or fleet',
  caption: 'One agent can run the whole cycle on a focused task. A fleet gives an orchestrator the goal, and it splits the work among specialists and their subagents.',
  nodes: [
    { id: 'goal', label: 'Build a productivity app', kicker: 'goal', tone: 'trigger', info: 'The article’s example of a mission too big for one agent rewriting its own draft.' },
    { id: 'orch', label: 'Orchestrator', kicker: 'owns the mission', tone: 'core', info: 'Breaks the goal into pieces and sends each one to a specialist.' },
    { id: 'research', label: 'Research', kicker: 'specialist', tone: 'data', info: 'The research specialist. It hands narrow searches to a web-researcher subagent.' },
    { id: 'engineering', label: 'Engineering', kicker: 'specialist', tone: 'action', info: 'The engineering specialist. It hands the code to a writer and debugger.' },
    { id: 'qa', label: 'QA', kicker: 'specialist', tone: 'logic', info: 'The QA specialist. It hands testing to a test writer and bug tracker.' },
    { id: 'web', label: 'Web researcher', kicker: 'subagent', tone: 'plain', info: 'A subagent for one narrow job: searching the web.' },
    { id: 'code', label: 'Code + debug', kicker: 'subagents', tone: 'plain', info: 'A code writer and a debugger, each with one narrow job.' },
    { id: 'tests', label: 'Tests + bugs', kicker: 'subagents', tone: 'plain', info: 'A test writer and a bug tracker. Closer to a small team running a project than one agent working alone.' },
  ],
  edges: [
    { from: 'goal', to: 'orch' },
    { from: 'orch', to: 'research' },
    { from: 'orch', to: 'engineering' },
    { from: 'orch', to: 'qa' },
    { from: 'research', to: 'web' },
    { from: 'engineering', to: 'code' },
    { from: 'qa', to: 'tests' },
  ],
  wide: {
    width: 960,
    height: 410,
    nodes: {
      goal: { x: 480, y: 40, w: 260, h: 52 },
      orch: { x: 480, y: 140, w: 210 },
      research: { x: 170, y: 250, w: 200 },
      engineering: { x: 480, y: 250, w: 200 },
      qa: { x: 790, y: 250, w: 200 },
      web: { x: 170, y: 365, w: 200 },
      code: { x: 480, y: 365, w: 200 },
      tests: { x: 790, y: 365, w: 200 },
    },
  },
  narrow: {
    width: 360,
    height: 450,
    nodes: {
      goal: { x: 180, y: 36, w: 300, h: 52 },
      orch: { x: 110, y: 130, w: 190 },
      research: { x: 85, y: 230, w: 140 },
      engineering: { x: 85, y: 320, w: 140 },
      qa: { x: 85, y: 410, w: 140 },
      web: { x: 270, y: 230, w: 160 },
      code: { x: 270, y: 320, w: 160 },
      tests: { x: 270, y: 410, w: 160 },
    },
    edges: {
      'orch>engineering': { fromSide: 'left', toSide: 'left', c1: [-2, 140], c2: [-2, 320] },
      'orch>qa': { fromSide: 'left', toSide: 'left', fromOffset: 0.3, c1: [-14, 160], c2: [-14, 410] },
    },
  },
};

const loopClosed: FlowDiagram = {
  id: 'loop-closed',
  title: 'Closed before open',
  caption: 'Start closed: a person designs the path and the loop runs on its own inside it. Open it up once the checks are strong.',
  nodes: [
    { id: 'goal', label: 'Clear goal', kicker: 'closed loop', tone: 'trigger', info: 'A person designs the path first: the goal, the steps and what counts as done.' },
    { id: 'step', label: 'Defined step', tone: 'action', info: 'The loop runs on its own, but only through the steps it was given.' },
    { id: 'evaluate', label: 'Evaluate', kicker: 'after each step', tone: 'logic', info: 'Every step is checked before the next one starts.' },
    { id: 'stop', label: 'Stop', kicker: 'goal reached', tone: 'success', info: 'A stop condition ends the loop once the goal is met.' },
    { id: 'handoff', label: 'Hand off', kicker: 'if stuck', tone: 'storage', info: 'When the loop gets stuck it hands the work to a person instead of retrying forever.' },
    { id: 'open', label: 'Open loop', kicker: 'later', tone: 'plain', info: 'A broad goal, and the agent finds its own path. Powerful, but it can try too many paths, burn tokens, drift from the goal and get hard to control.' },
  ],
  edges: [
    { from: 'goal', to: 'step' },
    { from: 'step', to: 'evaluate' },
    { from: 'evaluate', to: 'step' },
    { from: 'evaluate', to: 'stop' },
    { from: 'evaluate', to: 'handoff', dashed: true },
  ],
  wide: {
    width: 940,
    height: 330,
    nodes: {
      goal: { x: 100, y: 140, w: 160 },
      step: { x: 310, y: 140, w: 160 },
      evaluate: { x: 520, y: 140, w: 170 },
      stop: { x: 770, y: 80, w: 170 },
      handoff: { x: 770, y: 200, w: 170 },
      open: { x: 100, y: 285, w: 160 },
    },
    edges: { 'evaluate>step': { fromSide: 'top', toSide: 'top', c1: [520, 40], c2: [310, 40] } },
    notes: [
      { x: 415, y: 30, text: 'next step', anchor: 'middle' },
      { x: 200, y: 290, text: 'open loops come later, once the checks are strong' },
    ],
  },
  narrow: {
    width: 360,
    height: 510,
    nodes: {
      goal: { x: 180, y: 36, w: 220, h: 52 },
      step: { x: 180, y: 126, w: 220, h: 52 },
      evaluate: { x: 180, y: 216, w: 220, h: 52 },
      stop: { x: 92, y: 316, w: 160, h: 52 },
      handoff: { x: 270, y: 316, w: 160, h: 52 },
      open: { x: 180, y: 430, w: 220, h: 52 },
    },
    edges: { 'evaluate>step': { fromSide: 'right', toSide: 'right', c1: [345, 216], c2: [345, 126] } },
    notes: [{ x: 180, y: 488, text: 'later, once the checks are strong', anchor: 'middle' }],
  },
};

// ── Graph engineering ─────────────────────────────────────────────────────────

const graphMap: FlowDiagram = {
  id: 'graph-map',
  title: 'The graph',
  caption: 'Scope splits the request into lanes that run side by side. A gate checks the merged result and sends failures back to one lane, not to the start.',
  nodes: [
    { id: 'request', label: 'User request', tone: 'trigger', info: 'The job arrives. The graph decides which nodes it needs instead of feeding it all through one context window.' },
    { id: 'scope', label: 'Scope', tone: 'logic', shape: 'circle', info: 'Defines the question, the audience and what counts as done, then splits the job into independent lanes.' },
    { id: 'research', label: 'Research', kicker: 'lane', tone: 'data', info: 'A lane with its own context. It runs alongside the others because it does not need their output.' },
    { id: 'build', label: 'Build', kicker: 'lane', tone: 'action', info: 'A lane that builds, and takes in what Verify finds.' },
    { id: 'verify', label: 'Verify', kicker: 'lane', tone: 'storage', info: 'A lane that checks the work and feeds Build. Failed checks route back here, not to the start.' },
    { id: 'synth', label: 'Synthesize', tone: 'core', shape: 'circle', info: 'A join: worth waiting for only because it needs the complete set from every lane.' },
    { id: 'gate', label: 'Pass?', kicker: 'gate', tone: 'logic', shape: 'circle', info: 'The check that decides whether work moves on. Yes ships; no routes back for repair.' },
    { id: 'ship', label: 'Ship', tone: 'success', info: 'Only work that passed the gate reaches the end.' },
  ],
  edges: [
    { from: 'request', to: 'scope' },
    { from: 'scope', to: 'research' },
    { from: 'scope', to: 'build' },
    { from: 'scope', to: 'verify' },
    { from: 'research', to: 'synth' },
    { from: 'build', to: 'synth' },
    { from: 'verify', to: 'synth' },
    { from: 'verify', to: 'build' },
    { from: 'synth', to: 'gate' },
    { from: 'gate', to: 'ship' },
    { from: 'gate', to: 'verify' },
  ],
  wide: {
    width: 1000,
    height: 330,
    nodes: {
      request: { x: 80, y: 140, w: 140 },
      scope: { x: 245, y: 140, r: 48 },
      research: { x: 440, y: 50, w: 160 },
      build: { x: 440, y: 140, w: 160 },
      verify: { x: 440, y: 230, w: 160 },
      synth: { x: 630, y: 140, r: 62 },
      gate: { x: 780, y: 140, r: 42 },
      ship: { x: 935, y: 140, w: 110 },
    },
    edges: { 'gate>verify': { fromSide: 'bottom', toSide: 'bottom', c1: [780, 320], c2: [440, 320] } },
    notes: [
      { x: 851, y: 128, text: 'yes', anchor: 'middle' },
      { x: 618, y: 322, text: 'no → back to one lane', anchor: 'middle' },
    ],
  },
  narrow: {
    width: 360,
    height: 740,
    nodes: {
      request: { x: 200, y: 36, w: 180, h: 52 },
      scope: { x: 200, y: 135, r: 40 },
      research: { x: 200, y: 235, w: 160, h: 52 },
      build: { x: 200, y: 320, w: 160, h: 52 },
      verify: { x: 200, y: 405, w: 160, h: 52 },
      synth: { x: 200, y: 515, r: 46 },
      gate: { x: 200, y: 615, r: 36 },
      ship: { x: 200, y: 705, w: 160, h: 52 },
    },
    edges: {
      'scope>build': { fromSide: 'left', toSide: 'left', toOffset: -0.2, c1: [90, 150], c2: [90, 315] },
      'scope>verify': { fromSide: 'left', toSide: 'left', toOffset: -0.25, fromOffset: 0.3, c1: [60, 170], c2: [60, 398] },
      'research>synth': { fromSide: 'right', toSide: 'right', toOffset: -0.3, c1: [330, 235], c2: [330, 495] },
      'build>synth': { fromSide: 'right', toSide: 'right', fromOffset: 0.2, toOffset: 0.15, c1: [305, 330], c2: [300, 525] },
      'gate>verify': { fromSide: 'left', toSide: 'left', toOffset: 0.25, c1: [20, 615], c2: [20, 415] },
    },
    notes: [{ x: 230, y: 668, text: 'yes', anchor: 'start' }],
  },
};

const graphShapes: FlowDiagram = {
  id: 'graph-shapes',
  title: 'Four shapes',
  caption: 'You don’t need fifty patterns. Most production graphs combine these four.',
  nodes: [
    { id: 'c-a', label: 'A', tone: 'action', info: 'The chain, step 1. Use a chain only when every step really needs the previous output.' },
    { id: 'c-b', label: 'B', tone: 'action', info: 'The chain, step 2. It waits for A, which is right only if it reads A’s result.' },
    { id: 'c-c', label: 'C', tone: 'action', info: 'The chain, step 3. Simple and predictable, but often slower than it needs to be.' },
    { id: 'd-split', label: 'Split', tone: 'logic', info: 'The diamond splits one job into independent branches: the workhorse for research, code review and market scans.' },
    { id: 'd-b1', label: 'B1', tone: 'data', info: 'Branch 1 runs at the same time as its siblings.' },
    { id: 'd-b2', label: 'B2', tone: 'data', info: 'Branch 2. One failed branch should not sink the other branches.' },
    { id: 'd-b3', label: 'B3', tone: 'data', info: 'Branch 3. Parallel is not automatically fast: the topology decides where the system waits.' },
    { id: 'd-merge', label: 'Merge', tone: 'core', info: 'The join. Worth the wait only when the next step needs the complete set.' },
    { id: 'r-classify', label: 'Classify', tone: 'logic', info: 'The router. A model judges the task, but the graph fixes which routes that judgment may trigger.' },
    { id: 'r-quick', label: 'Quick path', tone: 'success', info: 'Small work stays on a short, cheap path.' },
    { id: 'r-full', label: 'Full audit', tone: 'storage', info: 'Risky work gets the deeper graph.' },
    { id: 'y-work', label: 'Work', tone: 'action', info: 'The controlled cycle repeats only when evidence says the result is incomplete.' },
    { id: 'y-verify', label: 'Verify', tone: 'logic', info: 'Checks the work. A pass exits; a fail feeds back.' },
    { id: 'y-exit', label: 'Exit', tone: 'success', info: 'A completion test, a maximum number of rounds and a budget decide when the cycle stops.' },
    { id: 'y-feedback', label: 'Feedback', tone: 'trigger', info: 'What failed goes back to the work, with a record of every earlier attempt so dead ends are not retried.' },
  ],
  edges: [
    { from: 'c-a', to: 'c-b' },
    { from: 'c-b', to: 'c-c' },
    { from: 'd-split', to: 'd-b1' },
    { from: 'd-split', to: 'd-b2' },
    { from: 'd-split', to: 'd-b3' },
    { from: 'd-b1', to: 'd-merge' },
    { from: 'd-b2', to: 'd-merge' },
    { from: 'd-b3', to: 'd-merge' },
    { from: 'r-classify', to: 'r-quick' },
    { from: 'r-classify', to: 'r-full' },
    { from: 'y-work', to: 'y-verify' },
    { from: 'y-verify', to: 'y-exit' },
    { from: 'y-verify', to: 'y-feedback' },
    { from: 'y-feedback', to: 'y-work' },
  ],
  wide: {
    width: 1000,
    height: 440,
    nodes: {
      'c-a': { x: 80, y: 110, w: 90 },
      'c-b': { x: 230, y: 110, w: 90 },
      'c-c': { x: 380, y: 110, w: 90 },
      'd-split': { x: 590, y: 110, w: 100 },
      'd-b1': { x: 745, y: 50, w: 80, h: 44 },
      'd-b2': { x: 745, y: 110, w: 80, h: 44 },
      'd-b3': { x: 745, y: 170, w: 80, h: 44 },
      'd-merge': { x: 905, y: 110, w: 100 },
      'r-classify': { x: 110, y: 340, w: 130 },
      'r-quick': { x: 350, y: 290, w: 140 },
      'r-full': { x: 350, y: 390, w: 140 },
      'y-work': { x: 590, y: 310, w: 100 },
      'y-verify': { x: 750, y: 310, w: 110 },
      'y-exit': { x: 910, y: 310, w: 90 },
      'y-feedback': { x: 750, y: 400, w: 130, h: 48 },
    },
    edges: { 'y-feedback>y-work': { fromSide: 'left', toSide: 'bottom' } },
    notes: [
      { x: 20, y: 34, text: 'THE CHAIN', strong: true },
      { x: 530, y: 34, text: 'THE DIAMOND', strong: true },
      { x: 20, y: 250, text: 'THE ROUTER', strong: true },
      { x: 530, y: 250, text: 'THE CONTROLLED CYCLE', strong: true },
    ],
  },
  narrow: {
    width: 360,
    height: 680,
    nodes: {
      'c-a': { x: 60, y: 70, w: 90, h: 48 },
      'c-b': { x: 180, y: 70, w: 90, h: 48 },
      'c-c': { x: 300, y: 70, w: 90, h: 48 },
      'd-split': { x: 55, y: 215, w: 90, h: 48 },
      'd-b1': { x: 180, y: 165, w: 76, h: 40 },
      'd-b2': { x: 180, y: 215, w: 76, h: 40 },
      'd-b3': { x: 180, y: 265, w: 76, h: 40 },
      'd-merge': { x: 305, y: 215, w: 90, h: 48 },
      'r-classify': { x: 75, y: 400, w: 120, h: 48 },
      'r-quick': { x: 265, y: 360, w: 150, h: 48 },
      'r-full': { x: 265, y: 440, w: 150, h: 48 },
      'y-work': { x: 60, y: 560, w: 100, h: 48 },
      'y-verify': { x: 190, y: 560, w: 100, h: 48 },
      'y-exit': { x: 310, y: 560, w: 80, h: 48 },
      'y-feedback': { x: 190, y: 640, w: 120, h: 44 },
    },
    edges: { 'y-feedback>y-work': { fromSide: 'left', toSide: 'bottom' } },
    notes: [
      { x: 12, y: 24, text: 'THE CHAIN', strong: true },
      { x: 12, y: 136, text: 'THE DIAMOND', strong: true },
      { x: 12, y: 326, text: 'THE ROUTER', strong: true },
      { x: 12, y: 506, text: 'THE CONTROLLED CYCLE', strong: true },
    ],
  },
};

const FAILURE_POLICIES = ['retry', 'fallback', 'skip', 'repair', 'escalate', 'stop'] as const;

const graphFailure: FlowDiagram = {
  id: 'graph-failure',
  title: 'Failure stays local',
  caption: 'Every node gets a policy for when it fails, so one broken step doesn’t freeze the whole graph.',
  nodes: [
    { id: 'fail', label: 'A node fails', tone: 'core', info: 'In a chain one broken step can freeze everything. In a graph the failure stays inside the smallest boundary: checkpoint after expensive nodes and make writes idempotent, so a retry never repeats a side effect.' },
    { id: 'retry', label: 'Retry', kicker: 'transient error', tone: 'action', info: 'A tool or network call failed for a passing reason: try it again.' },
    { id: 'fallback', label: 'Fallback', kicker: 'source unavailable', tone: 'data', info: 'The preferred model or source is unavailable: use the next one.' },
    { id: 'skip', label: 'Skip', kicker: 'optional branch', tone: 'plain', info: 'An optional branch failed: carry on without it.' },
    { id: 'repair', label: 'Repair', kicker: 'failed validation', tone: 'logic', info: 'The output failed its checks: send only that part back to be fixed.' },
    { id: 'escalate', label: 'Escalate', kicker: 'risk too high', tone: 'storage', info: 'Risk or uncertainty crossed a threshold: hand it to a person.' },
    { id: 'stop', label: 'Stop', kicker: 'hard boundary', tone: 'trigger', info: 'A budget, safety or permission limit was reached: halt.' },
  ],
  edges: FAILURE_POLICIES.map((p) => ({ from: 'fail', to: p })),
  wide: {
    width: 860,
    height: 380,
    nodes: {
      fail: { x: 130, y: 190, w: 180 },
      ...Object.fromEntries(FAILURE_POLICIES.map((p, i) => [p, { x: 650, y: 35 + i * 62, w: 240, h: 50 }])),
    },
    edges: Object.fromEntries(FAILURE_POLICIES.map((p) => [`fail>${p}`, { fromSide: 'right', toSide: 'left' }])),
  },
  narrow: {
    width: 360,
    height: 470,
    nodes: {
      fail: { x: 180, y: 32, w: 200, h: 48 },
      ...Object.fromEntries(FAILURE_POLICIES.map((p, i) => [p, { x: 225, y: 110 + i * 70, w: 220, h: 50 }])),
    },
    edges: Object.fromEntries(
      FAILURE_POLICIES.map((p, i) => [`fail>${p}`, { fromSide: 'left', toSide: 'left', fromOffset: -0.2, c1: [40 - i * 4, 40], c2: [40 - i * 4, 110 + i * 70] }]),
    ),
  },
};

const LADDER = [
  ['prompt', 'Prompt', 'message', 'Prompt engineering improves the instruction.'],
  ['context', 'Context', 'memory', 'Context engineering controls what the model sees.'],
  ['harness', 'Harness', 'machine', 'Harness engineering builds the environment around the model.'],
  ['loop', 'Loop', 'run', 'Loop engineering makes one unit of work improve through feedback.'],
  ['graph', 'Graph', 'coordination', 'Graph engineering coordinates the entire job.'],
] as const;
const LADDER_TONES: FlowTone[] = ['plain', 'data', 'logic', 'action', 'core'];

const graphLadder: FlowDiagram = {
  id: 'graph-ladder',
  title: 'The real shift',
  caption: 'Each discipline wraps the one before it. The model is only one node; the product is the system around it.',
  nodes: LADDER.map(([id, label, kicker, info], i) => ({ id, label, kicker, info, tone: LADDER_TONES[i] })),
  edges: LADDER.slice(1).map(([id], i) => ({ from: LADDER[i]![0], to: id })),
  wide: {
    width: 1000,
    height: 170,
    nodes: Object.fromEntries(LADDER.map(([id], i) => [id, { x: 95 + i * 202, y: 85, w: 160 }])),
  },
  narrow: {
    width: 360,
    height: 430,
    nodes: Object.fromEntries(LADDER.map(([id], i) => [id, { x: 180, y: 40 + i * 87, w: 220, h: 54 }])),
  },
};

// ── Harness engineering ───────────────────────────────────────────────────────

const harnessModel: FlowDiagram = {
  id: 'harness-model',
  title: 'Model vs harness',
  caption: 'The model is one box. The harness is the rest of the diagram: everything that stays if you switch models tomorrow.',
  nodes: [
    { id: 'contract', label: 'Contract', kicker: 'what done means', tone: 'trigger', info: 'The task as an object, not a chat request: goal, output, scope, what to never touch, and done_when, the most important line in the harness.' },
    { id: 'map', label: 'Map', kicker: 'where to look', tone: 'data', info: 'A short root file such as AGENTS.md that points to the details. Rules live next to the code they govern and get read when the task reaches them.' },
    { id: 'state', label: 'State', kicker: 'how it continues', tone: 'storage', info: 'Progress in files and commits, outside the context window, so the next session inherits the work and not a memory of a chat about it.' },
    { id: 'model', label: 'Model', kicker: 'reasons', tone: 'core', shape: 'circle', info: 'Proposes the next action. Swap it for a newer one tomorrow and everything else on this diagram stays.' },
    { id: 'walls', label: 'Walls', kicker: 'keep damage small', tone: 'plain', info: 'Permissions, not prose: an isolated workspace, write access only where the task lives, an allow-list of commands, and a human on anything irreversible.' },
    { id: 'tools', label: 'Tools', kicker: 'how it acts', tone: 'action', info: 'Each with one job, small output, loud failure and clear limits.' },
    { id: 'sensors', label: 'Sensors', kicker: 'wrong out loud', tone: 'logic', info: 'Tests, type checks, contract tests, screenshots, row counts: evidence that could have come back red.' },
    { id: 'exits', label: 'Exits', kicker: 'when to stop', tone: 'logic', info: 'Green: next. The same error twice, or the budget spent: stop, write it down, escalate. The harness decides whether another attempt is allowed.' },
    { id: 'traces', label: 'Traces', kicker: 'the next fix', tone: 'success', info: 'A record of what happened, so every failure changes a contract, a tool, a check or a permission.' },
  ],
  edges: [
    { from: 'contract', to: 'model' },
    { from: 'map', to: 'model' },
    { from: 'state', to: 'model' },
    { from: 'model', to: 'tools' },
    { from: 'walls', to: 'tools', dashed: true },
    { from: 'tools', to: 'sensors' },
    { from: 'sensors', to: 'exits' },
    { from: 'exits', to: 'state' },
    { from: 'exits', to: 'traces' },
    { from: 'traces', to: 'contract', dashed: true },
  ],
  wide: {
    width: 1000,
    height: 440,
    nodes: {
      contract: { x: 150, y: 70, w: 200 },
      map: { x: 150, y: 200, w: 200 },
      state: { x: 150, y: 330, w: 200 },
      model: { x: 470, y: 200, r: 66 },
      walls: { x: 790, y: 50, w: 200 },
      tools: { x: 790, y: 150, w: 200 },
      sensors: { x: 790, y: 250, w: 200 },
      exits: { x: 790, y: 350, w: 200 },
      traces: { x: 470, y: 400, w: 200 },
    },
    edges: {
      'model>tools': { fromSide: 'right', toSide: 'left' },
      'walls>tools': { fromSide: 'bottom', toSide: 'top' },
      'tools>sensors': { fromSide: 'bottom', toSide: 'top' },
      'sensors>exits': { fromSide: 'bottom', toSide: 'top' },
      'exits>state': { fromSide: 'left', toSide: 'right', c1: [560, 300], c2: [380, 330] },
      'exits>traces': { fromSide: 'bottom', toSide: 'right', c1: [790, 400], c2: [700, 400] },
      'traces>contract': { fromSide: 'left', toSide: 'left', c1: [20, 430], c2: [20, 70] },
    },
    notes: [{ x: 470, y: 300, text: 'swap me: the rest stays', anchor: 'middle' }],
  },
  narrow: {
    width: 360,
    height: 640,
    nodes: {
      contract: { x: 95, y: 36, w: 170, h: 52 },
      state: { x: 272, y: 36, w: 160, h: 52 },
      map: { x: 80, y: 160, w: 140, h: 52 },
      model: { x: 262, y: 160, r: 50 },
      walls: { x: 80, y: 290, w: 140, h: 52 },
      tools: { x: 262, y: 290, w: 150, h: 52 },
      sensors: { x: 262, y: 390, w: 150, h: 52 },
      exits: { x: 262, y: 490, w: 150, h: 52 },
      traces: { x: 95, y: 590, w: 150, h: 52 },
    },
    edges: {
      'contract>model': { fromSide: 'bottom', toSide: 'left', c1: [95, 120], c2: [170, 160] },
      'map>model': { fromSide: 'right', toSide: 'left' },
      'state>model': { fromSide: 'bottom', toSide: 'top' },
      'model>tools': { fromSide: 'bottom', toSide: 'top' },
      'walls>tools': { fromSide: 'right', toSide: 'left' },
      'tools>sensors': { fromSide: 'bottom', toSide: 'top' },
      'sensors>exits': { fromSide: 'bottom', toSide: 'top' },
      'exits>state': { fromSide: 'right', toSide: 'right', c1: [358, 490], c2: [358, 36] },
      'exits>traces': { fromSide: 'bottom', toSide: 'right' },
      'traces>contract': { fromSide: 'left', toSide: 'left', c1: [2, 590], c2: [2, 36] },
    },
  },
};

const harnessRuns: SplitDiagram = {
  id: 'harness-runs',
  kind: 'split',
  title: 'One task, two runs',
  caption: 'Same weights, same prompt word for word. The model did not change; the harness did, and it decided the outcome.',
  given: { kicker: 'the ticket', text: 'Migrate 40 endpoints from API v1 to API v2. Overnight. Nobody watching.' },
  nodes: [
    { id: 'a-chat', label: 'Reads the repo, migrates cleanly', kicker: 'start', tone: 'plain', info: 'The model sits in a chat window with shell access. The first endpoints go well.' },
    { id: 'a-full', label: 'Context fills at endpoint 12', kicker: 'compacted', tone: 'plain', info: 'Diffs and test output fill the window and it gets compacted. It forgets which endpoints are done and which naming rule it chose.' },
    { id: 'a-redo', label: 'Starts endpoint 9 again', kicker: 'drift', tone: 'plain', info: 'It redoes endpoint 9 with a different naming rule. At 4 a.m. it reports: all 40 endpoints migrated successfully.' },
    { id: 'a-out', label: '11 of 40', kicker: 'reality', tone: 'plain', info: 'Two naming schemes, and the tests never ran.' },
    { id: 'b-contract', label: 'The task arrives as a contract', kicker: 'start', tone: 'trigger', info: 'Goal, output, scope, what to never touch, and what done means, written before any work starts.' },
    { id: 'b-file', label: 'Progress lives in a file', kicker: 'state', tone: 'storage', info: 'Not in the conversation, so compaction cannot take it away.' },
    { id: 'b-tests', label: 'Each endpoint goes red to green', kicker: 'sensors', tone: 'logic', info: 'Every endpoint has a test that must fail before the change and pass after it.' },
    { id: 'b-walls', label: 'Retries capped, db config read-only', kicker: 'exits and walls', tone: 'action', info: 'The loop cannot run forever, and the database config cannot be “fixed” to make a test pass.' },
    { id: 'b-out', label: '39 of 40 green', kicker: 'reality', tone: 'success', info: 'One endpoint escalated to a human, with a clear reason.' },
  ],
  lanes: [
    { title: 'Run A', sub: 'the model in a chat window, with shell access', tone: 'plain', steps: ['a-chat', 'a-full', 'a-redo'], outcome: 'a-out' },
    { title: 'Run B', sub: 'the same model, inside a harness', tone: 'success', steps: ['b-contract', 'b-file', 'b-tests', 'b-walls'], outcome: 'b-out' },
  ],
};

const harnessFailures: MatrixDiagram = {
  id: 'harness-failures',
  kind: 'matrix',
  title: 'Seven failures, seven fixes',
  caption: 'Each failure sounds like the model is not good enough. Each one is a missing part of the harness, with a fix you can ship this week.',
  columns: ['Symptom', 'You blame', 'Actually missing'],
  nodes: [
    { id: 'contract', label: 'Write a contract', kicker: '1', tone: 'trigger', info: 'A chat request is soft, so the model fills every gap with a guess. Write goal, output, scope, never and done_when first. If you cannot write done_when, the agent cannot finish; it can only stop.' },
    { id: 'map', label: 'Give it a map', kicker: '2', tone: 'data', info: 'A table of contents, not the book: a short root file with pointers to architecture, API rules, testing and what never to touch. A rule it finds when it needs it wins.' },
    { id: 'tools', label: 'Narrow the tools', kicker: '3', tone: 'action', info: 'One job, small output, loud failure, clear limits. A tool that fails silently teaches the model that nothing went wrong.' },
    { id: 'state', label: 'Move state into files', kicker: '4', tone: 'storage', info: 'Compaction keeps the plot and drops the details. PROGRESS.md holds what is done, current, decided, tried and blocked, with a commit per finished step. If it is not in a file, it did not happen.' },
    { id: 'sensors', label: 'Add sensors', kicker: '5', tone: 'logic', info: 'The model reports the only evidence it has: its own impression. Give it tests, type checks, contract tests, screenshots and row counts, and ask of each: could it have come back red?' },
    { id: 'exits', label: 'Add exits', kicker: '6', tone: 'logic', info: 'Green: next. The same error twice: stop, write it to PROGRESS.md, escalate. Budget spent: stop, escalate. The agent is missing a fact, not a try.' },
    { id: 'walls', label: 'Build walls', kicker: '7', tone: 'plain', info: 'Rules in a prompt bend under pressure; permissions do not. An isolated worktree, write access only where the task lives, allowed commands, staging-only network, and a human on anything irreversible.' },
  ],
  rows: [
    { node: 'contract', cells: ['Solves a different task', 'It ignores instructions'] },
    { node: 'map', cells: ['Ignores the project rules', 'It doesn’t get the codebase'] },
    { node: 'tools', cells: ['Picks the wrong tool', 'Bad reasoning'] },
    { node: 'state', cells: ['Forgets what it decided', 'It’s inconsistent'] },
    { node: 'sensors', cells: ['Says “done” when it isn’t', 'It lies'] },
    { node: 'exits', cells: ['Retries the same fix forever', 'It’s stuck'] },
    { node: 'walls', cells: ['Touches what it shouldn’t', 'It’s reckless'] },
  ],
};

const harnessProse: MatrixDiagram = {
  id: 'harness-prose',
  kind: 'matrix',
  title: 'Instructions into infrastructure',
  caption: 'Each failure started as a sentence in a prompt. Each fix turned that sentence into something mechanical. Keep the sentence: it still tells the agent why.',
  columns: ['Prose', 'Infrastructure'],
  nodes: [
    { id: 'scope', label: 'A contract with a scope field', tone: 'trigger', info: 'The paths it may change are written down before the run, not hoped for during it.' },
    { id: 'rules', label: 'Lint fails on the old error format', tone: 'data', info: 'The rule is checked by a tool, so breaking it shows up as a red run.' },
    { id: 'remember', label: 'PROGRESS.md and commits', tone: 'storage', info: 'Decisions live in a file and in git, where compaction cannot reach them.' },
    { id: 'works', label: 'A test must go red, then green', tone: 'logic', info: 'Evidence that could have said no: it fails before the change and passes after it.' },
    { id: 'loop', label: 'A retry cap and a budget', tone: 'action', info: '“Keep going until it works” is a cost leak with good intentions. The cap ends it.' },
    { id: 'config', label: 'No write permission', tone: 'plain', info: 'A merge that is impossible without a green run is a fact the model cannot forget.' },
  ],
  rows: [
    { node: 'scope', cells: ['“Stay in scope”'] },
    { node: 'rules', cells: ['“Follow the API rules”'] },
    { node: 'remember', cells: ['“Remember what you decided”'] },
    { node: 'works', cells: ['“Make sure it works”'] },
    { node: 'loop', cells: ['“Don’t loop forever”'] },
    { node: 'config', cells: ['“Don’t touch the config”'] },
  ],
};

const harnessTriage: FlowDiagram = {
  id: 'harness-triage',
  title: 'Model failure or harness failure?',
  caption: 'Before you swap the model, ask three questions about the failed run. A no to any of them is a harness bug.',
  nodes: [
    { id: 'run', label: 'A failed run', tone: 'trigger', info: 'Sometimes it really is the model. Know which failure you have before you spend a week on the wrong fix.' },
    { id: 'see', label: 'Could it see it?', kicker: '1 · information', tone: 'logic', info: 'Did the information it needed exist in its context or its files?' },
    { id: 'do', label: 'Could it do it?', kicker: '2 · action', tone: 'logic', info: 'Did it have a tool for the action, with permission to use it?' },
    { id: 'tell', label: 'Could it tell?', kicker: '3 · evidence', tone: 'logic', info: 'Was there a check that would have shown it was wrong?' },
    { id: 'fix-see', label: 'Contract, map, state', kicker: 'no: harness bug', tone: 'action', info: 'A smarter model in the same blind spot is still blind. Give it what done means, where to look and what came before.' },
    { id: 'fix-do', label: 'Tools, walls', kicker: 'no: harness bug', tone: 'action', info: 'Give it a tool with one job for the action, and the permission to use it, no wider.' },
    { id: 'fix-tell', label: 'Sensors, exits', kicker: 'no: harness bug', tone: 'action', info: 'Add a check that could come back red, and a rule for when to stop and escalate.' },
    { id: 'model', label: 'Suspect the model', kicker: 'all three yes', tone: 'core', info: 'Only when all three are yes, and it still fails the same way, start suspecting the model.' },
    { id: 'human', label: 'The human test', kicker: 'same files, same tools', tone: 'plain', related: ['model'], info: 'Give a competent engineer exactly what the agent had and nothing else. If they would fail too, it was never a model problem.' },
  ],
  edges: [
    { from: 'run', to: 'see' },
    { from: 'see', to: 'do' },
    { from: 'do', to: 'tell' },
    { from: 'tell', to: 'model' },
    { from: 'see', to: 'fix-see' },
    { from: 'do', to: 'fix-do' },
    { from: 'tell', to: 'fix-tell' },
    { from: 'human', to: 'model', dashed: true },
  ],
  wide: {
    width: 1160,
    height: 300,
    nodes: {
      run: { x: 75, y: 80, w: 130 },
      see: { x: 290, y: 80, w: 200 },
      do: { x: 540, y: 80, w: 200 },
      tell: { x: 790, y: 80, w: 200 },
      model: { x: 1045, y: 80, w: 210 },
      'fix-see': { x: 290, y: 240, w: 220 },
      'fix-do': { x: 540, y: 240, w: 200 },
      'fix-tell': { x: 790, y: 240, w: 200 },
      human: { x: 1045, y: 240, w: 210 },
    },
    notes: [
      { x: 415, y: 64, text: 'yes', anchor: 'middle' },
      { x: 665, y: 64, text: 'yes', anchor: 'middle' },
      { x: 915, y: 64, text: 'yes', anchor: 'middle' },
      { x: 302, y: 165, text: 'no' },
      { x: 552, y: 165, text: 'no' },
      { x: 802, y: 165, text: 'no' },
    ],
  },
  narrow: {
    width: 390,
    height: 560,
    nodes: {
      run: { x: 85, y: 36, w: 150, h: 52 },
      see: { x: 85, y: 140, w: 150, h: 56 },
      do: { x: 85, y: 250, w: 150, h: 56 },
      tell: { x: 85, y: 360, w: 150, h: 56 },
      model: { x: 85, y: 500, w: 160, h: 56 },
      'fix-see': { x: 287, y: 140, w: 200, h: 56 },
      'fix-do': { x: 287, y: 250, w: 200, h: 56 },
      'fix-tell': { x: 287, y: 360, w: 200, h: 56 },
      human: { x: 287, y: 500, w: 200, h: 56 },
    },
    edges: {
      'run>see': { fromSide: 'bottom', toSide: 'top' },
      'see>do': { fromSide: 'bottom', toSide: 'top' },
      'do>tell': { fromSide: 'bottom', toSide: 'top' },
      'tell>model': { fromSide: 'bottom', toSide: 'top' },
      'see>fix-see': { fromSide: 'right', toSide: 'left' },
      'do>fix-do': { fromSide: 'right', toSide: 'left' },
      'tell>fix-tell': { fromSide: 'right', toSide: 'left' },
      'human>model': { fromSide: 'left', toSide: 'right' },
    },
  },
};

const harnessLadder: LadderDiagram = {
  id: 'harness-ladder',
  kind: 'ladder',
  title: 'Build it in order',
  caption: 'You do not need all of it on day one. Every part of a harness should be paid for by a failure you actually had.',
  nodes: [
    { id: 'h0', label: 'Prompt', kicker: 'H0', tone: 'plain', info: 'Breaks: it does a different job, and says done.' },
    { id: 'h1', label: 'Contract + map', kicker: 'H1', tone: 'trigger', info: 'Breaks: it knows the job, but cannot act.' },
    { id: 'h2', label: 'Tools', kicker: 'H2', tone: 'action', info: 'Breaks: it acts, then forgets.' },
    { id: 'h3', label: 'State', kicker: 'H3', tone: 'storage', info: 'Breaks: it remembers, but cannot verify.' },
    { id: 'h4', label: 'Sensors + exits', kicker: 'H4', tone: 'logic', info: 'Breaks: it is right, until it touches prod.' },
    { id: 'h5', label: 'Walls + gates', kicker: 'H5', tone: 'data', info: 'Breaks: it is safe, but cannot explain itself.' },
    { id: 'h6', label: 'Traces', kicker: 'H6', tone: 'success', info: 'The result: every failure becomes a fix.' },
  ],
  steps: [
    { node: 'h0', note: 'does a different job, says done' },
    { node: 'h1', note: 'knows the job, cannot act' },
    { node: 'h2', note: 'acts, then forgets' },
    { node: 'h3', note: 'remembers, cannot verify' },
    { node: 'h4', note: 'right, until it touches prod' },
    { node: 'h5', note: 'safe, but cannot explain itself' },
    { node: 'h6', note: 'every failure becomes a fix' },
  ],
  bands: [
    { label: 'A one-off question', from: 'h0', to: 'h0' },
    { label: 'A 20-minute task in your own repo', from: 'h1', to: 'h3' },
    { label: 'An overnight run with write access and a PR', from: 'h0', to: 'h6' },
  ],
};

// ── Workflow automation ───────────────────────────────────────────────────────
// The owner's own offering, not a summary of a source: copy uses only what he has said he offers
// (analyse workflows and processes, implement a custom solution to streamline aspects of them,
// and combine those into custom automation workflows). No clients, tools, numbers or results.

const ASPECTS = [
  ['aspect-1', 'aspect 1', 'action', 'A custom solution, implemented to streamline one aspect of the process.'],
  ['aspect-2', 'aspect 2', 'data', 'Another aspect, another custom solution: built for that part of the process alone.'],
  ['aspect-3', 'aspect 3', 'storage', 'Each solution covers its own part of the process, ready to be combined with the others.'],
] as const;

const autoOverview: FlowDiagram = {
  id: 'automation-overview',
  title: 'From process to automation',
  caption: 'Analyse the process, streamline each aspect worth it with a custom solution, then combine those solutions into one automation workflow.',
  nodes: [
    { id: 'process', label: 'Your process', kicker: 'as it runs today', tone: 'trigger', info: 'The workflow or process as it runs today: its steps, in order, and what each one hands to the next.' },
    { id: 'analyse', label: 'Analyse', tone: 'logic', shape: 'circle', info: 'Analyse the workflow and process to find the aspects of it worth streamlining.' },
    ...ASPECTS.map(([id, kicker, tone, info]) => ({ id, label: 'Custom solution', kicker, tone, info })),
    { id: 'combine', label: 'Combine', tone: 'core', shape: 'circle', info: 'Combine the custom solutions, so they work as one workflow instead of separate pieces.' },
    { id: 'automation', label: 'Automation workflow', kicker: 'custom', tone: 'success', info: 'The result: a custom automation workflow, built around your own process.' },
  ],
  edges: [
    { from: 'process', to: 'analyse' },
    ...ASPECTS.map(([id]) => ({ from: 'analyse', to: id })),
    ...ASPECTS.map(([id]) => ({ from: id, to: 'combine' })),
    { from: 'combine', to: 'automation' },
  ],
  wide: {
    width: 1000,
    height: 320,
    nodes: {
      process: { x: 90, y: 140, w: 160 },
      analyse: { x: 262, y: 140, r: 52 },
      ...Object.fromEntries(ASPECTS.map(([id], i) => [id, { x: 480, y: 45 + i * 95, w: 190 }])),
      combine: { x: 700, y: 140, r: 58 },
      automation: { x: 892, y: 140, w: 200 },
    },
    edges: {
      'analyse>aspect-1': { toSide: 'left' },
      'analyse>aspect-3': { toSide: 'left' },
      'aspect-1>combine': { fromSide: 'right' },
      'aspect-3>combine': { fromSide: 'right' },
    },
    notes: [
      { x: 262, y: 306, text: '1 · ANALYSE', anchor: 'middle', strong: true },
      { x: 480, y: 306, text: '2 · STREAMLINE', anchor: 'middle', strong: true },
      { x: 700, y: 306, text: '3 · COMBINE', anchor: 'middle', strong: true },
    ],
  },
  narrow: {
    width: 360,
    height: 660,
    nodes: {
      process: { x: 200, y: 36, w: 200, h: 52 },
      analyse: { x: 200, y: 135, r: 40 },
      ...Object.fromEntries(ASPECTS.map(([id], i) => [id, { x: 200, y: 235 + i * 85, w: 170, h: 52 }])),
      combine: { x: 200, y: 515, r: 46 },
      automation: { x: 200, y: 615, w: 200, h: 52 },
    },
    edges: {
      'analyse>aspect-2': { fromSide: 'left', toSide: 'left', fromOffset: 0.3, toOffset: -0.2, c1: [90, 170], c2: [90, 315] },
      'analyse>aspect-3': { fromSide: 'left', toSide: 'left', toOffset: -0.25, c1: [55, 135], c2: [55, 398] },
      'aspect-1>combine': { fromSide: 'right', toSide: 'right', toOffset: 0.3, c1: [335, 235], c2: [335, 535] },
      'aspect-2>combine': { fromSide: 'right', toSide: 'right', fromOffset: 0.2, toOffset: -0.25, c1: [305, 330], c2: [300, 500] },
    },
  },
};

const autoAnalyse: FlowDiagram = {
  id: 'automation-analyse',
  title: 'Find what to streamline',
  caption: 'Map the process first, then weigh each aspect of it. The ones worth streamlining get a custom solution; the rest stay as they are.',
  nodes: [
    { id: 'map', label: 'Map the process', kicker: '1 · map', tone: 'trigger', info: 'Start with how the workflow runs today: each step, in order, and what it hands to the next.' },
    { id: 'find', label: 'Find the bottlenecks', kicker: '2 · look', tone: 'data', info: 'Look for the aspects that hold the process up, or that are done by hand again and again.' },
    { id: 'gate', label: 'Worth it?', tone: 'logic', shape: 'circle', info: 'Not every aspect is worth streamlining. Each one is weighed on its own.' },
    { id: 'streamline', label: 'Custom solution', kicker: 'yes · streamline', tone: 'success', info: 'Worth it: implement a custom solution for this aspect of the process.' },
    { id: 'keep', label: 'Keep as is', kicker: 'no · leave it', tone: 'plain', info: 'Not worth it: this part of the process stays as it is.' },
  ],
  edges: [
    { from: 'map', to: 'find' },
    { from: 'find', to: 'gate' },
    { from: 'gate', to: 'streamline' },
    { from: 'gate', to: 'keep', dashed: true },
    { from: 'streamline', to: 'find', dashed: true },
    { from: 'keep', to: 'find', dashed: true },
  ],
  wide: {
    width: 1000,
    height: 320,
    nodes: {
      map: { x: 110, y: 160, w: 190 },
      find: { x: 350, y: 160, w: 220 },
      gate: { x: 570, y: 160, r: 56 },
      streamline: { x: 860, y: 90, w: 220 },
      keep: { x: 860, y: 230, w: 220 },
    },
    edges: {
      'gate>streamline': { toSide: 'left' },
      'gate>keep': { toSide: 'left' },
      'streamline>find': { fromSide: 'top', toSide: 'top', c1: [860, 10], c2: [350, 10] },
      'keep>find': { fromSide: 'bottom', toSide: 'bottom', c1: [860, 315], c2: [350, 315] },
    },
    notes: [
      { x: 605, y: 54, text: 'next aspect', anchor: 'middle' },
      { x: 636, y: 112, text: 'yes', anchor: 'middle' },
      { x: 636, y: 222, text: 'no', anchor: 'middle' },
    ],
  },
  narrow: {
    width: 360,
    height: 400,
    nodes: {
      map: { x: 180, y: 36, w: 200, h: 52 },
      find: { x: 180, y: 122, w: 220, h: 52 },
      gate: { x: 100, y: 236, r: 54 },
      keep: { x: 272, y: 236, w: 150, h: 52 },
      streamline: { x: 100, y: 354, w: 180, h: 52 },
    },
    edges: {
      'streamline>find': { fromSide: 'left', toSide: 'left', c1: [-4, 354], c2: [-4, 122] },
      'keep>find': { fromSide: 'top', toSide: 'right', c1: [272, 150], c2: [320, 122] },
    },
    notes: [
      { x: 112, y: 314, text: 'yes' },
      { x: 175, y: 224, text: 'no', anchor: 'middle' },
    ],
  },
};

const FLOW = [
  ['trigger', 'Trigger', 'start', 'trigger', 'Whatever starts the process today starts the automation workflow.'],
  ['solution-1', 'Solution 1', 'custom', 'action', 'The first custom solution, doing its aspect of the process.'],
  ['kept', 'Kept step', 'as it was', 'plain', 'A step that was not worth streamlining keeps its place in the workflow.'],
  ['solution-2', 'Solution 2', 'custom', 'data', 'The second custom solution picks up where the step before it left off.'],
  ['solution-3', 'Solution 3', 'custom', 'storage', 'The third custom solution, combined with the others into one flow.'],
  ['result', 'Result', 'done', 'success', 'The outcome of the process, now reached through one custom automation workflow.'],
] as const;

const autoCombined: FlowDiagram = {
  id: 'automation-combined',
  title: 'One automation workflow',
  caption: 'The custom solutions, combined into one custom automation workflow. Parts that were not worth streamlining keep their place in it.',
  nodes: FLOW.map(([id, label, kicker, tone, info]) => ({ id, label, kicker, tone, info })),
  edges: FLOW.slice(1).map(([id], i) => ({ from: FLOW[i]![0], to: id })),
  wide: {
    width: 1000,
    height: 190,
    nodes: Object.fromEntries(FLOW.map(([id], i) => [id, { x: 90 + i * 164, y: 110, w: 142, h: 62 }])),
    notes: [{ x: 500, y: 34, text: 'ONE CUSTOM AUTOMATION WORKFLOW', anchor: 'middle', strong: true }],
  },
  narrow: {
    width: 360,
    height: 540,
    nodes: Object.fromEntries(FLOW.map(([id], i) => [id, { x: 180, y: 70 + i * 88, w: 200, h: 56 }])),
    notes: [{ x: 180, y: 20, text: 'ONE CUSTOM AUTOMATION WORKFLOW', anchor: 'middle', strong: true }],
  },
};

// ── Agent orchestration (the owner's own skills) ─────────────────────────────

const agentsHierarchy: FlowDiagram = {
  id: 'agents-hierarchy',
  title: 'One entry point, two modes, one core',
  caption: 'Ask for several agents at once. /midnite-agents asks which mode, runs that mode’s questions, and both modes run on the same core.',
  nodes: [
    { id: 'ask', label: 'Several agents', kicker: 'you ask', tone: 'trigger', info: 'You want several agents working at once, and say “agents”, “fleet” or “swarm”.' },
    { id: 'agents', label: '/midnite-agents', kicker: 'entry point', tone: 'logic', info: 'The one entry point. An option sheet asks Fleet (the default) or Swarm, then runs that mode’s questions as option sheets, as many pages as it takes, then the shared run settings.' },
    { id: 'fleet', label: '/midnite-fleet', kicker: 'fleet · default', tone: 'action', info: 'Many agents on separate tasks: each takes one phase or task end to end, in its own worktree, to its own merged PR.' },
    { id: 'swarm', label: '/midnite-swarm', kicker: 'swarm · one problem', tone: 'data', info: 'Many agents on one problem: one agent per stage, from research to report, each handing its work to the next through a shared board.' },
    { id: 'orchestrate', label: '/midnite-orchestrate', kicker: 'shared core', tone: 'storage', info: 'The core both modes call: run settings, the shared board, the subagent cap, launching, the recurring sitrep, context rotation, unsticking stalled agents and wrap-up.' },
    { id: 'sitrep', label: 'First sitrep', kicker: 'on launch', tone: 'success', info: 'On submit the first wave launches within the cap and the first status table goes up: one row per task or stage, queued ones included.' },
  ],
  edges: [
    { from: 'ask', to: 'agents' },
    { from: 'agents', to: 'fleet' },
    { from: 'agents', to: 'swarm' },
    { from: 'fleet', to: 'orchestrate' },
    { from: 'swarm', to: 'orchestrate' },
    { from: 'orchestrate', to: 'sitrep' },
  ],
  wide: {
    width: 1120,
    height: 310,
    nodes: {
      ask: { x: 90, y: 140, w: 160 },
      agents: { x: 300, y: 140, w: 180 },
      fleet: { x: 535, y: 70, w: 190 },
      swarm: { x: 535, y: 210, w: 190 },
      orchestrate: { x: 790, y: 140, w: 220 },
      sitrep: { x: 1030, y: 140, w: 160 },
    },
    edges: {
      'agents>fleet': { toSide: 'left' },
      'agents>swarm': { toSide: 'left' },
      'fleet>orchestrate': { fromSide: 'right', toSide: 'left', toOffset: -0.25 },
      'swarm>orchestrate': { fromSide: 'right', toSide: 'left', toOffset: 0.25 },
    },
    notes: [
      { x: 300, y: 296, text: 'ENTRY', anchor: 'middle', strong: true },
      { x: 535, y: 296, text: 'MODE', anchor: 'middle', strong: true },
      { x: 790, y: 296, text: 'SHARED CORE', anchor: 'middle', strong: true },
    ],
  },
  narrow: {
    width: 360,
    height: 470,
    nodes: {
      ask: { x: 180, y: 36, w: 200, h: 52 },
      agents: { x: 180, y: 125, w: 200, h: 52 },
      fleet: { x: 92, y: 225, w: 165, h: 52 },
      swarm: { x: 268, y: 225, w: 165, h: 52 },
      orchestrate: { x: 180, y: 330, w: 230, h: 52 },
      sitrep: { x: 180, y: 430, w: 200, h: 52 },
    },
  },
};

const TASKS = [1, 2, 3].map((n) => `task-${n}`);

const agentsFleet: FlowDiagram = {
  id: 'agents-fleet',
  title: 'A fleet: separate tasks',
  caption: 'Pick the tasks and how much each takes on. Every task gets its own agent and worktree, and ends as its own merged PR.',
  nodes: [
    { id: 'pick', label: 'Pick tasks', kicker: 'checkboxes', tone: 'trigger', info: 'Unblocked phases from the task index, with anything already in flight left out, as checkboxes: 16 a page, as many pages as it takes. An ad hoc task goes in as “Other”.' },
    { id: 'size', label: 'Size per task', kicker: 'one question', tone: 'logic', info: 'How much each task takes on: a theme or two (the fastest), up to a size cap, or every open, unblocked theme.' },
    ...TASKS.map((id, i) => ({
      id,
      label: 'Worktree',
      kicker: `task ${i + 1}`,
      tone: (['action', 'data', 'storage'] as const)[i],
      info: 'One agent runs /midnite-create for this task only, in its own worktree: a draft PR, a self-review with /midnite-check-yourself, then ready and CI watched to the end.',
    })),
    ...TASKS.map((id, i) => ({ id: `pr-${i + 1}`, label: 'Merged PR', kicker: 'squash-merged', tone: 'success' as const, info: 'Done means this task’s PR is squash-merged.' })),
  ],
  edges: [
    { from: 'pick', to: 'size' },
    ...TASKS.map((id) => ({ from: 'size', to: id })),
    ...TASKS.map((id, i) => ({ from: id, to: `pr-${i + 1}` })),
  ],
  wide: {
    width: 1000,
    height: 340,
    nodes: {
      pick: { x: 90, y: 160, w: 160 },
      size: { x: 290, y: 160, w: 170 },
      ...Object.fromEntries(TASKS.map((id, i) => [id, { x: 560, y: 60 + i * 100, w: 210 }])),
      ...Object.fromEntries(TASKS.map((id, i) => [`pr-${i + 1}`, { x: 870, y: 60 + i * 100, w: 170 }])),
    },
    edges: {
      'size>task-1': { fromSide: 'right', toSide: 'left', fromOffset: -0.2 },
      'size>task-3': { fromSide: 'right', toSide: 'left', fromOffset: 0.2 },
    },
    notes: [{ x: 715, y: 330, text: 'ONE AGENT PER TASK, EACH RUNNING /MIDNITE-CREATE', anchor: 'middle', strong: true }],
  },
  narrow: {
    width: 360,
    height: 390,
    nodes: {
      pick: { x: 180, y: 36, w: 200, h: 52 },
      size: { x: 180, y: 125, w: 200, h: 52 },
      ...Object.fromEntries(TASKS.map((id, i) => [id, { x: 62 + i * 118, y: 235, w: 112, h: 56 }])),
      ...Object.fromEntries(TASKS.map((id, i) => [`pr-${i + 1}`, { x: 62 + i * 118, y: 345, w: 112, h: 56 }])),
    },
  },
};

const SWARM = [
  ['research', 'Research', 'sonnet', 'trigger', 'Sweeps the code, docs, issues and earlier PRs, with no edits, and writes research.md: findings with file and line. Starts at once.'],
  ['design', 'Design', 'opus', 'logic', 'Two or three options for the UI or the architecture, their trade-offs and a pick, in design.md. Starts at once, beside Research.'],
  ['plan', 'Plan', 'opus', 'action', 'Breaks the build into slices with acceptance criteria, or a phase doc when it belongs in the tracker. Starts once Research is done, and Design if it was picked.'],
  ['refine', 'Refine', 'sonnet', 'data', 'Resolves the open decisions and tightens the criteria in the plan.'],
  ['dev', 'Dev', 'sonnet', 'storage', 'Builds the plan in a worktree, one PR per slice. Independent slices run as parallel Dev agents within the cap.'],
  ['review', 'Review', 'opus', 'logic', 'Reviews each Dev PR. Critical findings and warnings go back to the Dev agent that owns the PR.'],
  ['test', 'Test', 'sonnet', 'action', 'Checks the acceptance criteria end to end beside Review: unit tests, e2e where a browser is needed, screenshots. Its findings go back to Dev too.'],
  ['report', 'Report', 'haiku', 'success', 'Once everything above is done: the goal, what landed, the evidence and what is still open, published as one page.'],
] as const;

const agentsSwarm: FlowDiagram = {
  id: 'agents-swarm',
  title: 'A swarm: one problem, one agent per stage',
  caption: 'Each stage writes an artifact and hands it on through the shared board. Stages that do not depend on each other run in parallel; findings go back to Dev for at most two rounds.',
  nodes: SWARM.map(([id, label, kicker, tone, info]) => ({ id, label, kicker, tone, info })),
  edges: [
    { from: 'research', to: 'plan' },
    { from: 'design', to: 'plan' },
    { from: 'plan', to: 'refine' },
    { from: 'refine', to: 'dev' },
    { from: 'dev', to: 'review' },
    { from: 'dev', to: 'test' },
    { from: 'review', to: 'dev', dashed: true },
    { from: 'test', to: 'dev', dashed: true },
    { from: 'review', to: 'report' },
    { from: 'test', to: 'report' },
  ],
  wide: {
    width: 1080,
    height: 330,
    nodes: {
      research: { x: 75, y: 90, w: 130 },
      design: { x: 75, y: 230, w: 130 },
      plan: { x: 255, y: 160, w: 130 },
      refine: { x: 425, y: 160, w: 130 },
      dev: { x: 595, y: 160, w: 130 },
      review: { x: 785, y: 90, w: 130 },
      test: { x: 785, y: 230, w: 130 },
      report: { x: 995, y: 160, w: 130 },
    },
    edges: {
      'review>dev': { fromSide: 'top', toSide: 'top', c1: [785, 10], c2: [595, 40] },
      'test>dev': { fromSide: 'bottom', toSide: 'bottom', c1: [785, 310], c2: [595, 280] },
    },
    notes: [
      { x: 250, y: 320, text: 'DISCOVERY', anchor: 'middle', strong: true },
      { x: 880, y: 320, text: 'DELIVERY', anchor: 'middle', strong: true },
      { x: 690, y: 20, text: 'findings', anchor: 'middle' },
    ],
  },
  narrow: {
    width: 360,
    height: 560,
    nodes: {
      research: { x: 95, y: 40, w: 150, h: 52 },
      design: { x: 265, y: 40, w: 150, h: 52 },
      plan: { x: 180, y: 135, w: 160, h: 52 },
      refine: { x: 180, y: 225, w: 160, h: 52 },
      dev: { x: 180, y: 315, w: 160, h: 52 },
      review: { x: 95, y: 420, w: 150, h: 52 },
      test: { x: 265, y: 420, w: 150, h: 52 },
      report: { x: 180, y: 520, w: 160, h: 52 },
    },
    edges: {
      'review>dev': { fromSide: 'left', toSide: 'left', c1: [2, 420], c2: [2, 315] },
      'test>dev': { fromSide: 'right', toSide: 'right', c1: [358, 420], c2: [358, 315] },
    },
  },
};

const agentsCore: FlowDiagram = {
  id: 'agents-core',
  title: 'The shared core',
  caption: 'What /midnite-orchestrate does for both modes: one settings page, a shared board, a launch within the cap, then a sitrep every interval until every unit is done.',
  nodes: [
    { id: 'settings', label: 'Run settings', kicker: 'one page', tone: 'trigger', info: 'One option sheet: the sitrep interval, the models (with a recommendation per unit: opus for judgment, sonnet for builds with a spec, haiku for mechanical work), the subagent cap and auto-rotation.' },
    { id: 'board', label: 'BOARD.md', kicker: 'shared board', tone: 'storage', info: 'The roster with each unit’s model, worktree and status, the settings, and a log. The orchestrator owns it; workers only append to the log.' },
    { id: 'launch', label: 'Launch', kicker: 'at most the cap', tone: 'action', info: 'One background agent per unit, at most the cap at once, the rest queued. Each keeps a SCRATCHPAD.md with a live Todo checklist, commits after each step and watches CI to the end.' },
    { id: 'sitrep', label: 'Sitrep', kicker: 'every interval', tone: 'data', info: 'A status table: progress read from each agent’s Todo checklist, a whole-batch ETA, and a machine line with the subagent cap and a CPU and RAM chart.' },
    { id: 'tick', label: 'Each tick', tone: 'logic', shape: 'circle', info: 'Sets the cap from the higher of CPU and RAM, between 2 and 6. Fills free slots from the queue, hands off agents whose context is filling up to fresh ones, and nudges stalled ones.' },
    { id: 'wrap', label: 'Wrap-up', kicker: 'all done', tone: 'success', info: 'Once every unit is done: a final table, the recurring sitrep stopped, and finished worktrees cleaned up.' },
  ],
  edges: [
    { from: 'settings', to: 'board' },
    { from: 'board', to: 'launch' },
    { from: 'launch', to: 'sitrep' },
    { from: 'sitrep', to: 'tick' },
    { from: 'tick', to: 'launch', dashed: true },
    { from: 'tick', to: 'wrap' },
  ],
  wide: {
    width: 1100,
    height: 240,
    nodes: {
      settings: { x: 90, y: 170, w: 160 },
      board: { x: 285, y: 170, w: 150 },
      launch: { x: 475, y: 170, w: 160 },
      sitrep: { x: 670, y: 170, w: 160 },
      tick: { x: 850, y: 170, r: 55 },
      wrap: { x: 1020, y: 170, w: 140 },
    },
    edges: {
      'tick>launch': { fromSide: 'top', toSide: 'top', c1: [850, 40], c2: [475, 40] },
    },
    notes: [{ x: 665, y: 30, text: 'cap · queue · rotate · unstick', anchor: 'middle' }],
  },
  narrow: {
    width: 360,
    height: 530,
    nodes: {
      settings: { x: 180, y: 36, w: 200, h: 52 },
      board: { x: 180, y: 120, w: 200, h: 52 },
      launch: { x: 180, y: 204, w: 200, h: 52 },
      sitrep: { x: 180, y: 288, w: 200, h: 52 },
      tick: { x: 180, y: 385, r: 48 },
      wrap: { x: 180, y: 490, w: 200, h: 52 },
    },
    edges: {
      'tick>launch': { fromSide: 'right', toSide: 'right', c1: [350, 385], c2: [350, 204] },
    },
  },
};

export const workflows: Workflow[] = [
  {
    slug: 'prompt-engineering',
    title: 'Prompt Engineering',
    tagline: 'Set success criteria and tests first, then brief Claude like a brilliant new employee who lacks your context.',
    status: 'ready',
    summary: [
      'Anthropic’s guide starts before any technique: a clear definition of success, a way to test against it empirically, and a first draft to improve. Not every failing eval is a prompt problem; latency and cost are sometimes easier to fix with a different model.',
      'Then the techniques: be clear and direct, explain why a rule matters, show a few relevant examples, separate the parts with XML tags and give Claude a role. Chain prompts only where you need to inspect the steps, and for long agentic work keep state in files and git so a fresh context window can carry on.',
    ],
    quote: { text: 'If they’d be confused, Claude will be too.', by: 'Anthropic · Prompting best practices' },
    source: {
      label: 'Prompting best practices',
      by: 'Anthropic · Claude Platform docs, with the Prompt engineering overview',
      url: 'https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices',
    },
    diagrams: [promptBefore, promptAnatomy, promptChain, promptWindows],
    takeaways: [
      'Define success criteria and a way to test them before tuning a prompt.',
      'Not every failing eval is a prompt problem: a different model may fix latency or cost.',
      'Explain why a rule matters; Claude generalises from the reason.',
      'Use 3–5 relevant, diverse examples, wrapped in <example> tags.',
      'Tell Claude what to do, not what not to do.',
      'For long tasks, keep state in tests.json, progress notes and git so a fresh window can carry on.',
    ],
  },
  {
    slug: 'context-engineering',
    title: 'Context Engineering',
    tagline: 'Context is finite. Curate the smallest set of high-signal tokens the agent needs, every time it runs.',
    status: 'ready',
    summary: [
      'Prompt engineering is about writing instructions. Context engineering is its natural progression: curating everything that enters the model’s context window while an agent works, again and again as it loops. Context is a finite resource; as the window fills, recall falls.',
      'So keep each part lean: a system prompt at the right altitude, a small set of clear tools and a few canonical examples. Let the agent pull data in just in time, and for long tasks keep the window small with compaction, structured notes and sub-agents.',
    ],
    quote: {
      text: 'Finding the smallest possible set of high-signal tokens that maximize the likelihood of some desired outcome.',
      by: 'Anthropic · Effective context engineering for AI agents',
    },
    source: {
      label: 'Effective context engineering for AI agents',
      by: 'Anthropic · Applied AI team, with the Claude Cookbook on context engineering tools',
      url: 'https://www.anthropic.com/research/effective-context-engineering-for-ai-agents',
    },
    diagrams: [contextWindow, contextAltitude, contextRetrieval, contextLong],
    takeaways: [
      'Treat context as a finite resource: every token draws down the attention budget.',
      'Write the system prompt at the right altitude: start minimal, then add from observed failures.',
      'Keep tools few, clear and non-overlapping; if a human can’t choose, the agent can’t either.',
      'Use a few diverse, canonical examples instead of a list of edge cases.',
      'Keep references, not data, and load what matters just in time.',
      'For long tasks, compact, take structured notes, or hand work to sub-agents with clean contexts.',
    ],
  },
  {
    slug: 'skill-engineering',
    title: 'Skill Engineering',
    tagline: 'Stop re-prompting. Package repeat work as skills that get better every time you use them.',
    status: 'ready',
    summary: [
      'Most work with a coding agent repeats, yet most people still write a fresh prompt for every task. Skill engineering packages that repeat work as skills: folders of instructions, scripts and references that Claude picks up when a request matches.',
      'The rules: prompt skills, not Claude. Put the leverage in tools, not just prose. Build small skills that compose. Update a skill every time you use it.',
    ],
    source: {
      label: 'How Anthropic Engineers ACTUALLY Prompt Claude Code',
      by: 'Austin Marchese · YouTube · May 2026, on Anthropic’s talk “Don’t Build Agents, Build Skills Instead”',
      url: 'https://www.youtube.com/watch?v=qOvc9IUKEIc',
    },
    diagrams: [skillAnatomy, skillStack, skillLoop, skillCompose],
    takeaways: [
      'Find the tasks you repeat and turn each into a skill instead of a one-off prompt.',
      'Write a specific description: it is the label Claude reads to decide whether to use a skill.',
      'If code can do a step instead of AI, it should. Save repeated scripts inside the skill.',
      'Hide agent-only skills with user-invocable: false; guard risky ones with disable-model-invocation: true.',
      'Split a skill when it does too much, and let the pieces call each other.',
      'After every run, ask whether the fix belongs in the skill for good.',
    ],
  },
  {
    slug: 'loop-engineering',
    title: 'Loop Engineering',
    tagline: 'Stop being the loop. Design the loop that prompts the agent, checks the work and keeps going until it passes.',
    status: 'ready',
    summary: [
      'Most people still drive agents by hand: one prompt, one answer, a human review, then the next prompt. The person is the loop. Loop engineering hands that job to a system that discovers what is needed, plans, executes, verifies and iterates until the result passes.',
      'Start with closed loops: a clear goal, defined steps, a check after each one, a stop condition and a hand-off when stuck. Every retry, check and subagent costs tokens, so bounded loops are the ones that pay off today.',
    ],
    quote: { text: 'A reliable loop beats a perfect prompt.', by: 'rari (@0xwhrrari)' },
    source: {
      label: 'Loop Engineering: The AI skill every builder needs in 2026',
      by: 'rari (@0xwhrrari) · X article · Jun 2026',
      url: 'https://x.com/0xwhrrari/article/2065539680146182270',
    },
    diagrams: [loopCycle, loopBlocks, loopFleet, loopClosed],
    takeaways: [
      'Prompting gives an agent an instruction; a loop gives it a job.',
      'Start loops from automations, such as a schedule, a PR or a ticket, not from memory.',
      'Keep the maker and the checker separate: an agent judges its own work too kindly.',
      'Give each parallel agent its own worktree so they never edit the same files.',
      'Write skills and memory down so each run starts from what earlier runs learned.',
      'Start closed and bounded. Open loops up only once the checks are strong.',
    ],
  },
  {
    slug: 'graph-engineering',
    title: 'Graph Engineering',
    tagline: 'When one loop isn’t enough: map the work as nodes and edges that branch, run in parallel and recover.',
    status: 'ready',
    summary: [
      'Most agent systems are a straight line: research, then write, then review, then ship, each step waiting on the last even when it never needed its output. Graph engineering turns the work into an explicit map: nodes are bounded units of work, edges are real data dependencies, and state, routers and gates decide what runs next.',
      'A loop helps one agent improve its work; a graph coordinates many loops into one system. Cut every edge that carries no data, fan out what is independent, verify before work moves downstream, and decide in advance what happens when a node fails.',
    ],
    quote: { text: 'The model is only one node. The product is the system around it.', by: 'rari (@0xwhrrari)' },
    source: {
      label: 'Graph Engineering: How to Build AI Agent Systems That Don’t Break at Scale',
      by: 'rari (@0xwhrrari) · X article · Aug 2026',
      url: 'https://x.com/0xwhrrari/status/2086784668003598356',
    },
    diagrams: [graphMap, graphShapes, graphFailure, graphLadder],
    takeaways: [
      'Sequence is not dependency: if a step doesn’t read the last one’s output, cut the edge.',
      'Give every node one job, structured input and output, and a clear failure state.',
      'Use code, not model calls, for plumbing like filtering and removing duplicates.',
      'Let the model classify; let the graph decide which routes that may trigger.',
      'Every cycle needs a hard stop, a budget and a rule for when it has converged.',
      'Start with one loop. Draw a graph only when the dependencies force you to.',
    ],
  },
  {
    slug: 'harness-engineering',
    title: 'Harness Engineering',
    tagline: 'Fix your agent without changing the model: build the world around it, so a prompt’s requests become facts it can’t forget.',
    status: 'ready',
    summary: [
      'When an agent fails, the reflex is to rewrite the prompt, swap the model or paste in more context. All three change what the model is told; none change what it can do, see or prove. Most of the time the model is fine and the world around it is not. That world is the harness: the tools, files, tests, permissions and logs that stay when you switch models.',
      'Harness engineering builds it on purpose. Each failure blamed on the model is a missing part: a contract, a map, narrow tools, state in files, sensors, exits, walls and traces. Turn each instruction into something mechanical, check whether the agent could see, do and tell before blaming the model, and add a part only when a failure pays for it.',
    ],
    quote: { text: 'A prompt is a request. A harness is a fact.', by: 'Trackmind (@0xTrackmind)' },
    source: {
      label: 'Harness Engineering: How to Fix Your Agent Without Changing the Model',
      by: 'Trackmind (@0xTrackmind) · X article · Nov 2026',
      url: 'https://x.com/0xTrackmind/status/2124105677748527453',
    },
    diagrams: [harnessModel, harnessRuns, harnessFailures, harnessProse, harnessTriage, harnessLadder],
    takeaways: [
      'Imagine you switch models tomorrow: everything that stays is your harness, and it is the part you own.',
      'Write done_when before the run starts. If you can’t, the agent can only stop, not finish.',
      'If it is not in a file, it did not happen: progress lives in files and commits, not the conversation.',
      'Evidence that could never have come back red is decoration, not evidence.',
      'The same error twice means a missing fact, not a missing try: cap retries and escalate.',
      'Block dangerous actions with permissions, not prose, and put a human on anything irreversible.',
      'Patch the run and you fix tonight. Fix the harness and you fix every night after it.',
    ],
  },
  {
    slug: 'ai-native-sdlc',
    title: 'AI-native SDLC',
    tagline: 'From a line of hand-offs to a loop with Claude in every stage and people above it.',
    status: 'ready',
    summary: [
      'Code generation got fast, but the process around it (approvals, reviews, hand-offs) still moves at human speed. Building is no longer the bottleneck; planning, review, testing and deployment are.',
      'Anthropic’s playbook rebuilds the lifecycle as a loop. Claude works inside all six stages, every stage commits an artifact the next one reads, and people stay accountable for the judgment calls.',
    ],
    quote: { text: 'The loop keeps running. Human judgement stays above it.', by: 'The AI-native SDLC playbook' },
    source: {
      label: 'The AI-native SDLC playbook',
      by: 'Louis Claxton · Anthropic · Aug 2026',
      url: 'https://claude.com/resources/articles/the-ai-native-sdlc-playbook',
    },
    diagrams: [lineVsLoop, plays, artifacts, bands],
    takeaways: [
      'The agent may act up to the production gate and cannot pass it.',
      'The agent that wrote the code can’t approve it.',
      'When Claude makes the same mistake twice, the fix goes into CLAUDE.md.',
      'A skill is advisory; when a rule must always hold, back it with a hook.',
      'Every production incident becomes an eval.',
      'Rollback should be the most rehearsed path in the pipeline.',
    ],
  },
  {
    slug: 'agent-orchestration',
    title: 'Agent Orchestration',
    tagline: 'One command starts a group of agents: a fleet on separate tasks, or a swarm on one problem, both run by one shared core.',
    status: 'ready',
    summary: [
      'These are my own skills for running several Claude Code agents at once. One entry point, /midnite-agents, asks whether the work is a fleet or a swarm, runs that mode’s questions as option sheets, then launches the agents and posts the first status table.',
      'A fleet is many agents on separate tasks: each takes one phase or task end to end, in its own worktree, to its own merged PR. A swarm is many agents on one problem, one per stage from research to report, each handing its artifact to the next. Both run on /midnite-orchestrate: the run settings, a shared board, a subagent cap that follows the machine’s load, a recurring sitrep, context rotation and wrap-up.',
    ],
    diagrams: [agentsHierarchy, agentsFleet, agentsSwarm, agentsCore],
    takeaways: [
      'Fleet by default: separate tasks, one agent and one merged PR each.',
      'Swarm when one problem needs research, design, a plan, a build, review and tests.',
      'Pick the model per stage: opus for design, plan and review; sonnet for research, refine, dev and test; haiku for the report.',
      'Review and test findings go back to Dev, for at most two rounds.',
      'Every worker keeps a live Todo checklist; the sitrep reads progress from it, not from what the agent says.',
      'The subagent cap follows the higher of CPU and RAM, from 2 to 6.',
      'An agent whose context fills up writes a handoff, and a fresh agent carries on from it.',
    ],
  },
  {
    slug: 'workflow-automation',
    title: 'Workflow Automation',
    tagline: 'Analyse the process, streamline its parts with custom solutions, and combine them into one automation workflow.',
    status: 'ready',
    summary: [
      'This one is my own offering, not a summary of someone else’s. I analyse workflows and processes as they run today, and find the aspects of them worth streamlining.',
      'For each of those I implement a custom solution. Then I combine the solutions into a custom automation workflow, so the parts run as one.',
    ],
    contact: { label: 'Get in touch', text: 'Tell me about a workflow or process you want streamlined.' },
    diagrams: [autoOverview, autoAnalyse, autoCombined],
    takeaways: [
      'Analyse the workflow first: see how the process runs before changing it.',
      'Streamline aspects of it, with one custom solution for each.',
      'Not every aspect is worth it; the rest stay as they are.',
      'Combine the solutions into one custom automation workflow.',
    ],
  },
];

export const workflowBySlug = (slug: string) => workflows.find((w) => w.slug === slug);
