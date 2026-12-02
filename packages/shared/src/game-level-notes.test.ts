import { describe, expect, it } from 'vitest';

import { addPin, EMPTY_LEVEL_NOTES, GAME_NOTES_EXT, parseLevelNotes, pinPosition, removePin, setPinResolved, visiblePins, type LevelPin } from './game-level-notes';

const pin = (over: Partial<LevelPin> = {}): LevelPin => ({ id: 'p1', x: 10, y: 20, text: 'check this', author: 'bilo', createdAt: '2026-12-02T10:00:00Z', ...over });

describe('level notes', () => {
  it('reads anything unreadable as no pins and drops only the bad pin', () => {
    expect(parseLevelNotes(null)).toEqual(EMPTY_LEVEL_NOTES);
    expect(parseLevelNotes({ version: 1 })).toEqual(EMPTY_LEVEL_NOTES);
    expect(parseLevelNotes({ version: 1, pins: [pin(), { id: 3 }] }).pins).toHaveLength(1);
  });
  it('adds, resolves and removes without touching the others', () => {
    let n = addPin(addPin(EMPTY_LEVEL_NOTES, pin()), pin({ id: 'p2' }));
    n = setPinResolved(n, 'p1', true);
    expect(n.pins[0]!.resolved).toBe(true);
    expect(n.pins[1]!.resolved).toBeUndefined();
    expect(setPinResolved(n, 'p1', false).pins[0]).not.toHaveProperty('resolved');
    expect(removePin(n, 'p1').pins.map((p) => p.id)).toEqual(['p2']);
  });
  it('hides resolved pins by default (D3)', () => {
    const n = { version: 1 as const, pins: [pin(), pin({ id: 'p2', resolved: true })] };
    expect(visiblePins(n, false).map((p) => p.id)).toEqual(['p1']);
    expect(visiblePins(n, true)).toHaveLength(2);
  });
  it('a pin with an objectId moves with the object (D2) and falls back when it is gone', () => {
    const level = { layers: [{ objects: [{ id: 7, x: 100, y: 200 }] }] };
    expect(pinPosition(pin({ objectId: 7 }), level)).toEqual({ x: 100, y: 200 });
    expect(pinPosition(pin({ objectId: 7 }), { layers: [{ objects: [{ id: 7, x: 300, y: 400 }] }] })).toEqual({ x: 300, y: 400 });
    expect(pinPosition(pin({ objectId: 9 }), level)).toEqual({ x: 10, y: 20 });
    expect(pinPosition(pin(), level)).toEqual({ x: 10, y: 20 });
  });
  it('the notes extension is not the level extension', () => {
    expect(GAME_NOTES_EXT.endsWith('.tmj')).toBe(false);
  });
});
