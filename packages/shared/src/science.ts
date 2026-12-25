/**
 * Science notebooks (Phase 126) — prose, computed cells, plots and molecules, saved one JSON file per notebook.
 *
 * One IPC channel carries every op (`ScienceRequestSchema`, the `mediaAnimation` shape), each answering the
 * `GitOpResult` envelope. The notebook id is the file name, so its regex is the path jail.
 *
 * Imports `zod` and nothing else: this is the wire contract.
 */
import { z } from 'zod';

import { SimKindSchema, SimScenarioIdSchema } from './simulator';

export const ScienceNotebookIdSchema = z.string().regex(/^nb-[a-z0-9]{12}$/);
export type ScienceNotebookId = z.infer<typeof ScienceNotebookIdSchema>;

export const SCIENCE_DISCIPLINES = ['maths', 'physics', 'chemistry', 'biology', 'general'] as const;
export const ScienceDisciplineSchema = z.enum(SCIENCE_DISCIPLINES);
export type ScienceDiscipline = z.infer<typeof ScienceDisciplineSchema>;

const CellIdSchema = z.string().regex(/^c-[a-z0-9]{8}$/);

/** Longest molecule file a notebook embeds. */
export const SCIENCE_MOLECULE_MAX_BYTES = 10 * 1024 * 1024;
/** Longest CSV/TSV/JSON table file a notebook imports. */
export const SCIENCE_TABLE_MAX_BYTES = 5 * 1024 * 1024;
export const SCIENCE_MAX_CELLS = 500;
/** Largest `.md`, `.ipynb` or `.json` file a notebook is imported from; main checks it before reading. */
export const SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES = 10 * 1024 * 1024;
/** Longest exported document main writes. */
export const SCIENCE_EXPORT_MAX_CHARS = 64 * 1024 * 1024;

export const SCIENCE_EXPORT_FORMATS = ['md', 'html', 'json'] as const;
export type ScienceExportFormat = (typeof SCIENCE_EXPORT_FORMATS)[number];
export const SCIENCE_IMPORT_FORMATS = ['md', 'ipynb', 'json'] as const;
export type ScienceImportFormat = (typeof SCIENCE_IMPORT_FORMATS)[number];


export const ScienceTableCellValueSchema = z.union([z.number().finite(), z.string(), z.null()]);
export type ScienceTableCellValue = z.infer<typeof ScienceTableCellValueSchema>;

export const ScienceTableVarNameSchema = z
  .string()
  .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/)
  .max(40);

const ScienceMarkdownCellSchema = z.object({ kind: z.literal('markdown'), id: CellIdSchema, source: z.string().max(100_000) });
const ScienceComputeCellSchema = z.object({ kind: z.literal('compute'), id: CellIdSchema, source: z.string().max(20_000) });
export const SCIENCE_PLOT_MODES = ['line', 'scatter', 'bar'] as const;
export const SciencePlotModeSchema = z.enum(SCIENCE_PLOT_MODES);
export type SciencePlotMode = z.infer<typeof SciencePlotModeSchema>;

export const SciencePlotFitSchema = z.object({
  kind: z.enum(['linear', 'poly']),
  degree: z.number().int().min(1).max(5).optional(),
  seriesIndex: z.number().int().min(0).max(3),
});
export type SciencePlotFit = z.infer<typeof SciencePlotFitSchema>;

export const SciencePlotDataSourceSchema = z.object({
  tableCellId: CellIdSchema,
  xColumn: z.string().min(1).max(60),
  yColumns: z.array(z.string().min(1).max(60)).min(1).max(4),
});
export type SciencePlotDataSource = z.infer<typeof SciencePlotDataSourceSchema>;

const SciencePlotCellSchema = z.object({
  kind: z.literal('plot'),
  id: CellIdSchema,
  series: z
    .array(z.object({ expr: z.string().min(1).max(500), label: z.string().max(80).optional() }))
    .min(1)
    .max(4),
  x: z.object({ min: z.number().finite(), max: z.number().finite() }).refine((r) => r.max > r.min),
  y: z.union([z.literal('auto'), z.object({ min: z.number().finite(), max: z.number().finite() })]),
  mode: SciencePlotModeSchema.optional(),
  fit: SciencePlotFitSchema.optional(),
  dataSource: SciencePlotDataSourceSchema.optional(),
  title: z.string().max(120).optional(),
  xLabel: z.string().max(60).optional(),
  yLabel: z.string().max(60).optional(),
});
const ScienceMoleculeCellSchema = z.object({
  kind: z.literal('molecule'),
  id: CellIdSchema,
  name: z.string().max(200),
  format: z.enum(['xyz', 'pdb', 'mol']),
  text: z.string().max(SCIENCE_MOLECULE_MAX_BYTES),
});

export const ScienceTableCellSchema = z.object({
  kind: z.literal('table'),
  id: CellIdSchema,
  name: z.string().min(1).max(120),
  varName: ScienceTableVarNameSchema.optional(),
  columns: z.array(z.string().min(1).max(60)).min(1).max(64),
  rows: z.array(z.array(ScienceTableCellValueSchema)).max(10_000),
  sourceFile: z.string().max(260).optional(),
});
export type ScienceTableCell = z.infer<typeof ScienceTableCellSchema>;

export const ScienceSimulationCellSchema = z.object({
  kind: z.literal('simulation'),
  id: CellIdSchema,
  scenarioId: SimScenarioIdSchema,
  simKind: SimKindSchema,
  title: z.string().min(1).max(200),
  seed: z.number().int(),
  paramsSnapshot: z.record(z.string(), z.unknown()).optional(),
  notes: z.string().max(1_000).optional(),
});
export type ScienceSimulationCell = z.infer<typeof ScienceSimulationCellSchema>;

const ScienceCellV1Schema = z.discriminatedUnion('kind', [
  ScienceMarkdownCellSchema,
  ScienceComputeCellSchema,
  SciencePlotCellSchema,
  ScienceMoleculeCellSchema,
]);

export const ScienceCellSchema = z.discriminatedUnion('kind', [
  ScienceMarkdownCellSchema,
  ScienceComputeCellSchema,
  SciencePlotCellSchema,
  ScienceMoleculeCellSchema,
  ScienceTableCellSchema,
  ScienceSimulationCellSchema,
]);
export type ScienceCell = z.infer<typeof ScienceCellSchema>;

const ScienceNotebookV1Schema = z.object({
  version: z.literal(1),
  id: ScienceNotebookIdSchema,
  title: z.string().min(1).max(200),
  discipline: ScienceDisciplineSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  cells: z.array(ScienceCellV1Schema).max(SCIENCE_MAX_CELLS),
});

export const ScienceNotebookSchema = z.object({
  version: z.literal(2),
  id: ScienceNotebookIdSchema,
  title: z.string().min(1).max(200),
  discipline: ScienceDisciplineSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  cells: z.array(ScienceCellSchema).max(SCIENCE_MAX_CELLS),
});
export type ScienceNotebook = z.infer<typeof ScienceNotebookSchema>;

export const ScienceNotebookSummarySchema = z.object({
  id: ScienceNotebookIdSchema,
  title: z.string(),
  discipline: ScienceDisciplineSchema,
  updatedAt: z.string(),
  cellCount: z.number().int().nonnegative(),
});
export type ScienceNotebookSummary = z.infer<typeof ScienceNotebookSummarySchema>;

/**
 * Reads a stored notebook of any known version up to the current one. `version: 2` parses as-is;
 * `version: 1` is upgraded in-memory to `version: 2`; anything else is `null`, and the store quarantines the file.
 */
export function migrateScienceNotebook(raw: unknown): ScienceNotebook | null {
  const v2 = ScienceNotebookSchema.safeParse(raw);
  if (v2.success) return v2.data;
  const v1 = ScienceNotebookV1Schema.safeParse(raw);
  if (v1.success) return { ...v1.data, version: 2 };
  return null;
}

export const ScienceRequestSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('list') }),
  z.object({ op: z.literal('read'), id: ScienceNotebookIdSchema }),
  z.object({
    op: z.literal('create'),
    title: z.string().min(1).max(200),
    discipline: ScienceDisciplineSchema,
    cells: z.array(ScienceCellSchema).max(SCIENCE_MAX_CELLS),
  }),
  z.object({ op: z.literal('write'), notebook: ScienceNotebookSchema }),
  z.object({ op: z.literal('rename'), id: ScienceNotebookIdSchema, title: z.string().min(1).max(200) }),
  z.object({ op: z.literal('remove'), id: ScienceNotebookIdSchema }),
  /** Opens the native picker for a molecule file (Theme F). */
  z.object({ op: z.literal('importStructure') }),
  /** Opens the native picker for a CSV, TSV, or JSON table file (Phase 158 Theme C). */
  z.object({ op: z.literal('importTable') }),
  /** Saves an exported notebook where the native save dialog says (Phase 158 Theme E). */
  z.object({
    op: z.literal('exportNotebook'),
    format: z.enum(SCIENCE_EXPORT_FORMATS),
    content: z.string().max(SCIENCE_EXPORT_MAX_CHARS),
    suggestedName: z.string().max(200),
  }),
  /** Opens the native picker for a `.md`, `.ipynb` or `.json` file; the renderer parses the text. */
  z.object({ op: z.literal('importNotebook') }),
]);
export type ScienceRequest = z.infer<typeof ScienceRequestSchema>;
