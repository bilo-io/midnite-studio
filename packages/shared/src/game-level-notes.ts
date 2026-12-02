import { z } from 'zod';

import { GameSceneNameSchema } from './media-game';

/**
 * Comment pins (Phase 145 Theme D): `levels/<scene>.notes.json` beside the level. A pin is a note at a point on the map,
 * optionally anchored to an object (it then follows the object). The notes live in their own file so the level's own
 * content never changes, and `levels.list` (which lists `.tmj` only) never sees them. Pure; no node, no electron.
 */
export const GAME_NOTES_EXT = '.notes.json';
export const GAME_NOTES_MAX_BYTES = 1024 * 1024;
export const GAME_PIN_TEXT_MAX = 2000;

export const LevelPinSchema = z.object({
  id: z.string().min(1),
  /** Object coordinates (map pixels), the same space as the level's objects. */
  x: z.number().finite(),
  y: z.number().finite(),
  text: z.string().max(GAME_PIN_TEXT_MAX),
  author: z.string(),
  /** ISO 8601. */
  createdAt: z.string(),
  resolved: z.boolean().optional(),
  /** When set, the pin sits on this object and moves with it; x, y are the fallback when the object is gone. */
  objectId: z.number().int().optional(),
});
export type LevelPin = z.infer<typeof LevelPinSchema>;

export const LevelNotesSchema = z.object({ version: z.literal(1), pins: z.array(LevelPinSchema) });
export type LevelNotes = z.infer<typeof LevelNotesSchema>;

export const EMPTY_LEVEL_NOTES: LevelNotes = { version: 1, pins: [] };

/** A notes file read loosely: anything unreadable is no pins, and a bad pin is dropped rather than failing the rest. */
export function parseLevelNotes(raw: unknown): LevelNotes {
  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { pins?: unknown }).pins)) return EMPTY_LEVEL_NOTES;
  const pins: LevelPin[] = [];
  for (const p of (raw as { pins: unknown[] }).pins) {
    const parsed = LevelPinSchema.safeParse(p);
    if (parsed.success) pins.push(parsed.data);
  }
  return { version: 1, pins };
}

export const addPin = (notes: LevelNotes, pin: LevelPin): LevelNotes => ({ version: 1, pins: [...notes.pins, pin] });
export const removePin = (notes: LevelNotes, id: string): LevelNotes => ({ version: 1, pins: notes.pins.filter((p) => p.id !== id) });
export const setPinResolved = (notes: LevelNotes, id: string, resolved: boolean): LevelNotes => ({
  version: 1,
  pins: notes.pins.map((p) => {
    if (p.id !== id) return p;
    const { resolved: _old, ...rest } = p;
    return resolved ? { ...rest, resolved: true } : rest;
  }),
});
export const setPinText = (notes: LevelNotes, id: string, text: string): LevelNotes => ({ version: 1, pins: notes.pins.map((p) => (p.id === id ? { ...p, text } : p)) });

/** Resolved pins hide unless asked for (D3). */
export const visiblePins = (notes: LevelNotes, showResolved: boolean): LevelPin[] => notes.pins.filter((p) => showResolved || p.resolved !== true);

type LooseLevel = { layers?: ReadonlyArray<{ objects?: ReadonlyArray<{ id: number; x: number; y: number }> }> };

/** Where a pin is drawn: on its object when it has one that still exists (D2), else at its own point. */
export function pinPosition(pin: LevelPin, level: LooseLevel): { x: number; y: number } {
  if (pin.objectId !== undefined) {
    for (const layer of level.layers ?? []) {
      const o = layer.objects?.find((candidate) => candidate.id === pin.objectId);
      if (o) return { x: o.x, y: o.y };
    }
  }
  return { x: pin.x, y: pin.y };
}

export const GameLevelNotesGetRequestSchema = z.object({ gameId: z.string().min(1), scene: GameSceneNameSchema });
/** The scene's pins; a scene with no notes file answers with none. */
export const GameLevelNotesGetResultSchema = z.object({ notes: LevelNotesSchema });
export type GameLevelNotesGetResult = z.infer<typeof GameLevelNotesGetResultSchema>;
export const GameLevelNotesSetRequestSchema = z.object({
  gameId: z.string().min(1),
  scene: GameSceneNameSchema,
  notes: LevelNotesSchema,
  /** The commit message's verb, e.g. "Add pin"; the file name is appended. */
  summary: z.string().max(120).optional(),
});
export const GameLevelNotesSetResultSchema = z.object({ sha: z.string().nullable() });
export type GameLevelNotesSetResult = z.infer<typeof GameLevelNotesSetResultSchema>;
