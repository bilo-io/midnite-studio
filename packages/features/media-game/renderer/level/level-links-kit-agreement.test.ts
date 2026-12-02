// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { addObject, createEditState, serialise } from './level-edit-model';
import { levelLinks as editorLinks, setLink } from './level-links';
import { buildBlankLevel } from './new-scene-model';

/**
 * Phase 142 Theme E: what the editor's link tool writes is what the kit reads. The editor's own `setLink` makes the
 * level; the kit's `levelLinks` and `resolveLink` must then agree with the editor's `levelLinks` on it.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped JS modules
const load = async (): Promise<{ links: any; level: any }> => ({
  // @ts-expect-error TS7016: the kit is plain JS with no declaration file
  links: await import('../../../../../templates/media-game/kit/core/level-links.js'),
  // @ts-expect-error TS7016: the kit is plain JS with no declaration file
  level: await import('../../../../../templates/media-game/kit/core/level.js'),
});

describe('the link tool and the kit read the same links (Phase 142 Theme E)', () => {
  it('editor setLink → kit levelLinks / resolveLink', async () => {
    let s = createEditState(buildBlankLevel({ width: 20, height: 20, tilewidth: 32, tileheight: 32, orientation: 'orthogonal', baseLayer: null }));
    const layerId = s.level.layers[0]!.id!;
    s = addObject(s, layerId, { type: 'switch', x: 32, y: 32 });
    const sw = s.selection!;
    s = addObject(s, layerId, { type: 'door', x: 96, y: 32 });
    const door = s.selection!;
    s = setLink(s, sw, 'door', door.objectId);
    const level = serialise(s);
    const { links, level: kit } = await load();
    expect(links.levelLinks(level)).toEqual(editorLinks(s.level).map((l) => ({ from: l.from.objectId, field: l.field, to: l.to })));
    const entities = kit.levelEntities(level);
    const kitSwitch = entities.find((e: { id: number }) => e.id === sw.objectId);
    expect(links.resolveLink(entities, kitSwitch, 'door')?.id).toBe(door.objectId);
  });
});
