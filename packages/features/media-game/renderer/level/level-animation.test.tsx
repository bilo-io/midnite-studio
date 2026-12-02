// vitest/jsdom: editing a tile's animation frames and the reduced-motion rule (Phase 143 Theme F); the canvas is faked, so no
// browser capability is needed.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createEditState, setTileAnimation, undo, type EditLevel } from './level-edit-model';
import { buildBlankLevel } from './new-scene-model';
import { TileAnimationEditor } from './tile-animation-editor';

const withTileset = (extra: Record<string, unknown> = {}): EditLevel => {
  const base = buildBlankLevel({ width: 3, height: 3, tilewidth: 16, tileheight: 16, orientation: 'orthogonal', baseLayer: 'ground' });
  return { ...base, tilesets: [{ firstgid: 1, name: 'a', image: 'a.png', tilewidth: 16, tileheight: 16, columns: 4, tilecount: 8, ...extra }] };
};

beforeEach(() => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null));
afterEach(() => vi.restoreAllMocks());

describe('setTileAnimation', () => {
  it('F3: writes tiles[].animation as one undo step, clears it, and refuses an external tileset', () => {
    const s0 = createEditState(withTileset());
    const s1 = setTileAnimation(s0, 0, 2, [{ tileid: 2, duration: 100 }, { tileid: 3, duration: 100 }]);
    expect(s1.level.tilesets[0]!.tiles).toEqual([{ id: 2, animation: [{ tileid: 2, duration: 100 }, { tileid: 3, duration: 100 }] }]);
    expect(undo(s1).level).toBe(s0.level);
    expect('tiles' in setTileAnimation(s1, 0, 2, []).level.tilesets[0]!).toBe(false);
    expect(setTileAnimation(s0, 0, 2, [])).toBe(s0);
    const ext = createEditState({ ...withTileset(), tilesets: [{ firstgid: 1, source: 'x.tsx' }] });
    expect(setTileAnimation(ext, 0, 0, [{ tileid: 1, duration: 10 }])).toBe(ext);
  });

  it('an old tileset without tiles loads and saves untouched', () => {
    const level = withTileset();
    expect(createEditState(level).level.tilesets[0]).toBe(level.tilesets[0]);
  });
});

describe('TileAnimationEditor', () => {
  it('adds, edits and removes frames through onChange', () => {
    const onChange = vi.fn();
    render(<TileAnimationEditor tileId={2} frames={[{ tileid: 2, duration: 100 }]} readOnly={false} onChange={onChange} />);
    fireEvent.click(screen.getByTestId('tile-animation-add'));
    expect(onChange).toHaveBeenLastCalledWith([{ tileid: 2, duration: 100 }, { tileid: 2, duration: 100 }]);
    fireEvent.change(screen.getByLabelText('Frame 1 duration (ms)'), { target: { value: '250' } });
    expect(onChange).toHaveBeenLastCalledWith([{ tileid: 2, duration: 250 }]);
    fireEvent.click(screen.getByLabelText('Remove frame 1'));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});

describe('LevelCanvas animation clock', () => {
  const mount = async () => {
    const { LevelCanvas } = await import('./level-canvas');
    const level = withTileset({ tiles: [{ id: 0, animation: [{ tileid: 0, duration: 100 }, { tileid: 1, duration: 100 }] }] });
    return render(<LevelCanvas level={level} images={[]} selection={null} hoverEnabled={false} preview={null} onPointer={() => {}} onKeyDown={() => {}} label="Level" />);
  };

  it('F2: under reduced motion no animation frame is requested', async () => {
    document.documentElement.dataset.motion = 'reduced';
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    const view = await mount();
    expect(raf).not.toHaveBeenCalled();
    view.unmount();
    delete document.documentElement.dataset.motion;
  });

  it('plays when motion is allowed', async () => {
    document.documentElement.dataset.motion = 'full';
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    const view = await mount();
    expect(raf).toHaveBeenCalled();
    view.unmount();
    delete document.documentElement.dataset.motion;
  });
});
