// vitest/jsdom: DOM roles and one-undo-step commit; the editor needs no real layout.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readWangSets } from '@midnite/studio-shared';

import { beginStroke, createEditState, endStroke, setTilesetWangsets, undo, type EditLevel } from './level-edit-model';
import { buildBlankLevel } from './new-scene-model';
import { WangsetEditor } from './wangset-editor';

afterEach(cleanup);
vi.mock('../chrome', () => ({ useOccludeWhile: () => undefined }));

const tileset = (extra: Record<string, unknown> = {}) => ({ firstgid: 1, name: 'ground', image: 'g.png', columns: 2, tilecount: 4, tilewidth: 16, tileheight: 16, margin: 0, spacing: 0, ...extra });
const levelWith = (tilesets: Array<Record<string, unknown>>): EditLevel => ({ ...buildBlankLevel({ width: 4, height: 4, tilewidth: 16, tileheight: 16, orientation: 'orthogonal', baseLayer: 'ground' }), tilesets });

describe('WangsetEditor', () => {
  it('C1: creating a set and clicking a corner reports the right wangid slot on Done', () => {
    const onDone = vi.fn();
    render(<WangsetEditor level={levelWith([tileset()])} images={[]} initialTileset={0} onDone={onDone} onCancel={() => undefined} />);
    fireEvent.click(screen.getByText('New set'));
    fireEvent.click(screen.getByLabelText('Tile 2 top right'));
    fireEvent.click(screen.getByText('Done'));
    const [{ tilesetIndex, sets }] = onDone.mock.calls[0]![0];
    expect(tilesetIndex).toBe(0);
    expect(sets).toHaveLength(1);
    expect(sets[0].type).toBe('corner');
    expect(sets[0].wangtiles).toEqual([{ tileid: 2, wangid: [0, 1, 0, 0, 0, 0, 0, 0] }]);
  });

  it('C2: Cancel hands nothing back, and Done commits as one undo step', () => {
    const onDone = vi.fn(), onCancel = vi.fn();
    render(<WangsetEditor level={levelWith([tileset()])} images={[]} initialTileset={0} onDone={onDone} onCancel={onCancel} />);
    fireEvent.click(screen.getByText('New set'));
    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();

    const s0 = createEditState(levelWith([tileset()]));
    const sets = [{ name: 'a', type: 'corner' as const, tile: -1, colors: [{ name: 'c', color: '#fff', tile: -1, probability: 1 }], wangtiles: [{ tileid: 0, wangid: [0, 1, 0, 0, 0, 0, 0, 0] }] }];
    const s1 = endStroke(setTilesetWangsets(beginStroke(s0), 0, sets));
    expect(readWangSets(s1.level.tilesets[0])).toHaveLength(1);
    expect(s1.past.length).toBe(s0.past.length + 1);
    expect(undo(s1).level).toBe(s0.level);
  });

  it('C3: an external tileset opens read-only and cannot be written', () => {
    const external = tileset({ source: 'ground.tsj', wangsets: [{ name: 'x', type: 'corner', tile: -1, colors: [{ name: 'c', color: '#fff', tile: -1, probability: 1 }], wangtiles: [] }] });
    render(<WangsetEditor level={levelWith([external])} images={[]} initialTileset={0} onDone={() => undefined} onCancel={() => undefined} />);
    expect(screen.getByTestId('wangset-readonly')).toBeTruthy();
    expect(screen.queryByText('Done')).toBeNull();
    expect((screen.getByLabelText('Tile 0 top left') as HTMLButtonElement).disabled).toBe(true);
    const s = createEditState(levelWith([external]));
    expect(setTilesetWangsets(s, 0, [])).toBe(s);
  });

  it('keeps a hand-written wangset that does not parse, and an old tileset without wangsets is untouched', () => {
    const odd = tileset({ wangsets: [{ weird: true }] });
    const s = createEditState(levelWith([odd]));
    const next = setTilesetWangsets(s, 0, []);
    expect(next).toBe(s);
    const plain = createEditState(levelWith([tileset()]));
    expect(setTilesetWangsets(plain, 0, [])).toBe(plain);
  });
});
