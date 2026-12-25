import katex from 'katex';
import { Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import {
  ScienceNotebookSchema,
  type ScienceCell,
  type ScienceExportFormat,
  type ScienceNotebook,
  type ScienceSimulationCell,
  type ScienceTableCell,
  type ScienceTableCellValue,
} from '@midnite/studio-shared';

import type { CellLineResult, CellResult, NotebookRun } from '../compute/evaluate';
import { inferBonds } from '../molecule/bonds';
import { parseStructure } from '../molecule/parse';
import { fitLinear, fitPolynomial, seriesPoints } from '../plot/regression';
import { PLOT_COLORS, PlotSvg } from '../plot/plot-svg';
import { sampleTablePlot, type PlotCell, type PlotSamples } from '../plot/sample';
import { fenced, RESULT_LANGUAGE } from './import-notebook';

/**
 * Notebooks into documents (Phase 158 Theme E): Markdown, one self-contained web page, or our own JSON. Pure: the
 * caller hands over the answers already on screen, and nothing is evaluated here.
 *
 * A notebook may have come from anybody, so its text is untrusted. The web page is built entirely as React elements,
 * which escape every string, and it carries no script. Formulas are MathML, which a browser draws without KaTeX's
 * stylesheet and fonts, so the file asks the network for nothing. Loaded with `import()` only when exporting.
 */

/** The answers an export shows; the editor's compute state is one. */
export type ExportRun = Pick<NotebookRun, 'results' | 'samples'>;

// --- shared between both documents ----------------------------------------------------------------------------

const formatValue = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** One answer per non-blank line of a compute cell. */
function lineTexts(result: CellResult): { ok: boolean; text: string }[] {
  const lines: CellLineResult[] = result.lines ?? [];
  if (lines.length === 0) return [result.ok ? { ok: true, text: result.text } : { ok: false, text: `Line ${result.line}: ${result.message}` }];
  return lines.map((l) =>
    l.ok ? { ok: true, text: l.assignedName !== undefined ? `${l.assignedName} = ${l.text}` : l.text } : { ok: false, text: `Line ${l.line}: ${l.message}` },
  );
}

function samplesFor(cell: PlotCell, notebook: ScienceNotebook, run: ExportRun): PlotSamples | undefined {
  const source = cell.dataSource;
  if (source === undefined) return run.samples[cell.id];
  const table = notebook.cells.find((c): c is ScienceTableCell => c.kind === 'table' && c.id === source.tableCellId);
  return table === undefined ? undefined : sampleTablePlot(table, source.xColumn, source.yColumns);
}

/** The plot's `<svg>` as standalone markup, without the on-screen legend, or null when there is nothing to draw. */
function plotSvg(cell: PlotCell, samples: PlotSamples | undefined): string | null {
  if (samples === undefined || samples.series.length === 0 || samples.xs.length === 0) return null;
  const html = renderToStaticMarkup(
    <PlotSvg
      samples={samples}
      y={cell.y}
      mode={cell.mode}
      fit={cell.fit}
      title={cell.title}
      xLabel={cell.xLabel}
      yLabel={cell.yLabel}
    />,
    // Each plot renders on its own, so without a prefix every one would call its clip path the same thing.
    { identifierPrefix: `${cell.id}-` },
  );
  // React escapes `<` in text and attributes, so these tags can only be the plot's own.
  const svg = html.slice(html.indexOf('<svg'), html.lastIndexOf('</svg>') + '</svg>'.length);
  return svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" font-family="system-ui, sans-serif" color="#18181b"').replace(' width="100%"', ' width="640" height="360"');
}

/** The fitted curve's equation, as the plot's badge has it on screen. */
function fitText(cell: PlotCell, samples: PlotSamples | undefined): string | null {
  const series = cell.fit === undefined ? undefined : samples?.series[cell.fit.seriesIndex];
  if (cell.fit === undefined || samples === undefined || series === undefined) return null;
  const points = seriesPoints(samples.xs, series.ys);
  const fit = cell.fit.kind === 'linear' ? fitLinear(points) : fitPolynomial(points, cell.fit.degree ?? 2);
  return fit.ok ? `${fit.equation} · R² = ${fit.rSquared.toFixed(4)}` : null;
}

/** Elements in Hill order (carbon, hydrogen, then by letter), such as `C8H10N4O2`. */
export function hillFormula(elements: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const el of elements) counts.set(el, (counts.get(el) ?? 0) + 1);
  const rank = (el: string) => (counts.has('C') ? (el === 'C' ? 0 : el === 'H' ? 1 : 2) : 2);
  return [...counts]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([el, n]) => `${el}${n > 1 ? n : ''}`)
    .join('');
}

type Fact = [label: string, value: string];

function moleculeFacts(cell: Extract<ScienceCell, { kind: 'molecule' }>): Fact[] {
  const facts: Fact[] = [['Format', cell.format.toUpperCase()]];
  if (cell.text === '') return [...facts, ['Structure', 'None imported']];
  const parsed = parseStructure(cell.text, cell.format);
  if (!parsed.ok) return [...facts, ['Structure', `Could not be read: ${parsed.message}`]];
  const bonds = parsed.bonds.length > 0 ? parsed.bonds : inferBonds(parsed.atoms);
  return [...facts, ['Formula', hillFormula(parsed.atoms.map((a) => a.el))], ['Atoms', String(parsed.atoms.length)], ['Bonds', String(bonds.length)]];
}

const simulationFacts = (cell: ScienceSimulationCell): Fact[] => [
  ['Kind', cell.simKind],
  ['Seed', String(cell.seed)],
  ...Object.entries(cell.paramsSnapshot ?? {}).map(([k, v]): Fact => [k, formatValue(v)]),
];

// --- Markdown -------------------------------------------------------------------------------------------------

/** Text inside a heading or table cell: one line, with whatever markdown or HTML it holds shown as typed. */
export function escapeInline(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*[\]<>|~&$]/g, '\\$&')
    .replace(/(?<![a-zA-Z0-9])_|_(?![a-zA-Z0-9])/g, '\\_');
}

function gfmTable(columns: readonly string[], rows: readonly (readonly ScienceTableCellValue[])[]): string {
  const row = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  const numeric = columns.map((_, i) => rows.length > 0 && rows.every((r) => r[i] === null || r[i] === undefined || typeof r[i] === 'number'));
  return [
    row(columns.map(escapeInline)),
    row(numeric.map((n) => (n ? '---:' : '---'))),
    ...rows.map((r) => row(columns.map((_, i) => escapeInline(formatValue(r[i]))))),
  ].join('\n');
}

function base64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function markdownCell(cell: ScienceCell, notebook: ScienceNotebook, run: ExportRun): string {
  switch (cell.kind) {
    case 'markdown':
      return cell.source;
    case 'compute': {
      if (cell.source.trim() === '') return '';
      const result = run.results[cell.id];
      const parts = [fenced(cell.source, 'compute')];
      if (result !== undefined) parts.push(fenced(lineTexts(result).map((l) => l.text).join('\n'), RESULT_LANGUAGE));
      return parts.join('\n\n');
    }
    case 'plot': {
      const samples = samplesFor(cell, notebook, run);
      const svg = plotSvg(cell, samples);
      const name = escapeInline(cell.title ?? '') || 'Plot';
      if (svg === null) return `*${name}: no data to plot*`;
      const white = svg.replace('<svg', '<svg style="background:#fff"');
      const notes = [...samples!.series.map((s) => escapeInline(s.label)), fitText(cell, samples)].filter((t): t is string => t !== null);
      return `![${name}](data:image/svg+xml;base64,${base64(white)})\n\n*${notes.join(' · ')}*`;
    }
    case 'table':
      return `**${escapeInline(cell.name)}**\n\n${gfmTable(cell.columns, cell.rows)}`;
    case 'molecule':
      return [`**${escapeInline(cell.name) || 'Molecule'}**`, moleculeFacts(cell).map(([k, v]) => `- ${k}: ${escapeInline(v)}`).join('\n')].join('\n\n');
    case 'simulation': {
      const parts = [`**${escapeInline(cell.title)}**`, gfmTable(['Parameter', 'Value'], simulationFacts(cell))];
      if (cell.notes) parts.push(escapeInline(cell.notes));
      return parts.join('\n\n');
    }
  }
}

/** The notebook as GitHub-flavoured Markdown; plots are embedded as images. */
export function exportMarkdown(notebook: ScienceNotebook, run: ExportRun): string {
  const parts = [`# ${escapeInline(notebook.title)}`, ...notebook.cells.map((c) => markdownCell(c, notebook, run))];
  return `${parts.filter((p) => p.trim() !== '').join('\n\n')}\n`;
}

// --- Web page -------------------------------------------------------------------------------------------------

const EXPORT_CSS = `
:root { color-scheme: light; }
body { margin: 0; background: #fff; color: #1f2328; font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }
main { max-width: 800px; margin: 0 auto; padding: 40px 24px; }
section { margin: 1.4em 0; }
h1, h2, h3, h4 { line-height: 1.3; margin: 1em 0 .4em; }
header h1 { margin: 0; }
.meta, figcaption { color: #59636e; font-size: .85em; }
.meta { text-transform: capitalize; }
a { color: #0969da; }
blockquote { margin: .6em 0; border-left: 3px solid #d0d7de; padding-left: 12px; color: #59636e; }
code, pre { font: .9em ui-monospace, SFMono-Regular, Menlo, monospace; }
code { border-radius: 4px; background: #f3f4f6; padding: .1em .35em; }
pre { overflow-x: auto; border-radius: 6px; background: #f3f4f6; padding: 12px; margin: 0; }
pre code { background: none; padding: 0; }
.answers { list-style: none; margin: .4em 0 0; padding: 0 0 0 12px; border-left: 3px solid #06b6d4; }
.answers li { display: flex; flex-wrap: wrap; gap: 1em; align-items: baseline; }
.error { color: #cf222e; }
figure { margin: 0; }
figure svg { max-width: 100%; height: auto; }
.key { display: inline-block; width: 12px; height: 8px; border-radius: 2px; margin-right: 4px; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; }
caption { text-align: left; font-weight: 600; padding-bottom: 4px; }
th, td { border: 1px solid #d0d7de; padding: 4px 8px; text-align: left; }
td.n { text-align: right; font-variant-numeric: tabular-nums; }
thead th { background: #f6f8fa; }
@media print { main { padding: 0; } }
`;

/** Nothing may load or run, whatever a notebook's text manages to say. */
const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

const KATEX = { throwOnError: false, strict: 'ignore', output: 'mathml' } as const;

function Formula({ tex }: { tex: string }) {
  let html: string;
  try {
    html = katex.renderToString(tex, KATEX);
  } catch {
    return null;
  }
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

function Prose({ source }: { source: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[[rehypeKatex, KATEX]]}
      components={{
        // A remote picture would tell its server who opened the page, so it becomes a link to follow on purpose.
        img: ({ src, alt }) => (src ? <a href={src}>{alt ? `Image: ${alt}` : 'Image'}</a> : <em>{alt ? `Image: ${alt}` : 'Image'}</em>),
      }}
    >
      {source}
    </ReactMarkdown>
  );
}

function FactTable({ caption, facts }: { caption: string; facts: readonly Fact[] }) {
  return (
    <div className="scroll">
      <table>
        <caption>{caption}</caption>
        <tbody>
          {facts.map(([k, v], i) => (
            <tr key={i}>
              <th scope="row">{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Answers({ result }: { result: CellResult }) {
  const texts = lineTexts(result);
  const tex = (i: number): string | undefined => {
    const line = result.lines?.[i];
    if (line !== undefined) return line.ok ? line.tex : undefined;
    return result.ok ? result.tex : undefined;
  };
  return (
    <ul className="answers">
      {texts.map((t, i) => (
        <li key={i} className={t.ok ? undefined : 'error'}>
          {tex(i) !== undefined ? <Formula tex={tex(i)!} /> : null}
          <code>{t.text}</code>
        </li>
      ))}
    </ul>
  );
}

function CellHtml({ cell, notebook, run }: { cell: ScienceCell; notebook: ScienceNotebook; run: ExportRun }) {
  switch (cell.kind) {
    case 'markdown':
      return <Prose source={cell.source} />;
    case 'compute': {
      const result = run.results[cell.id];
      return (
        <>
          <pre>
            <code>{cell.source}</code>
          </pre>
          {result !== undefined ? <Answers result={result} /> : null}
        </>
      );
    }
    case 'plot': {
      const samples = samplesFor(cell, notebook, run);
      const svg = plotSvg(cell, samples);
      if (svg === null) return <p className="meta">{cell.title ?? 'Plot'}: no data to plot</p>;
      const fit = fitText(cell, samples);
      return (
        <figure>
          <div dangerouslySetInnerHTML={{ __html: svg }} />
          <figcaption>
            {samples!.series.map((s, i) => (
              <Fragment key={i}>
                <span className="key" style={{ background: PLOT_COLORS[i % PLOT_COLORS.length] }} />
                {s.label}{' '}
              </Fragment>
            ))}
            {fit !== null ? `· ${fit}` : null}
          </figcaption>
        </figure>
      );
    }
    case 'table':
      return (
        <div className="scroll">
          <table>
            <caption>{cell.name}</caption>
            <thead>
              <tr>
                {cell.columns.map((c, i) => (
                  <th key={i} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cell.rows.map((row, r) => (
                <tr key={r}>
                  {cell.columns.map((_, i) => (
                    <td key={i} className={typeof row[i] === 'number' ? 'n' : undefined}>
                      {formatValue(row[i])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'molecule':
      return <FactTable caption={cell.name === '' ? 'Molecule' : cell.name} facts={moleculeFacts(cell)} />;
    case 'simulation':
      return (
        <>
          <FactTable caption={cell.title} facts={simulationFacts(cell)} />
          {cell.notes ? <p>{cell.notes}</p> : null}
        </>
      );
  }
}

/** The notebook as one HTML file that opens anywhere, offline: no script, no request, every string escaped. */
export function exportHtml(notebook: ScienceNotebook, run: ExportRun): string {
  const page = renderToStaticMarkup(
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="Content-Security-Policy" content={CSP} />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="referrer" content="no-referrer" />
        <title>{notebook.title}</title>
        <style dangerouslySetInnerHTML={{ __html: EXPORT_CSS }} />
      </head>
      <body>
        <main>
          <header>
            <h1>{notebook.title}</h1>
            <p className="meta">{notebook.discipline}</p>
          </header>
          {notebook.cells.map((cell) => (
            <section key={cell.id}>
              <CellHtml cell={cell} notebook={notebook} run={run} />
            </section>
          ))}
        </main>
      </body>
    </html>,
  );
  return `<!DOCTYPE html>\n${page}\n`;
}

// --- JSON -----------------------------------------------------------------------------------------------------

export const NOTEBOOK_BUNDLE_KIND = 'midnite-science-notebook';

/** The notebook with a header naming its schema version; `importJson` reads it back. Throws on an invalid notebook. */
export function exportJsonBundle(notebook: ScienceNotebook): string {
  const valid = ScienceNotebookSchema.parse(notebook);
  return `${JSON.stringify({ kind: NOTEBOOK_BUNDLE_KIND, schemaVersion: valid.version, notebook: valid }, null, 2)}\n`;
}

/** The document for a format the user picked. */
export function exportNotebookText(format: ScienceExportFormat, notebook: ScienceNotebook, run: ExportRun): string {
  switch (format) {
    case 'md':
      return exportMarkdown(notebook, run);
    case 'html':
      return exportHtml(notebook, run);
    case 'json':
      return exportJsonBundle(notebook);
  }
}
