import { useMemo, useState } from 'react';

import { addWangColor, assignWangSlot, newWangSet, readWangSets, removeWangColor, wangSlotsOf, type WangSet } from '@midnite/studio-shared';

import { LevelDialog } from './level-dialog';
import { tilesetReadOnly, type EditLevel } from './level-edit-model';

/**
 * The wangset editor (Phase 143 Theme C): a modal over one tileset to make a terrain set, name its colours and click a
 * tile's corners or edges to give them a colour: the minimum of Tiled's Terrain Sets editor, so the terrain brush is usable
 * without Tiled. It edits a draft; **Cancel** drops it, **Done** hands every changed tileset's sets to `onDone` (the editor
 * commits them as one undo step). An external tileset (one with a `source`) opens read-only.
 */

export type WangTilesetTile = { tileid: number; x: number; y: number; w: number; h: number; sheetW: number; sheetH: number };

/** The tiles of one tileset with where each sits in its image; empty when the tileset has no usable image grid. */
export function tilesetTiles(tileset: Record<string, unknown>): WangTilesetTile[] {
  const columns = Number(tileset.columns ?? 0), count = Number(tileset.tilecount ?? 0);
  const w = Number(tileset.tilewidth ?? 0), h = Number(tileset.tileheight ?? 0);
  const margin = Number(tileset.margin ?? 0), spacing = Number(tileset.spacing ?? 0);
  if (typeof tileset.image !== 'string' || columns < 1 || count < 1 || w < 1 || h < 1) return [];
  const rows = Math.ceil(count / columns);
  const sheetW = margin * 2 + columns * w + (columns - 1) * spacing, sheetH = margin * 2 + rows * h + (rows - 1) * spacing;
  return Array.from({ length: Math.min(count, 1024) }, (_, i) => ({ tileid: i, x: margin + (i % columns) * (w + spacing), y: margin + Math.floor(i / columns) * (h + spacing), w, h, sheetW, sheetH }));
}

// Each wangid slot's position on a tile, in percent: corners are dots, edges are bars.
const SLOT_BOX: Record<number, { left: string; top: string; width: string; height: string }> = {
  0: { left: '25%', top: '0', width: '50%', height: '22%' },
  1: { left: '72%', top: '0', width: '28%', height: '28%' },
  2: { left: '78%', top: '25%', width: '22%', height: '50%' },
  3: { left: '72%', top: '72%', width: '28%', height: '28%' },
  4: { left: '25%', top: '78%', width: '50%', height: '22%' },
  5: { left: '0', top: '72%', width: '28%', height: '28%' },
  6: { left: '0', top: '25%', width: '22%', height: '50%' },
  7: { left: '0', top: '0', width: '28%', height: '28%' },
};
const SLOT_NAME = ['top', 'top right', 'right', 'bottom right', 'bottom', 'bottom left', 'left', 'top left'];

export function WangsetEditor({
  level,
  images,
  initialTileset,
  onDone,
  onCancel,
}: {
  level: Pick<EditLevel, 'tilesets'>;
  images: ReadonlyArray<{ path: string; dataUrl: string }>;
  initialTileset: number;
  onDone: (changes: Array<{ tilesetIndex: number; sets: WangSet[] }>) => void;
  onCancel: () => void;
}) {
  const usable = useMemo(() => level.tilesets.map((t, i) => ({ t, i })).filter(({ t }) => tilesetTiles(t).length > 0), [level.tilesets]);
  const [tilesetIndex, setTilesetIndex] = useState(usable.some((u) => u.i === initialTileset) ? initialTileset : (usable[0]?.i ?? 0));
  const [drafts, setDrafts] = useState<Record<number, WangSet[]>>({});
  const [setIndex, setSetIndex] = useState(0);
  const [colour, setColour] = useState(1);
  const [newType, setNewType] = useState<WangSet['type']>('corner');

  const tileset = level.tilesets[tilesetIndex];
  const readOnly = tilesetReadOnly(tileset);
  const sets = drafts[tilesetIndex] ?? (tileset ? readWangSets(tileset) : []);
  const set = sets[Math.min(setIndex, sets.length - 1)];
  const active = set ? sets.indexOf(set) : -1;
  const tiles = useMemo(() => (tileset ? tilesetTiles(tileset) : []), [tileset]);
  const url = new Map(images.map((i) => [i.path, i.dataUrl]));
  const image = typeof tileset?.image === 'string' ? url.get(tileset.image) : undefined;

  const edit = (fn: (s: WangSet[]) => WangSet[]) => setDrafts((d) => ({ ...d, [tilesetIndex]: fn(d[tilesetIndex] ?? (tileset ? readWangSets(tileset) : [])) }));
  const editSet = (fn: (s: WangSet) => WangSet) => active >= 0 && edit((all) => all.map((s, i) => (i === active ? fn(s) : s)));
  const pickTileset = (i: number) => { setTilesetIndex(i); setSetIndex(0); setColour(1); };

  const clickSlot = (tileid: number, slot: number) => {
    if (readOnly || !set) return;
    const current = set.wangtiles.find((w) => w.tileid === tileid)?.wangid[slot] ?? 0;
    editSet((s) => assignWangSlot(s, tileid, slot, current === colour ? 0 : colour));
  };

  const done = () => onDone(Object.entries(drafts).map(([i, s]) => ({ tilesetIndex: Number(i), sets: s })));

  return (
    <LevelDialog title="Terrain sets" onClose={onCancel} wide>
      <div className="flex flex-col gap-3 text-xs" data-testid="wangset-editor">
        {usable.length === 0 ? <p className="text-muted-foreground">This level has no tileset with an image to edit.</p> : (
          <>
            {usable.length > 1 ? (
              <select aria-label="Tileset" value={tilesetIndex} onChange={(e) => pickTileset(Number(e.target.value))} className="rounded border border-border bg-background px-1.5 py-0.5">
                {usable.map(({ t, i }) => <option key={i} value={i}>{String(t.name ?? `Tileset ${i + 1}`)}</option>)}
              </select>
            ) : null}
            {readOnly ? <p className="text-muted-foreground" data-testid="wangset-readonly">This tileset is external, so its terrain sets are read-only here.</p> : null}
            <div className="flex flex-wrap items-center gap-2">
              {sets.length > 0 ? (
                <select aria-label="Terrain set" value={active} onChange={(e) => { setSetIndex(Number(e.target.value)); setColour(1); }} className="rounded border border-border bg-background px-1.5 py-0.5">
                  {sets.map((s, i) => <option key={i} value={i}>{s.name || `Set ${i + 1}`}</option>)}
                </select>
              ) : <span className="text-muted-foreground">No terrain sets yet.</span>}
              {!readOnly ? (
                <>
                  <select aria-label="New set type" value={newType} onChange={(e) => setNewType(e.target.value as WangSet['type'])} className="rounded border border-border bg-background px-1.5 py-0.5">
                    <option value="corner">Corner</option>
                    <option value="edge">Edge</option>
                    <option value="mixed">Mixed</option>
                  </select>
                  <button type="button" className="rounded border border-border px-2 py-0.5" onClick={() => { edit((all) => [...all, newWangSet(`Terrain ${all.length + 1}`, newType)]); setSetIndex(sets.length); setColour(1); }}>New set</button>
                  {set ? <button type="button" className="rounded border border-border px-2 py-0.5" onClick={() => { edit((all) => all.filter((_, i) => i !== active)); setSetIndex(0); setColour(1); }}>Delete set</button> : null}
                </>
              ) : null}
            </div>
            {set ? (
              <div className="flex flex-col gap-3 md:flex-row">
                <div className="flex w-56 shrink-0 flex-col gap-1.5" data-testid="wangset-colours">
                  <input aria-label="Set name" disabled={readOnly} value={set.name} onChange={(e) => editSet((s) => ({ ...s, name: e.target.value }))} className="rounded border border-border bg-background px-1.5 py-0.5" />
                  <div role="radiogroup" aria-label="Colour to assign" className="flex flex-col gap-1">
                    {set.colors.map((c, i) => (
                      <div key={i} className={`flex items-center gap-1 rounded border px-1 py-0.5 ${colour === i + 1 ? 'border-primary' : 'border-border'}`}>
                        <button type="button" role="radio" aria-checked={colour === i + 1} aria-label={`Use colour ${i + 1}`} onClick={() => setColour(i + 1)} className="size-4 shrink-0 rounded-sm border border-border" style={{ background: c.color }} />
                        <input aria-label={`Colour ${i + 1} name`} disabled={readOnly} value={c.name} onChange={(e) => editSet((s) => ({ ...s, colors: s.colors.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) }))} className="min-w-0 flex-1 bg-transparent" />
                        <input type="color" aria-label={`Colour ${i + 1} swatch`} disabled={readOnly} value={/^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#808080'} onChange={(e) => editSet((s) => ({ ...s, colors: s.colors.map((x, k) => (k === i ? { ...x, color: e.target.value } : x)) }))} className="size-5 shrink-0 bg-transparent" />
                        {!readOnly && set.colors.length > 1 ? <button type="button" aria-label={`Remove colour ${i + 1}`} onClick={() => { editSet((s) => removeWangColor(s, i + 1)); setColour(1); }}>×</button> : null}
                      </div>
                    ))}
                  </div>
                  {!readOnly ? <button type="button" className="self-start rounded border border-border px-2 py-0.5" onClick={() => editSet((s) => addWangColor(s))}>Add colour</button> : null}
                  <p className="text-muted-foreground">Click a {set.type === 'edge' ? 'edge' : set.type === 'corner' ? 'corner' : 'corner or edge'} of a tile to give it the chosen colour; click again to clear it.</p>
                </div>
                <div className="flex max-h-[60vh] flex-1 flex-wrap content-start gap-1 overflow-auto" data-testid="wangset-tiles">
                  {tiles.map((t) => {
                    const scale = Math.max(1, Math.min(4, 48 / Math.max(t.w, t.h)));
                    const wid = set.wangtiles.find((w) => w.tileid === t.tileid)?.wangid;
                    return (
                      <div key={t.tileid} className="relative shrink-0 ring-1 ring-border" style={{ width: t.w * scale, height: t.h * scale, backgroundImage: image ? `url("${image}")` : undefined, backgroundSize: `${t.sheetW * scale}px ${t.sheetH * scale}px`, backgroundPosition: `${-t.x * scale}px ${-t.y * scale}px`, imageRendering: 'pixelated' }}>
                        {wangSlotsOf(set.type).map((slot) => {
                          const c = wid?.[slot] ?? 0;
                          return (
                            <button
                              key={slot}
                              type="button"
                              disabled={readOnly}
                              aria-label={`Tile ${t.tileid} ${SLOT_NAME[slot]}`}
                              aria-pressed={c > 0}
                              data-colour={c}
                              onClick={() => clickSlot(t.tileid, slot)}
                              className="absolute border border-white/40 hover:border-white"
                              style={{ ...SLOT_BOX[slot], background: c > 0 ? (set.colors[c - 1]?.color ?? '#808080') : 'rgba(0,0,0,0.15)', opacity: c > 0 ? 0.9 : 0.6 }}
                            />
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded border border-border px-3 py-1" onClick={onCancel}>{readOnly ? 'Close' : 'Cancel'}</button>
          {!readOnly ? <button type="button" className="rounded bg-primary px-3 py-1 text-primary-foreground" onClick={done}>Done</button> : null}
        </div>
      </div>
    </LevelDialog>
  );
}
