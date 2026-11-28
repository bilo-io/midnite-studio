// vitest/jsdom: Phase 142 Theme B — the typed inspector's controls (DOM roles and text only).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { entitySchemaFor } from '@midnite/studio-shared';

import { createEditState, type LevelObject } from './level-edit-model';
import { TypedFields } from './level-fields';
import { buildBlankLevel } from './new-scene-model';

afterEach(cleanup);
const level = createEditState(buildBlankLevel({ width: 4, height: 4, tilewidth: 32, tileheight: 32, orientation: 'orthogonal', baseLayer: 'ground' })).level;
const enemy = (id: number, speed?: number): LevelObject => ({ id, name: '', type: 'enemy', x: 0, y: 0, properties: speed === undefined ? [] : [{ name: 'speed', type: 'float', value: speed }] });
const view = (objects: LevelObject[], onSet = vi.fn()) =>
  render(<TypedFields objects={objects} schema={entitySchemaFor(null, 'enemy')!} level={level} assets={{}} readOnly={false} onSet={onSet} />);

describe('TypedFields', () => {
  it('B1/B2: speed has a bounded slider; 25 is kept and flagged', () => {
    const onSet = vi.fn();
    view([enemy(1, 25)], onSet);
    expect(screen.getByLabelText('speed slider').getAttribute('max')).toBe('20');
    expect(screen.getByTestId('field-issue').textContent).toBe('speed must be at most 20');
    fireEvent.change(screen.getByLabelText('speed'), { target: { value: '30' } });
    fireEvent.blur(screen.getByLabelText('speed'));
    expect(onSet).toHaveBeenCalledWith('speed', { name: 'speed', type: 'float', value: 30 });
  });
  it('B5: differing speeds show an em dash', () => {
    view([enemy(1, 2), enemy(2, 5)]);
    expect(screen.getByLabelText('speed').getAttribute('placeholder')).toBe('—');
  });
});
