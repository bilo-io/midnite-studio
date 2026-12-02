import type { TileFrame } from '@midnite/studio-shared';

/**
 * The tile inspector's frame editor (Phase 143 Theme F): the selected tile's Tiled `animation` as rows of
 * `tile id` + `ms`, with add and remove. Every edit hands the whole new list up; the edit model writes it in Tiled's own
 * `[{ tileid, duration }]` shape.
 */
export function TileAnimationEditor({ tileId, frames, readOnly, onChange }: { tileId: number; frames: readonly TileFrame[]; readOnly: boolean; onChange: (frames: TileFrame[]) => void }) {
  const set = (i: number, patch: Partial<TileFrame>) => onChange(frames.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <div className="flex flex-col gap-1" data-testid="tile-animation">
      <span className="text-muted-foreground">Animation of tile {tileId}{frames.length === 0 ? ' (none)' : ''}</span>
      {frames.map((f, i) => (
        <div key={i} className="flex items-center gap-1">
          <input
            type="number"
            min={0}
            aria-label={`Frame ${i + 1} tile`}
            className="w-16 rounded border border-border bg-background px-1"
            value={f.tileid}
            disabled={readOnly}
            onChange={(e) => { const n = Math.trunc(Number(e.target.value)); if (Number.isFinite(n) && n >= 0) set(i, { tileid: n }); }}
          />
          <input
            type="number"
            min={1}
            aria-label={`Frame ${i + 1} duration (ms)`}
            className="w-16 rounded border border-border bg-background px-1"
            value={f.duration}
            disabled={readOnly}
            onChange={(e) => { const n = Math.round(Number(e.target.value)); if (Number.isFinite(n) && n >= 1) set(i, { duration: n }); }}
          />
          <span className="text-muted-foreground">ms</span>
          <button type="button" aria-label={`Remove frame ${i + 1}`} disabled={readOnly} className="rounded border border-border px-1" onClick={() => onChange(frames.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button
        type="button"
        data-testid="tile-animation-add"
        disabled={readOnly}
        className="self-start rounded border border-border px-2 py-0.5"
        onClick={() => onChange([...frames, frames.length === 0 ? { tileid: tileId, duration: 100 } : { ...frames[frames.length - 1]! }])}
      >
        Add frame
      </button>
    </div>
  );
}
