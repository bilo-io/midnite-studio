import { describe, expect, it } from 'vitest';

import { SCIENCE_MAX_CELLS, SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES, ScienceCellSchema } from '@midnite/studio-shared';

import ipynb from './__fixtures__/pendulum.ipynb?raw';
import { importIpynb, importJson, importMarkdown, importNotebookText, type ImportResult } from './import-notebook';

function parts(res: ImportResult): [string, string][] {
  if (!res.ok) throw new Error(res.message);
  for (const cell of res.notebook.cells) expect(ScienceCellSchema.safeParse(cell).success).toBe(true);
  return res.notebook.cells.map((c) => [c.kind, 'source' in c ? c.source : '']);
}

describe('importMarkdown', () => {
  it('splits on rules and calculation blocks, and takes the title from the first heading', () => {
    const res = importMarkdown('# My lab \\*1\\*\n\nIntro\n\n---\n\nMiddle\n```\nx = 2\ny = x^2\n```\nEnd\n', 'file');
    expect(res).toMatchObject({ ok: true, notebook: { title: 'My lab *1*', discipline: 'general' } });
    expect(parts(res)).toEqual([
      ['markdown', 'Intro'],
      ['markdown', 'Middle'],
      ['compute', 'x = 2\ny = x^2'],
      ['markdown', 'End'],
    ]);
  });

  it('keeps other code, tables, underlined headings and rules inside code as text', () => {
    const text = 'Setup\n---\n\n| a |\n|---|\n| 1 |\n\n```python\nimport os\n---\n```\n\n    ---\n\ntail';
    expect(parts(importMarkdown(text, 'file'))).toEqual([['markdown', text]]);
  });

  it('uses the fallback title, reads CRLF, and leaves an unclosed fence as written', () => {
    const res = importMarkdown('one\r\n***\r\n```\r\n1 + 1', 'My file');
    expect(res).toMatchObject({ notebook: { title: 'My file' } });
    expect(parts(res)).toEqual([
      ['markdown', 'one'],
      ['markdown', '```\n1 + 1'],
    ]);
  });

  it('drops only the answer right below a calculation', () => {
    const text = '```compute\n1 + 1\n```\n\n```result\n2\n```\n\ntext\n\n```result\nmine\n```';
    expect(parts(importMarkdown(text, 'f'))).toEqual([
      ['compute', '1 + 1'],
      ['markdown', 'text\n\n```result\nmine\n```'],
    ]);
  });

  it('turns an embedded picture into its caption', () => {
    expect(parts(importMarkdown('![Swing](data:image/svg+xml;base64,AAAA) ![web](https://example.com/a.png)', 'f'))).toEqual([
      ['markdown', '*[Image: Swing]* ![web](https://example.com/a.png)'],
    ]);
  });

  it('cuts text too long for one cell at a line break, losing nothing', () => {
    const text = Array.from({ length: 30_000 }, (_, i) => `line ${i}`).join('\n');
    const cells = parts(importMarkdown(text, 'f'));
    expect(cells.length).toBeGreaterThan(1);
    expect(cells.map(([, s]) => s).join('\n')).toBe(text);
  });

  it.each(['', '\n```'])('takes a code block of half a million lines (ending %j)', (end) => {
    const text = `\`\`\`python\n${'x\n'.repeat(500_000)}${end.trimStart()}`;
    const cells = parts(importMarkdown(text, 'f'));
    expect(cells.map(([, s]) => s).join('\n')).toBe(text.trimEnd());
  });

  it('refuses an empty file, too many cells and one over 10 MB', () => {
    expect(importMarkdown(' \n', 'f')).toMatchObject({ ok: false, reason: 'empty' });
    expect(importMarkdown('a\n\n---\n\n'.repeat(SCIENCE_MAX_CELLS + 1), 'f')).toMatchObject({ ok: false, reason: 'too-many-cells' });
    // Under the limit in characters, over it in bytes.
    expect(importMarkdown('é'.repeat(SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES / 2 + 1), 'f')).toMatchObject({ ok: false, reason: 'too-large' });
  });

  it.each(['![', '![](data:', ' ', '`', '#', '- ', '\\', '---\n'])('reads megabytes of %j without stalling', (unit) => {
    // The test's own timeout is the check: a quadratic pattern would take minutes here.
    expect(importMarkdown(`x\n${unit.repeat(Math.floor(2_000_000 / unit.length))}`, 'f')).toHaveProperty('ok');
  });
});

describe('importIpynb', () => {
  it('reads a version 4 notebook as text cells only: its code is shown, never made runnable', () => {
    const res = importIpynb(ipynb, 'file');
    expect(res).toMatchObject({ ok: true, notebook: { title: 'Pendulum period' } });
    expect(parts(res)).toEqual([
      ['markdown', '# Pendulum period\n\nSmall angles only: $T = 2\\pi\\sqrt{L/g}$\n\n*[Image: rig]*'],
      ['markdown', "```python\nimport os\nos.system('touch /tmp/pwned')\nT = 2\n```\n\n> Output:\n>\n> ```text\n> first\n> second\n> 2.006\n> ```"],
      ['markdown', '```python\n1/0\n```\n\n> Output:\n>\n> ```text\n> ZeroDivisionError: division by zero\n> ```'],
      ['markdown', '```text\nraw text\n```'],
    ]);
  });

  it('cannot be broken out of its code block by backticks', () => {
    const source = '```\n[click](https://evil.example)\n````';
    const res = importIpynb(JSON.stringify({ nbformat: 4, metadata: {}, cells: [{ cell_type: 'code', source, outputs: [] }] }));
    expect(parts(res)).toEqual([['markdown', `\`\`\`\`\`code\n${source}\n\`\`\`\`\``]]);
  });

  it.each([
    ['not json', '{oops', 'malformed'],
    ['another JSON file', '{"a":1}', 'malformed'],
    ['null', 'null', 'malformed'],
    ['cells that are not cells', '{"nbformat":4,"cells":[1]}', 'malformed'],
    ['no cells', '{"nbformat":4}', 'malformed'],
    ['version 3', '{"nbformat":3,"worksheets":[]}', 'unsupported'],
    ['nothing inside', '{"nbformat":4,"cells":[]}', 'empty'],
  ])('refuses %s', (_, text, reason) => {
    expect(importIpynb(text)).toMatchObject({ ok: false, reason });
  });

  it('refuses one over 10 MB before parsing it', () => {
    expect(importIpynb('x'.repeat(SCIENCE_NOTEBOOK_IMPORT_MAX_BYTES + 1))).toMatchObject({ ok: false, reason: 'too-large' });
  });
});

describe('importJson and importNotebookText', () => {
  it('refuses a newer schema and invalid cells', () => {
    expect(importJson('{"notebook":{"version":99}}')).toMatchObject({ ok: false, reason: 'unsupported' });
    expect(importJson('[]')).toMatchObject({ ok: false, reason: 'unsupported' });
    expect(importJson('nope')).toMatchObject({ ok: false, reason: 'malformed' });
  });

  it('picks the parser by format, spotting a Jupyter notebook saved as .json', () => {
    expect(importNotebookText({ name: 'My notes.md', format: 'md', text: 'hi' })).toMatchObject({ notebook: { title: 'My notes' } });
    expect(importNotebookText({ name: 'p.json', format: 'json', text: ipynb })).toMatchObject({ notebook: { title: 'Pendulum period' } });
  });
});
