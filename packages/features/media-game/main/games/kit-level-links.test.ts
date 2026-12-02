// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * Phase 142 Theme E: the kit's link readers, imported straight from `templates/media-game/kit/core/` like
 * `kit-level.test.ts`. Plain JS, no browser capability needed.
 */
const templates = resolve(__dirname, '../../../../../templates/media-game');
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped JS module
const load = async (file: string): Promise<any> => import(pathToFileURL(join(templates, 'kit/core', file)).href);

const obj = (id: number, type: string, props: Array<[string, unknown, string?]> = []) => ({
  id, name: `${type}${id}`, type, x: id * 32, y: 0, width: 0, height: 0,
  properties: props.map(([name, value, t]) => ({ name, type: t ?? 'object', value })),
});
const mapOf = (objects: unknown[]) => ({ type: 'map', width: 10, height: 10, tilewidth: 32, tileheight: 32, layers: [{ id: 1, type: 'objectgroup', name: 'objects', objects }] });

describe('levelLinks and resolveLink', () => {
  it('E1: resolveLink finds the target by id and returns null for 0 or a missing id', async () => {
    const { levelLinks, resolveLink } = await load('level-links.js');
    const { levelEntities } = await load('level.js');
    const map = mapOf([obj(1, 'switch', [['door', 2]]), obj(2, 'door'), obj(3, 'switch', [['door', 0]]), obj(4, 'switch', [['door', 99]]), obj(5, 'enemy', [['hp', 30, 'int']])]);
    const entities = levelEntities(map);
    const by = (id: number) => entities.find((e: { id: number }) => e.id === id);
    expect(resolveLink(entities, by(1), 'door')?.id).toBe(2);
    expect(resolveLink(entities, by(3), 'door')).toBeNull();
    expect(resolveLink(entities, by(4), 'door')).toBeNull();
    expect(resolveLink(entities, by(5), 'hp')).toBeNull();
    expect(resolveLink(entities, null, 'door')).toBeNull();
    // 0 and non-object properties are not links; a dangling id still is (the editor flags it).
    expect(levelLinks(map)).toEqual([{ from: 1, field: 'door', to: 2 }, { from: 4, field: 'door', to: 99 }]);
  });

  it('a level saved before links (no object properties) has none', async () => {
    const { levelLinks } = await load('level-links.js');
    expect(levelLinks(mapOf([obj(1, 'prop'), obj(2, 'enemy', [['hp', 30, 'int']])]))).toEqual([]);
    expect(levelLinks({})).toEqual([]);
    expect(levelLinks(null)).toEqual([]);
  });

  it('E2: a starter level whose switch links a door opens it', async () => {
    const { linkedOpen } = await load('level-links.js');
    const { levelEntities } = await load('level.js');
    const starter = JSON.parse(await readFile(join(templates, 'genres/shooter/levels/level.tmj'), 'utf8'));
    const objects = starter.layers.find((l: { type: string }) => l.type === 'objectgroup').objects;
    const top = Math.max(...objects.map((o: { id: number }) => o.id));
    const withDoor = { ...starter, layers: starter.layers.map((l: { type: string; objects?: unknown[] }) => (l.type === 'objectgroup' ? { ...l, objects: [...l.objects!, obj(top + 1, 'door'), obj(top + 2, 'switch', [['door', top + 1]])] } : l)) };
    const entities = levelEntities(withDoor);
    const door = entities.find((e: { id: number }) => e.id === top + 1);
    expect(linkedOpen(entities, door, new Set())).toBe(false);
    expect(linkedOpen(entities, door, new Set([top + 2]))).toBe(true);
    // A door nothing links to never opens by switch, so an unlinked starter plays as before.
    const plain = levelEntities(starter);
    expect(linkedOpen(plain, plain[0], new Set([plain[0].id]))).toBe(false);
  });

  it('all switches linking a door must be on', async () => {
    const { linkedOpen } = await load('level-links.js');
    const { levelEntities } = await load('level.js');
    const entities = levelEntities(mapOf([obj(1, 'door'), obj(2, 'switch', [['door', 1]]), obj(3, 'switch', [['door', 1]])]));
    expect(linkedOpen(entities, entities[0], [2])).toBe(false);
    expect(linkedOpen(entities, entities[0], [2, 3])).toBe(true);
  });
});
