/** Clean SVG serialization and 2x DPR PNG raster export for plot cells (Phase 158 Theme D). */

function parseViewBox(svg: SVGSVGElement): { width: number; height: number } {
  const raw = svg.getAttribute('viewBox');
  if (raw) {
    const parts = raw.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3]) && parts[2]! > 0 && parts[3]! > 0) {
      return { width: parts[2]!, height: parts[3]! };
    }
  }
  const rect = svg.getBoundingClientRect();
  return {
    width: rect.width > 0 ? Math.round(rect.width) : 640,
    height: rect.height > 0 ? Math.round(rect.height) : 360,
  };
}

/** Clones the SVG element into a standalone XML string with explicit `xmlns`, `width`, and `height`. */
export function serializePlotSvg(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const { width, height } = parseViewBox(svg);
  if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  // Ensure exported SVG uses explicit readable colors rather than inheriting `currentColor`.
  if (!clone.getAttribute('color')) {
    const computed = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(svg).color : '';
    clone.setAttribute('color', computed || '#18181b');
  }
  const xml = new XMLSerializer().serializeToString(clone);
  return xml.startsWith('<?xml') ? xml : `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportPlotSvg(svg: SVGSVGElement, filename = 'plot.svg'): string {
  const xml = serializePlotSvg(svg);
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, filename);
  return xml;
}

export async function exportPlotPng(svg: SVGSVGElement, filename = 'plot.png', scale = 2): Promise<void> {
  const { width, height } = parseViewBox(svg);
  const xml = serializePlotSvg(svg);
  const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to rasterize SVG plot'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is unavailable');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!pngBlob) throw new Error('Failed to encode PNG blob');
    triggerDownload(pngBlob, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}
