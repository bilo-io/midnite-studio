import { gidDrawFlags } from '@midnite/studio-shared';

type TileCtx = Pick<CanvasRenderingContext2D, 'drawImage' | 'save' | 'restore' | 'translate' | 'scale' | 'transform'>;

/**
 * Draw one tile of `image` into `dst`, honouring Tiled's flip bits in `rawGid` (Phase 143 Theme D). An unflagged gid is one
 * plain `drawImage`, exactly as before; a flipped one mirrors about the tile's centre with a negative scale, and a diagonal
 * flip (a transpose applied first) goes through `transform`.
 */
export function drawTile(ctx: TileCtx, image: CanvasImageSource, src: { x: number; y: number; w: number; h: number }, dst: { x: number; y: number; w: number; h: number }, rawGid: number): void {
  const { flipH, flipV, flipD } = gidDrawFlags(rawGid);
  if (!flipH && !flipV && !flipD) {
    ctx.drawImage(image, src.x, src.y, src.w, src.h, dst.x, dst.y, dst.w, dst.h);
    return;
  }
  const sx = flipH ? -1 : 1, sy = flipV ? -1 : 1;
  ctx.save();
  ctx.translate(dst.x + dst.w / 2, dst.y + dst.h / 2);
  if (flipD) ctx.transform(0, sy, sx, 0, 0, 0);
  else ctx.scale(sx, sy);
  ctx.drawImage(image, src.x, src.y, src.w, src.h, -dst.w / 2, -dst.h / 2, dst.w, dst.h);
  ctx.restore();
}
