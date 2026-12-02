/**
 * Media ▸ Models — the wire contract for LLM-authored 3D models.
 *
 * An LLM does not emit meshes well, but it emits *structured descriptions*
 * reliably. So generation is two steps: the model writes a `ModelSpec` (a flat
 * list of coloured, transformed primitives — see `MODEL_SHAPES`), main
 * validates it with these schemas and builds the geometry itself, then writes
 * `<name>.obj` (+ `.mtl`), `<name>.fbx` and a `<name>.json` sidecar holding the
 * spec into `.midnite/media/model/<project>/`.
 *
 * Coordinates are metres-ish, right-handed, **Y up**; rotations are Euler
 * degrees applied X → Y → Z; a part is built at the origin, then scaled,
 * rotated and translated (in that order).
 */
import { z } from 'zod';

import { LoopModelSchema } from './loops';
import { MediaProjectNameSchema } from './media';
import { MODEL_MAX_CLIPS, ModelAnatomySchema, ModelClipSchema, ModelRigSchema } from './media-model-rig';
import { ModelMapFileSchema, ModelPbrSchema } from './media-model-pbr';
import { ModelSculptSdfSchema } from './media-model-sdf';
import { HOSTED_MODEL_PROMPT_MAX, HostedModelEngineSchema } from './media-model-hosted';
import { Sf3dOptionsSchema, Sf3dRigShape, Sf3dTextureSizeSchema } from './media-model-sf3d-options';
import { ReferenceViewsSchema } from './media-model-reference';

// --- the spec an LLM writes ----------------------------------------------------

/**
 * The one part cap — schema, prompts and MCP tools all read it. 256 rather than the original 64/128:
 * groups, instanced copies and the operand parts of a boolean all count, and an agent building
 * iteratively adds detail pass by pass.
 */
export const MODEL_MAX_PARTS = 256;
export const MODEL_NAME_MAX = 60;
export const MODEL_MAX_DIMENSION = 1000;
export const MODEL_PROMPT_MAX = 4000;
/** Raw image bytes the attachment may carry (before base64). */
export const MODEL_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
/** Most modifiers one part may stack. */
export const MODEL_MAX_MODIFIERS = 12;
/** Custom `mesh` parts: vertices and faces an LLM (or a person) may write by hand. */
export const MODEL_MESH_MAX_VERTICES = 2000;
export const MODEL_MESH_MAX_FACES = 4000;
/** Radial detail bounds for round primitives (`segments`). */
export const MODEL_SEGMENTS_MIN = 3;
export const MODEL_SEGMENTS_MAX = 96;
/** Most triangles one built part, and a whole built design, may reach — the guard that keeps a modifier stack bounded. */
export const MODEL_MAX_PART_TRIANGLES = 60_000;
export const MODEL_MAX_SCENE_TRIANGLES = 400_000;

const dimension = z.number().finite().positive().max(MODEL_MAX_DIMENSION);
const coord = z.number().finite().min(-MODEL_MAX_DIMENSION).max(MODEL_MAX_DIMENSION);
const Vec3Schema = z.tuple([coord, coord, coord]);
/** A scale component: any non-zero finite number — a negative one mirrors the part across that axis. */
const scalar = z
  .number()
  .finite()
  .min(-MODEL_MAX_DIMENSION)
  .max(MODEL_MAX_DIMENSION)
  .refine((n) => n !== 0, 'must not be 0');
/** A reference to another part: its `id`, or its `name` when that is unique. */
const partRef = z.string().trim().min(1).max(MODEL_NAME_MAX);

/** `#rgb` or `#rrggbb`. */
export const ModelColorSchema = z.string().regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i, 'must be a #rrggbb hex colour');

/** PBR surface: metalness/roughness as glTF defines them, an emissive glow, and opacity. */
export const ModelMaterialSchema = z.object({
  metalness: z.number().finite().min(0).max(1).optional(),
  roughness: z.number().finite().min(0).max(1).optional(),
  emissive: ModelColorSchema.optional(),
  emissiveIntensity: z.number().finite().min(0).max(10).optional(),
  opacity: z.number().finite().min(0).max(1).optional(),
});
export type ModelMaterial = z.infer<typeof ModelMaterialSchema>;

const axis = z.enum(['x', 'y', 'z']);
const modifierBase = { enabled: z.boolean().optional() };

/**
 * A mesh operation applied to a part's own geometry, in order, before its transform. Deformers
 * (`twist`, `taper`, `bend`) refine the mesh first so a box bends smoothly.
 */
export const ModelModifierSchema = z.discriminatedUnion('type', [
  /** Chamfers every hard edge by `amount` (a distance in the part's own units). */
  z.object({ ...modifierBase, type: z.literal('bevel'), amount: dimension }),
  /** Loop subdivision: each level quadruples the triangles and rounds the surface. */
  z.object({ ...modifierBase, type: z.literal('subdivide'), levels: z.number().int().min(1).max(3).default(1) }),
  /** Adds a reflected copy across the plane `axis = offset` (in the part's own space). */
  z.object({
    ...modifierBase,
    type: z.literal('mirror'),
    axis,
    offset: z.number().finite().min(-MODEL_MAX_DIMENSION).max(MODEL_MAX_DIMENSION).default(0),
  }),
  /** `count` copies in total, each shifted by `offset` from the last. */
  z.object({ ...modifierBase, type: z.literal('array'), count: z.number().int().min(2).max(64), offset: Vec3Schema }),
  /** `count` copies spun evenly round `axis` through the origin; `radius` first moves the shape out from the axis. */
  z.object({
    ...modifierBase,
    type: z.literal('radialArray'),
    count: z.number().int().min(2).max(64),
    axis: axis.default('y'),
    radius: z.number().finite().min(0).max(MODEL_MAX_DIMENSION).default(0),
  }),
  /** Rotates the shape about `axis` by up to `angle` degrees, in proportion to the distance along it. */
  z.object({ ...modifierBase, type: z.literal('twist'), angle: z.number().finite().min(-3600).max(3600), axis: axis.default('y') }),
  /** Scales the far end across `axis` to `amount` × (1 = unchanged, 0 = a point), linearly. */
  z.object({ ...modifierBase, type: z.literal('taper'), amount: z.number().finite().min(0).max(8), axis: axis.default('y') }),
  /** Bends the shape along `axis` through `angle` degrees. */
  z.object({ ...modifierBase, type: z.literal('bend'), angle: z.number().finite().min(-340).max(340), axis: axis.default('y') }),
]);
export type ModelModifier = z.infer<typeof ModelModifierSchema>;
export const MODEL_MODIFIER_TYPES = ModelModifierSchema.options.map((o) => o.shape.type.value) as ModelModifier['type'][];

/** How a part combines with its `target`: it is consumed (not drawn on its own) and carves/adds/clips the target. */
export const MODEL_BOOLEAN_OPS = ['union', 'subtract', 'intersect'] as const;
export type ModelBooleanOp = (typeof MODEL_BOOLEAN_OPS)[number];

const point3 = Vec3Schema;
const point2 = z.tuple([coord, coord]);

const partBase = {
  /** Stable handle for `model_patch_parts`/`parent`/`target`; assigned by main when absent, so a one-shot design needs none. */
  id: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(1).max(MODEL_NAME_MAX).default('part'),
  /** The part's origin in its parent's space (the world, when it has no parent). */
  position: Vec3Schema.default([0, 0, 0]),
  /** Euler degrees, applied X → Y → Z. */
  rotation: Vec3Schema.default([0, 0, 0]),
  scale: z.tuple([scalar, scalar, scalar]).default([1, 1, 1]),
  color: ModelColorSchema.default('#b0b0b0'),
  /** Another part (a `group`) whose transform this one inherits. */
  parent: partRef.optional(),
  /** A point in the part's own space that rotation and scale pivot about (and that `position` places). */
  pivot: Vec3Schema.optional(),
  material: ModelMaterialSchema.optional(),
  modifiers: z.array(ModelModifierSchema).max(MODEL_MAX_MODIFIERS).optional(),
  /** Boolean: this part is consumed by `target` instead of being drawn. */
  op: z.enum(MODEL_BOOLEAN_OPS).optional(),
  /** The part a boolean `op` applies to; default: the nearest earlier solid part. */
  target: partRef.optional(),
  /** Radial detail of a round shape (default 32). */
  segments: z.number().int().min(MODEL_SEGMENTS_MIN).max(MODEL_SEGMENTS_MAX).optional(),
  /** Edges sharper than this many degrees stay hard; softer ones are shaded smooth. */
  smoothAngle: z.number().finite().min(0).max(180).optional(),
  /** Left out of every file, preview and render (editor: hidden). */
  hidden: z.boolean().optional(),
  /** Editor only: cannot be picked or moved. */
  locked: z.boolean().optional(),
};

/** A file beside the design: one or more relative segments, no `..`, ending `.glb`. */
export const ModelAssetSrcSchema = z
  .string()
  .min(5)
  .max(200)
  .regex(/^[^/\\\0]+(\/[^/\\\0]+)*\.glb$/i, 'must be a relative .glb path')
  .refine((src) => !src.split('/').some((segment) => segment === '..' || segment === '.'), 'must stay inside the model folder');

/** A sculpt mesh file beside the design: relative segments, no `..`, ending `.mesh.bin` (Phase 104). */
export const ModelSculptSrcSchema = z
  .string()
  .min(10)
  .max(200)
  .regex(/^[^/\\\0]+(\/[^/\\\0]+)*\.mesh\.bin$/i, 'must be a relative .mesh.bin path')
  .refine((src) => !src.split('/').some((segment) => segment === '..' || segment === '.'), 'must stay inside the model folder');

/** Deepest multires level a sculpt part records (each level quadruples the faces). */
export const MODEL_SCULPT_MAX_LEVEL = 8;

const ModelSectionSchema = z.object({ y: coord, outline: z.array(point2).min(3).max(32) });
export type ModelSection = z.infer<typeof ModelSectionSchema>;

/** The shapes a part can be, in prompt order. */
export const ModelPartSchema = z.discriminatedUnion('shape', [
  z.object({ ...partBase, shape: z.literal('box'), size: z.tuple([dimension, dimension, dimension]) }),
  z.object({ ...partBase, shape: z.literal('sphere'), radius: dimension }),
  z.object({
    ...partBase,
    shape: z.literal('cylinder'),
    radiusTop: z.number().finite().min(0).max(MODEL_MAX_DIMENSION),
    radiusBottom: z.number().finite().min(0).max(MODEL_MAX_DIMENSION),
    height: dimension,
  }),
  z.object({ ...partBase, shape: z.literal('cone'), radius: dimension, height: dimension }),
  z.object({ ...partBase, shape: z.literal('torus'), radius: dimension, tube: dimension }),
  /** A `[radius, y]` profile revolved around the Y axis — vases, bottles, chess pieces. */
  z.object({
    ...partBase,
    shape: z.literal('lathe'),
    profile: z
      .array(z.tuple([z.number().finite().min(0).max(MODEL_MAX_DIMENSION), coord]))
      .min(2)
      .max(32),
  }),
  /** A `[x, z]` outline extruded up the Y axis from y=0 to `height` — walls, signs, cut-outs. */
  z.object({
    ...partBase,
    shape: z.literal('extrude'),
    outline: z.array(point2).min(3).max(64),
    height: dimension,
  }),
  /** A cylinder with hemispherical ends: `height` is the straight middle section, the ends add `radius` each. */
  z.object({ ...partBase, shape: z.literal('capsule'), radius: dimension, height: z.number().finite().min(0).max(MODEL_MAX_DIMENSION) }),
  /** A box with rounded edges and corners (`radius` is clamped to half the smallest side). */
  z.object({ ...partBase, shape: z.literal('roundedBox'), size: z.tuple([dimension, dimension, dimension]), radius: dimension }),
  /** A ramp: a right triangle (high at -Z, ground level at +Z) extruded along X. */
  z.object({ ...partBase, shape: z.literal('wedge'), size: z.tuple([dimension, dimension, dimension]) }),
  /** A regular `sides`-gon prism, axis along Y. */
  z.object({ ...partBase, shape: z.literal('prism'), radius: dimension, height: dimension, sides: z.number().int().min(3).max(64).default(6) }),
  /** A sphere stretched to `radii` on each axis. */
  z.object({ ...partBase, shape: z.literal('ellipsoid'), radii: z.tuple([dimension, dimension, dimension]) }),
  /** A round pipe along a spline through `path`; the radius runs linearly from `radius` to `radiusEnd`. */
  z.object({
    ...partBase,
    shape: z.literal('tube'),
    path: z.array(point3).min(2).max(64),
    radius: dimension,
    radiusEnd: dimension.optional(),
    closed: z.boolean().optional(),
    spline: z.boolean().default(true),
  }),
  /** A 2-D `[x, y]` profile swept along `path` (profile x/y span the plane across the path). */
  z.object({
    ...partBase,
    shape: z.literal('sweep'),
    profile: z.array(point2).min(3).max(32),
    path: z.array(point3).min(2).max(64),
    closed: z.boolean().optional(),
    spline: z.boolean().default(true),
    /** Scale of the profile at the end of the path (default 1). */
    scaleEnd: z.number().finite().min(0.01).max(20).optional(),
    /** Degrees the profile turns over the whole path. */
    twist: z.number().finite().min(-3600).max(3600).optional(),
  }),
  /** Skins through `sections`: each is an `[x, z]` outline at a height `y`; outlines are matched point to point. */
  z.object({ ...partBase, shape: z.literal('loft'), sections: z.array(ModelSectionSchema).min(2).max(16) }),
  /** A hand-written mesh: `vertices` and `faces` (3 or 4 vertex indices each, counter-clockwise seen from outside). */
  z.object({
    ...partBase,
    shape: z.literal('mesh'),
    vertices: z.array(point3).min(3).max(MODEL_MESH_MAX_VERTICES),
    faces: z
      .array(z.array(z.number().int().min(0)).min(3).max(4))
      .min(1)
      .max(MODEL_MESH_MAX_FACES),
  }),
  /** A transform-only node: other parts name it as their `parent`. */
  z.object({ ...partBase, shape: z.literal('group') }),
  /**
   * An imported mesh — an SF3D result or a dropped-in `.glb` — whose geometry, UVs and texture live in
   * `src`, a `.glb` beside the design in the model's folder. The kernel resolves it by `hash` through its
   * asset registry (`model-geometry/assets.ts`); main and the editor load the file before building.
   * Imported, never hand-written: it moves, rotates, scales, hides and rigs like any other part.
   */
  z.object({
    ...partBase,
    shape: z.literal('asset'),
    /** The `.glb` file, relative to the model's folder (`mug-20261004.asset.glb`). */
    src: ModelAssetSrcSchema,
    /** Content hash of `src` (`modelAssetHash`) — the registry key, so a changed file is never mistaken for this one. */
    hash: z.string().regex(/^[0-9a-f]{8,64}$/, 'must be a lower-case hex hash'),
    /** Counts at import time, for listings that do not load the file. */
    vertices: z.number().int().nonnegative().optional(),
    triangles: z.number().int().nonnegative().optional(),
  }),
  /**
   * A sculpted mesh (Phase 104): an editable, dense mesh whose vertices live in `src`, a versioned
   * binary beside the design (`model-geometry/mesh/mesh-bin.ts`), never inlined in JSON. Resolved by
   * `hash` through the same registry as `asset`; made by converting parts or baking an SDF, never
   * hand-written. Transform, material, visibility and rig binding work as on any other part.
   */
  z.object({
    ...partBase,
    shape: z.literal('sculpt'),
    /** The `.mesh.bin` file, relative to the model's folder (`head.mesh.bin`). */
    src: ModelSculptSrcSchema,
    /** Content hash of `src` (`modelAssetHash`), so a changed file is never mistaken for this one. */
    hash: z.string().regex(/^[0-9a-f]{8,64}$/, 'must be a lower-case hex hash'),
    /** Counts at the last save, for listings that do not load the file. */
    vertices: z.number().int().nonnegative().optional(),
    triangles: z.number().int().nonnegative().optional(),
    /** The multires level the file holds (0 = the base mesh). */
    multiresLevel: z.number().int().min(0).max(MODEL_SCULPT_MAX_LEVEL).optional(),
    /**
     * How many sculpt edits (brush strokes, mask edits, subdivides, level steps, remeshes) the mesh has had
     * (Theme D). Each edit is one undo step that bumps it, so undo and redo in the editor say which state the
     * live mesh must walk to; absent means none yet.
     */
    revision: z.number().int().nonnegative().optional(),
    /**
     * Ids of the primitive parts this mesh was converted from (Theme B). They stay in the design, hidden,
     * so "revert to parts" and undo can bring them back.
     */
    sources: z.array(z.string().trim().min(1).max(40)).max(MODEL_MAX_PARTS).optional(),
    /** The vertex groups the file's per-vertex group indices name: one per converted source part, keeping its colour. */
    groups: z.array(z.object({ name: z.string().trim().min(1).max(MODEL_NAME_MAX), color: ModelColorSchema })).max(256).optional(),
    /**
     * The signed-distance tree this mesh was baked from (Theme C) and the bake's resolution. Present until
     * the first brush stroke, so the shape can still be edited and re-baked from the tree.
     */
    sdf: ModelSculptSdfSchema.optional(),
    /**
     * The unwrap this mesh carries (Theme F): `.mesh.bin` then holds one uv pair per vertex, with seams as split
     * vertices — so the mesh can no longer be sculpted without tearing. `model_unwrap` with `clear` welds it back.
     */
    uv: z
      .object({
        charts: z.number().int().min(1),
        /** Texels per metre (area-weighted mean and the extremes) at `textureSize`. */
        density: z.object({ mean: z.number(), min: z.number(), max: z.number() }),
        textureSize: z.number().int().min(16).max(8192),
        /** Share of the unit square the charts cover (0–1). */
        coverage: z.number().min(0).max(1),
      })
      .optional(),
    /** The hidden high-resolution sculpt part (id) a decimate or retopology made this one from — what `model_bake` bakes from by default. */
    bakeFrom: z.string().trim().min(1).max(40).optional(),
    /** Maps baked from a higher-resolution mesh onto this one (Theme F); each a `.png` beside the design. */
    maps: z
      .object({
        normal: ModelMapFileSchema.optional(),
        ao: ModelMapFileSchema.optional(),
        curvature: ModelMapFileSchema.optional(),
        cavity: ModelMapFileSchema.optional(),
      })
      .optional(),
    /**
     * The PBR material and its layer stack (Theme G): fill and paint layers over the part's colour, material and
     * baked maps, flattened to glTF's texture set. Needs an unwrapped mesh (`uv`).
     */
    pbr: ModelPbrSchema.optional(),
  }),
  /** A copy of another part (or a whole group) at this part's own transform — repeats geometry without repeating its fields. */
  z.object({ ...partBase, shape: z.literal('instance'), source: partRef }),
]);
export type ModelPart = z.infer<typeof ModelPartSchema>;

/** The shapes a part can be, in prompt order — derived from the union, so a new kind appears here by being added there. */
export const MODEL_SHAPES = ModelPartSchema.options.map((option) => option.shape.shape.value) as ModelPart['shape'][];
/** Shapes that are imported, never written by hand or offered in an "add part" menu. */
export const MODEL_IMPORTED_SHAPES: readonly ModelPart['shape'][] = ['asset', 'sculpt'];
/** The shapes a person or an LLM may author. */
export const MODEL_AUTHORED_SHAPES = MODEL_SHAPES.filter((shape) => !MODEL_IMPORTED_SHAPES.includes(shape));
export type ModelAssetPart = Extract<ModelPart, { shape: 'asset' }>;
export type ModelSculptPart = Extract<ModelPart, { shape: 'sculpt' }>;
/** Parts whose geometry is a file beside the design, resolved by content hash. */
export type ModelMeshFilePart = ModelAssetPart | ModelSculptPart;
export const isMeshFilePart = (part: ModelPart): part is ModelMeshFilePart => part.shape === 'asset' || part.shape === 'sculpt';
export type ModelPartInput = z.input<typeof ModelPartSchema>;

export const ModelSpecSchema = z.object({
  name: z.string().trim().min(1).max(MODEL_NAME_MAX).default('model'),
  description: z.string().max(500).optional(),
  parts: z.array(ModelPartSchema).min(1).max(MODEL_MAX_PARTS),
  /** What kind of thing this is — picks the bone table and the clip presets (`media-model-rig.ts`). Absent = static. */
  anatomy: ModelAnatomySchema.optional(),
  /** Bones (named from the anatomy's table), part bindings and the skin-weight falloff. */
  rig: ModelRigSchema.optional(),
  /** Clips: a generated motion kind plus parameters and additive keys; exported as glTF animations. */
  animations: z.array(ModelClipSchema).max(MODEL_MAX_CLIPS).optional(),
  /** Named points on the model (`nose_tip`, `leftHand`…), model space — they override the auto-detected landmarks (Phase 104 Theme E). */
  landmarks: z.record(z.string().trim().min(1).max(40), z.tuple([coord, coord, coord])).optional().refine((l) => !l || Object.keys(l).length <= 64, 'at most 64 landmarks'),
  /** Orthographic front/side/top cameras matched to the reference picture, so `model_compare_reference` can score against it (Phase 104 Theme H). */
  referenceViews: ReferenceViewsSchema.optional(),
});
export type ModelSpec = z.infer<typeof ModelSpecSchema>;

// --- files ---------------------------------------------------------------------

/** What the Models tab lists in its explorer and can load into the viewer. */
export const MODEL_FILE_EXTENSIONS = ['obj', 'fbx', 'glb'] as const;
export type ModelFileExtension = (typeof MODEL_FILE_EXTENSIONS)[number];

export function modelFileExtension(path: string): ModelFileExtension | null {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return path.includes('.') && (MODEL_FILE_EXTENSIONS as readonly string[]).includes(ext)
    ? (ext as ModelFileExtension)
    : null;
}

export const isModelPath = (path: string): boolean => modelFileExtension(path) !== null;

/** `a/robot.obj` → `a/robot.json`: the sidecar holding the spec beside every generated model. */
export const modelSidecarPath = (modelPath: string): string => modelPath.replace(/\.[^./]+$/, '') + '.json';

/** Written beside each generated model as `<name>.json`. */
export const ModelSidecarSchema = z.object({
  version: z.literal(1),
  /** Base name shared by the `.obj`/`.mtl`/`.fbx` trio. */
  name: z.string().min(1),
  prompt: z.string(),
  /** What the vision model said about the attached image, when there was one. */
  imageDescription: z.string().optional(),
  engine: z.string().min(1),
  /** A reference picture kept beside the design (`<stem>.ref.<ext>`) — what `model_get_reference_image` serves. */
  reference: z.string().min(1).optional(),
  spec: ModelSpecSchema,
  createdAt: z.string().min(1),
});
export type ModelSidecar = z.infer<typeof ModelSidecarSchema>;

export function parseModelSidecar(text: string): ModelSidecar | null {
  try {
    const parsed = ModelSidecarSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// --- engines -------------------------------------------------------------------

/**
 * Who writes the spec: a local Ollama model (default, free, offline) or any
 * headless agent CLI on the roster — the same two routes Docs' Ask AI uses.
 */
export const ModelEngineSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ollama'), model: z.string().min(1).max(200) }),
  z.object({ kind: z.literal('agent'), agentId: z.string().min(1), model: LoopModelSchema.optional() }),
  /**
   * Tier 1, local image-to-3D (Phase 103 Theme J): SF3D turns the attached picture into a textured mesh,
   * which lands as a design with one `asset` part — editable, riggable and exportable like any other.
   * Needs the user's licence consent and install first (`media-model-sf3d.ts`).
   */
  z.object({ kind: z.literal('sf3d'), textureSize: Sf3dTextureSizeSchema.optional(), options: Sf3dOptionsSchema.optional(), ...Sf3dRigShape }),
  /**
   * Tier 2, hosted image/text-to-3D (Phase 103 Theme K): Meshy or Tripo, with the user's own key, off by default
   * and only after the off-device notice (`media-model-hosted.ts`). Lands as an `asset` part, like SF3D.
   */
  HostedModelEngineSchema,
]);
export type ModelEngine = z.infer<typeof ModelEngineSchema>;

/** Preview-and-refine passes an iterative run gets by default, and the most a request may ask for. */
export const MODEL_ITERATIONS_DEFAULT = 10;
export const MODEL_ITERATIONS_MAX = 100;

/**
 * Agent CLIs that can run the iterative (MCP) mode — the Midnite MCP server is attached per run
 * (`--mcp-config` for Claude Code, `-c mcp_servers.*` for Codex). Every other CLI, and Ollama,
 * keeps the one-shot JSON path.
 */
export const MODEL_ITERATIVE_AGENTS = ['claude', 'codex'] as const;
export const agentIteratesModel = (agentId: string): boolean => (MODEL_ITERATIVE_AGENTS as readonly string[]).includes(agentId);

export type ModelOllamaSuggestion = {
  id: string;
  /** Approximate download size. */
  downloadGb: number;
  /** Approximate RAM to run it comfortably. */
  ramGb: number;
  note: string;
};

/** Text models that write reliable JSON — the first is the default and the recommended pull. */
export const MODEL_SUGGESTED_TEXT: readonly ModelOllamaSuggestion[] = [
  { id: 'qwen2.5-coder:7b', downloadGb: 4.7, ramGb: 6, note: 'Default — strong at structured JSON' },
  { id: 'qwen2.5-coder:3b', downloadGb: 1.9, ramGb: 3, note: 'Lightweight, simpler shapes' },
  { id: 'qwen2.5-coder:14b', downloadGb: 9.0, ramGb: 12, note: 'Best detail on a 16 GB+ Mac' },
];

/** Vision models that read an attached picture. */
export const MODEL_SUGGESTED_VISION: readonly ModelOllamaSuggestion[] = [
  { id: 'qwen2.5vl:7b', downloadGb: 6.0, ramGb: 8, note: 'Default — best description quality' },
  { id: 'gemma3:4b', downloadGb: 3.3, ramGb: 5, note: 'Lightweight, vision-capable' },
  { id: 'llava:7b', downloadGb: 4.7, ramGb: 6, note: 'Older, widely installed' },
];

export const MODEL_DEFAULT_TEXT_MODEL = MODEL_SUGGESTED_TEXT[0]!.id;
export const MODEL_DEFAULT_VISION_MODEL = MODEL_SUGGESTED_VISION[0]!.id;

/** `ollama pull <id>` — the hint shown when the daemon is up but has no suitable model. */
export const modelPullHint = (id: string): string => `ollama pull ${id}`;

export const ModelOllamaModelSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** The daemon reported `vision` in the model's capabilities. */
  vision: z.boolean(),
  /** Embedding-only models cannot write a spec. */
  embedding: z.boolean().default(false),
});
export type ModelOllamaModel = z.infer<typeof ModelOllamaModelSchema>;

export const ModelProvidersSchema = z.object({
  ollama: z.object({
    available: z.boolean(),
    reason: z.string().optional(),
    models: z.array(ModelOllamaModelSchema),
  }),
});
export type ModelProviders = z.infer<typeof ModelProvidersSchema>;

// --- generation ----------------------------------------------------------------

export const MODEL_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

export const ModelImageAttachmentSchema = z.object({
  name: z.string().min(1).max(200),
  mime: z.enum(MODEL_IMAGE_MIMES),
  /** Base64, no `data:` prefix. */
  data: z
    .string()
    .min(1)
    .max(Math.ceil((MODEL_IMAGE_MAX_BYTES * 4) / 3) + 8),
});
export type ModelImageAttachment = z.infer<typeof ModelImageAttachmentSchema>;

export const ModelGenerateRequestSchema = z
  .object({
    /** Minted by the renderer so it can cancel before the invoke resolves. */
    generationId: z.string().min(1),
    repoId: z.string().min(1),
    project: MediaProjectNameSchema,
    prompt: z.string().trim().max(MODEL_PROMPT_MAX).default(''),
    engine: ModelEngineSchema,
    /** Ollama vision model that describes `image`; main falls back to a discovered one. */
    visionModel: z.string().min(1).max(200).optional(),
    image: ModelImageAttachmentSchema.optional(),
    /** Iterative (MCP) runs only: how many preview-and-refine passes the agent gets. */
    maxIterations: z.number().int().min(1).max(MODEL_ITERATIONS_MAX).optional(),
    /** `false` forces the one-shot JSON path even for an agent that could iterate. */
    iterative: z.boolean().optional(),
    /**
     * Refine a model that already exists instead of making a new one: `path` is any file of it inside
     * `project` (its `.obj`, `.glb` or design `.json`). The agent edits that design in place, compared
     * against the source picture the model was made from (its sidecar's `reference`), and an imported
     * mesh (an SF3D `.asset.glb`) is never rewritten.
     */
    edit: z.object({ path: z.string().min(1).max(500) }).optional(),
  })
  .refine((req) => req.prompt.length > 0 || req.image !== undefined, {
    message: 'Describe the model, attach an image, or both.',
    path: ['prompt'],
  })
  .refine((req) => req.engine.kind !== 'sf3d' || req.image !== undefined, {
    message: 'SF3D turns a picture into a model — attach one.',
    path: ['image'],
  })
  .refine((req) => req.engine.kind !== 'hosted' || req.prompt.length <= HOSTED_MODEL_PROMPT_MAX, {
    message: `A hosted provider takes at most ${HOSTED_MODEL_PROMPT_MAX} characters of prompt.`,
    path: ['prompt'],
  })
  .refine((req) => req.edit === undefined || req.engine.kind === 'agent', {
    message: 'Refining a model needs an agent that can iterate (Claude Code or Codex).',
    path: ['edit'],
  })
  .refine((req) => req.edit === undefined || req.prompt.length > 0, {
    message: 'Say what to change.',
    path: ['prompt'],
  })
  .refine((req) => req.edit === undefined || req.image === undefined, {
    message: 'A refined model is compared with its own source picture — detach the new one.',
    path: ['image'],
  });
export type ModelGenerateRequest = z.infer<typeof ModelGenerateRequestSchema>;
export type ModelGenerateInput = z.input<typeof ModelGenerateRequestSchema>;

export const MODEL_GENERATE_STAGES = ['describing', 'generating', 'repairing', 'building', 'writing', 'iterating', 'remote'] as const;
export const ModelGenerateStageSchema = z.enum(MODEL_GENERATE_STAGES);
export type ModelGenerateStage = z.infer<typeof ModelGenerateStageSchema>;

export const MODEL_STAGE_LABELS: Record<ModelGenerateStage, string> = {
  describing: 'Reading the image…',
  generating: 'Designing the model…',
  repairing: 'Fixing the design…',
  building: 'Building the mesh…',
  writing: 'Writing .obj and .fbx…',
  iterating: 'Refining with the agent…',
  /** Tier 2 (Phase 103 Theme K): the provider is building it on its own servers. */
  remote: 'Generating on the provider’s servers…',
};

/** Pushed on `mstudio:media:model-progress`. */
export const ModelGenerateProgressEventSchema = z.object({
  generationId: z.string().min(1),
  repoId: z.string().min(1),
  project: MediaProjectNameSchema,
  status: z.enum(['running', 'succeeded', 'failed', 'cancelled']),
  stage: ModelGenerateStageSchema.optional(),
  /** Iterative runs: which preview-and-refine pass this is, out of the budget. */
  iteration: z.object({ n: z.number().int().min(0), max: z.number().int().min(1) }).optional(),
  /** Iterative runs with a matched reference: the latest silhouette score (0–1) and every score so far, one per comparison. */
  score: z.object({ value: z.number().min(0).max(1), history: z.array(z.number().min(0).max(1)).max(200) }).optional(),
  /** Iterative runs: the latest tool the agent called, in words ("Added 3 parts"). */
  action: z.string().optional(),
  /** Iterative runs: the `.obj` the agent is editing, so the editor can follow it live. */
  primary: z.string().optional(),
  files: z.array(z.string()),
  error: z.string().optional(),
});
export type ModelGenerateProgressEvent = z.infer<typeof ModelGenerateProgressEventSchema>;

export const ModelGenerateResultSchema = z.object({
  /** Project-relative paths: `.obj`, `.mtl`, `.fbx`, sidecar `.json`. */
  files: z.array(z.string()),
  /** The `.obj` — what the explorer selects after a run. */
  primary: z.string(),
});
export type ModelGenerateResult = z.infer<typeof ModelGenerateResultSchema>;

/** Save-as of a generated model: glTF (PBR) first, then the Wavefront and Autodesk formats. */
export const MODEL_EXPORT_FORMATS = ['obj', 'fbx', 'glb', 'fbx-ascii'] as const;
export const ModelExportFormatSchema = z.enum(MODEL_EXPORT_FORMATS);
export type ModelExportFormat = z.infer<typeof ModelExportFormatSchema>;

export const ModelExportRequestSchema = z.object({
  repoId: z.string().min(1),
  project: MediaProjectNameSchema,
  /** Any file of the trio (`.obj`, `.fbx` or the sidecar) — main resolves the spec beside it. */
  path: z.string().min(1).max(512),
  format: ModelExportFormatSchema,
  defaultDir: z.string().min(1).optional(),
  /** The edited design to export instead of the saved sidecar's — unsaved edits export too. */
  spec: ModelSpecSchema.optional(),
});
export type ModelExportRequest = z.infer<typeof ModelExportRequestSchema>;

/**
 * Persist an edited design: rewrites the sidecar's spec and re-renders the
 * `.obj`/`.mtl`/`.fbx` trio beside it under the same names.
 */
export const ModelSaveEditRequestSchema = z.object({
  repoId: z.string().min(1),
  project: MediaProjectNameSchema,
  path: z.string().min(1).max(512),
  spec: ModelSpecSchema,
});
export type ModelSaveEditRequest = z.infer<typeof ModelSaveEditRequestSchema>;
