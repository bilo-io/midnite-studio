import { describe, expect, it } from 'vitest';

import type { ScienceCell, ScienceNotebook } from '@midnite/studio-shared';

import { runNotebook } from '../compute/evaluate';
import { escapeInline, exportHtml, exportJsonBundle, exportMarkdown, hillFormula } from './export-notebook';
import { importJson, importMarkdown } from './import-notebook';

const WATER = '3\nwater\nO 0 0 0.117\nH 0 0.757 -0.471\nH 0 -0.757 -0.471\n';
const XSS = '<img src=x onerror=alert(1)><script>alert(2)</script>';

const notebook = (cells: ScienceCell[], title = 'Lab'): ScienceNotebook => ({
  version: 2,
  id: 'nb-aaaaaaaaaaaa',
  title,
  discipline: 'physics',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  cells,
});

const table: ScienceCell = { kind: 'table', id: 'c-tttttttt', name: 'Runs', columns: ['t', 'note'], rows: [[1, 'a|b'], [2, null], [3, '<b>_x_</b>']] };
const all: ScienceCell[] = [
  { kind: 'markdown', id: 'c-aaaaaaaa', source: 'Energy $E = mc^2$ and **bold**' },
  { kind: 'compute', id: 'c-bbbbbbbb', source: 'm = 2\nm * 3\nnope(' },
  { kind: 'plot', id: 'c-cccccccc', series: [{ expr: 'm * x', label: 'line' }], x: { min: 0, max: 1 }, y: 'auto', title: 'Slope', fit: { kind: 'linear', seriesIndex: 0 } },
  { kind: 'plot', id: 'c-dddddddd', series: [{ expr: 'x' }], x: { min: 0, max: 1 }, y: 'auto', mode: 'scatter', dataSource: { tableCellId: 'c-tttttttt', xColumn: 't', yColumns: ['t'] } },
  table,
  { kind: 'molecule', id: 'c-eeeeeeee', name: 'Water', format: 'xyz', text: WATER },
  { kind: 'simulation', id: 'c-ffffffff', scenarioId: 'sim-aaaaaaaaaaaa', simKind: 'life', title: 'Glider', seed: 7, paramsSnapshot: { density: 0.3, wrap: true }, notes: 'Steady' },
];
const run = runNotebook(all);

/** The page as a browser would build it. */
const dom = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('exportMarkdown', () => {
  const md = exportMarkdown(notebook(all), run);

  it('writes text as typed, and calculations with their answers', () => {
    expect(md.startsWith('# Lab\n\nEnergy $E = mc^2$ and **bold**\n\n```compute\nm = 2\nm * 3\nnope(\n```\n\n```result\nm = 2\n6\nLine 3: ')).toBe(true);
  });

  it('writes a table with its text escaped', () => {
    expect(md).toContain('**Runs**\n\n| t | note |\n| ---: | --- |\n| 1 | a\\|b |\n| 2 |  |\n| 3 | \\<b\\>\\_x\\_\\</b\\> |');
  });

  it('embeds each plot as an SVG picture', () => {
    const uris = [...md.matchAll(/!\[([^\]]*)\]\(data:image\/svg\+xml;base64,([^)]+)\)/g)];
    expect(uris.map((m) => m[1])).toEqual(['Slope', 'Plot']);
    for (const [, , data] of uris) {
      const svg = new DOMParser().parseFromString(atob(data!), 'image/svg+xml');
      expect(svg.querySelector('parsererror')).toBeNull();
      expect(svg.documentElement.getAttribute('width')).toBe('640');
    }
    expect(md).toContain('R² = 1.0000');
  });

  it('summarises a molecule and a simulation', () => {
    expect(md).toContain('**Water**\n\n- Format: XYZ\n- Formula: H2O\n- Atoms: 3\n- Bonds: 2');
    expect(md).toContain('| Kind | life |\n| Seed | 7 |\n| density | 0.3 |\n| wrap | true |\n\nSteady');
  });

  it('comes back through the importer with the same text and calculations', () => {
    const cells: ScienceCell[] = [
      { kind: 'markdown', id: 'c-aaaaaaaa', source: 'Before' },
      { kind: 'compute', id: 'c-bbbbbbbb', source: '# ``` tricky\n2 + 2' },
      { kind: 'markdown', id: 'c-cccccccc', source: 'After' },
    ];
    const back = importMarkdown(exportMarkdown(notebook(cells, 'A *b* [c]_d'), runNotebook(cells)), 'file');
    expect(back).toMatchObject({ ok: true, notebook: { title: 'A *b* [c]_d' } });
    expect(back.ok && back.notebook.cells.map((c) => ({ ...c, id: '' }))).toEqual(cells.map((c) => ({ ...c, id: '' })));
  });

  it('keeps text on one line and inert in headings and table cells', () => {
    expect(escapeInline('a\n# b')).toBe('a # b');
    expect(escapeInline('snake_case [x](javascript:1) `c`')).toBe('snake_case \\[x\\](javascript:1) \\`c\\`');
  });
});

describe('exportHtml', () => {
  it('renders every kind of cell into one page that loads nothing', () => {
    const html = exportHtml(notebook(all), run);
    const page = dom(html);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(page.title).toBe('Lab');
    expect(page.querySelectorAll('section')).toHaveLength(all.length);
    expect(page.querySelectorAll('math').length).toBeGreaterThanOrEqual(3);
    expect(page.querySelectorAll('figure svg')).toHaveLength(2);
    expect(page.querySelector('.error')?.textContent).toContain('Line 3');
    expect(page.querySelectorAll('script, link, img, iframe, object, embed')).toHaveLength(0);
    expect(html).not.toMatch(/url\(["']?(?!#)/);
    expect(page.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toContain("default-src 'none'");
  });

  it('gives every plot its own clip path', () => {
    const page = dom(exportHtml(notebook(all), run));
    const ids = [...page.querySelectorAll('clipPath')].map((c) => c.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const svg of page.querySelectorAll('svg')) {
      expect(svg.querySelector('[clip-path]')?.getAttribute('clip-path')).toBe(`url(#${svg.querySelector('clipPath')!.id})`);
    }
  });

  it('shows hostile text in every field as text', () => {
    const cells: ScienceCell[] = [
      { kind: 'markdown', id: 'c-aaaaaaaa', source: `${XSS}\n\n[a](javascript:alert(1)) [b](data:text/html,x) $\\href{javascript:alert(1)}{x}$ $\\htmlData{x=y}{z}$ ${'```'}\n${XSS}` },
      { kind: 'compute', id: 'c-bbbbbbbb', source: `"${XSS}"\n${XSS}` },
      { kind: 'plot', id: 'c-cccccccc', series: [{ expr: 'x', label: XSS }], x: { min: 0, max: 1 }, y: 'auto', title: `</svg>${XSS}`, xLabel: XSS.slice(0, 60), yLabel: XSS.slice(0, 60) },
      { kind: 'table', id: 'c-dddddddd', name: XSS, columns: [XSS.slice(0, 60)], rows: [[XSS]] },
      { kind: 'molecule', id: 'c-eeeeeeee', name: XSS, format: 'xyz', text: XSS },
      { kind: 'simulation', id: 'c-ffffffff', scenarioId: 'sim-aaaaaaaaaaaa', simKind: 'life', title: XSS, seed: 1, paramsSnapshot: { [XSS]: XSS, nested: { x: XSS } }, notes: XSS },
    ];
    const page = dom(exportHtml(notebook(cells, `</title></style>${XSS}`), runNotebook(cells)));
    expect(page.querySelectorAll('script, img, iframe, object, embed')).toHaveLength(0);
    expect(page.querySelectorAll('section')).toHaveLength(cells.length);
    for (const el of page.querySelectorAll('*')) {
      for (const attr of el.attributes) {
        expect(attr.name.startsWith('on'), `${el.tagName} ${attr.name}`).toBe(false);
        if (/^(xlink:)?href$/.test(attr.name)) expect(attr.value).toMatch(/^(https?:|mailto:|#|$)/);
      }
    }
    expect(page.querySelector('h1')?.textContent).toBe(`</title></style>${XSS}`);
    expect(page.querySelector('td')?.textContent).toBe(XSS);
  });

  it('links to a remote picture instead of loading it', () => {
    const cells: ScienceCell[] = [{ kind: 'markdown', id: 'c-aaaaaaaa', source: '![Rig](https://example.com/rig.png)' }];
    const page = dom(exportHtml(notebook(cells), { results: {}, samples: {} }));
    expect(page.querySelector('img')).toBeNull();
    expect(page.querySelector('a')).toMatchObject({ textContent: 'Image: Rig' });
  });

  it('says so when a plot or an answer is missing', () => {
    const html = exportHtml(notebook(all), { results: {}, samples: {} });
    expect(html).toContain('Slope: no data to plot');
    expect(dom(html).querySelector('.answers')).toBeNull();
  });
});

describe('exportJsonBundle', () => {
  it('round-trips every cell, with a schema header and plots still pointing at their table', () => {
    const text = exportJsonBundle(notebook(all));
    expect(JSON.parse(text)).toMatchObject({ kind: 'midnite-science-notebook', schemaVersion: 2, notebook: { title: 'Lab' } });
    const back = importJson(text);
    if (!back.ok) throw new Error(back.message);
    const { cells } = back.notebook;
    expect(cells.some((c) => all.some((a) => a.id === c.id))).toBe(false);
    const plot = cells[3]!;
    expect(plot.kind === 'plot' && plot.dataSource?.tableCellId).toBe(cells[4]!.id);
    const strip = (cs: readonly ScienceCell[]) => cs.map((c) => ({ ...c, id: '', ...(c.kind === 'plot' ? { dataSource: undefined } : {}) }));
    expect(strip(cells)).toEqual(strip(all));
  });

  it('refuses to write an invalid notebook', () => {
    expect(() => exportJsonBundle(notebook([], ''))).toThrow();
  });
});

describe('hillFormula', () => {
  it('puts carbon and hydrogen first, and sorts by letter without carbon', () => {
    expect(hillFormula(['O', 'H', 'C', 'H', 'N', 'C'])).toBe('C2H2NO');
    expect(hillFormula(['O', 'H', 'H'])).toBe('H2O');
  });
});
