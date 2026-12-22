import { describe, expect, it } from 'vitest';

import { parseMarkdown, serializeBlocks } from './markdown';
import { createBlock, type Block, type BlockDoc } from './model';

const roundTrip = (md: string) => serializeBlocks(parseMarkdown(md));

/** A compact shape of the tree for assertions: `type:text` with children. */
type Shape = string | [string, Shape[]];
function shape(blocks: Block[]): Shape[] {
  return blocks.map((b) => {
    const head = `${b.type}:${b.text}`;
    return b.children.length ? [head, shape(b.children)] : head;
  });
}

describe('parseMarkdown → blocks', () => {
  it('recognises every built-in block kind', () => {
    const doc = parseMarkdown(
      [
        '# One',
        '## Two',
        '### Three',
        'Plain text',
        '- bullet',
        '1. first',
        '- [ ] open',
        '- [x] done',
        '> quoted',
        '',
        '> [!TIP]',
        '> a tip',
        '',
        '```ts',
        'const a = 1;',
        '```',
        '---',
      ].join('\n'),
    );
    expect(shape(doc.blocks)).toEqual([
      'heading1:One',
      'heading2:Two',
      'heading3:Three',
      'paragraph:Plain text',
      'bullet:bullet',
      'numbered:first',
      'todo:open',
      'todo:done',
      'quote:quoted',
      'callout:a tip',
      'code:const a = 1;',
      'divider:',
    ]);
    expect(doc.blocks[6]!.checked).toBe(false);
    expect(doc.blocks[7]!.checked).toBe(true);
    expect(doc.blocks[9]!.meta.calloutKind).toBe('TIP');
    expect(doc.blocks[10]!.lang).toBe('ts');
  });

  it('joins consecutive lines into one paragraph and splits on blank lines', () => {
    expect(shape(parseMarkdown('a\nb\n\nc').blocks)).toEqual(['paragraph:a\nb', 'paragraph:c']);
  });

  it('nests list items by indentation, any depth', () => {
    const doc = parseMarkdown(['- a', '  - b', '    - c', '  - d', '- e'].join('\n'));
    expect(shape(doc.blocks)).toEqual([['bullet:a', [['bullet:b', ['bullet:c']], 'bullet:d']], 'bullet:e']);
  });

  it('nests under numbered and todo items by their content offset', () => {
    const doc = parseMarkdown(['1. one', '   - child', '10. ten', '    1. sub', '- [ ] task', '  - [x] subtask'].join('\n'));
    expect(shape(doc.blocks)).toEqual([
      ['numbered:one', ['bullet:child']],
      ['numbered:ten', ['numbered:sub']],
      ['todo:task', ['todo:subtask']],
    ]);
  });

  it('keeps paragraphs and code fences inside a list item as its children', () => {
    const doc = parseMarkdown(['- item', '', '  more about it', '', '  ```js', '  x()', '  ```', '- next'].join('\n'));
    expect(shape(doc.blocks)).toEqual([['bullet:item', ['paragraph:more about it', 'code:x()']], 'bullet:next']);
  });

  it('treats an indented line straight after an item as continuation text', () => {
    expect(shape(parseMarkdown('- first line\n  second line').blocks)).toEqual(['bullet:first line\nsecond line']);
  });

  it('keeps code content verbatim, including markdown-looking lines and blank lines', () => {
    const doc = parseMarkdown('```\n# not a heading\n\n- not a list\n```');
    expect(shape(doc.blocks)).toEqual(['code:# not a heading\n\n- not a list']);
  });

  it('runs an unclosed fence to the end of its region', () => {
    const doc = parseMarkdown('```py\nprint(1)\nprint(2)');
    expect(shape(doc.blocks)).toEqual(['code:print(1)\nprint(2)']);
    expect(doc.blocks[0]!.meta.unclosed).toBe(true);
  });

  it('keeps unmodelled syntax (h4, tables, html) as verbatim paragraphs', () => {
    const doc = parseMarkdown('#### Deep\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<div>x</div>');
    expect(shape(doc.blocks)).toEqual(['paragraph:#### Deep', 'paragraph:| a | b |\n|---|---|\n| 1 | 2 |', 'paragraph:<div>x</div>']);
  });

  it('reads an empty document as no blocks', () => {
    expect(parseMarkdown('').blocks).toEqual([]);
    expect(parseMarkdown('\n\n').blocks).toEqual([]);
  });
});

describe('serializeBlocks(parseMarkdown(md)) === md', () => {
  const cases: Record<string, string> = {
    empty: '',
    'only newlines': '\n\n',
    'single line': 'hello',
    'trailing newline': 'hello\n',
    'several trailing newlines': 'hello\n\n\n',
    'leading blank lines': '\n\nhello',
    headings: '# H1\n\n## H2\n\n### H3\n',
    'heading with no text': '#\n',
    'heading with extra spaces': '#   spaced\n',
    'bullet markers': '- dash\n* star\n+ plus\n',
    'loose list': '- a\n\n- b\n\n- c\n',
    'numbered sequential': '1. a\n2. b\n3. c\n',
    'numbered from 4 with paren': '4) a\n5) b\n',
    'numbered lazy': '1. a\n1. b\n1. c\n',
    'numbered widening to two digits': '9. nine\n10. ten\n    - child\n',
    todos: '- [ ] open\n- [x] done\n- [X] shouty\n* [ ] star todo\n',
    'empty items': '-\n- [ ]\n1.\n',
    'nested deep': '- a\n  - b\n    - c\n      - d\n  - e\n- f\n',
    'nested four-space indent': '- a\n    - b\n        - c\n',
    'nested mixed kinds': '1. step\n   - [ ] sub task\n     > quoted under it\n2. next\n',
    'list item with paragraph and code children': '- item\n\n  para\n\n  ```js\n  code()\n  ```\n\n- next\n',
    'wide marker gap': '-   wide\n    child para continuation\n',
    'continuation text': '- first\n  second\n',
    quote: '> one\n> two\n>\n> four\n',
    'tight quote': '>one\n>two\n',
    callout: '> [!WARNING]\n> careful\n> really\n',
    'callout without body': '> [!NOTE]\n',
    'code fences': '```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n~~~~\ntilde\n~~~~\n',
    'code info with spaces': '``` js title="x"\nx\n```\n',
    'code with longer closing fence': '```\nx\n`````\n',
    'unclosed fence': '```\nnever closed\n',
    dividers: '---\n\n***\n\n___\n\n- - -\n',
    'divider right after paragraph': 'Title\n---\n',
    'paragraph straight after list': '- item\nnot continuation\n',
    'paragraph straight after quote': '> q\nlazy\n',
    'indented paragraph': '  indented start\n',
    'unmodelled syntax': '#### h4\n\n| a | b |\n|---|---|\n\n<details><summary>x</summary>y</details>\n\n[^1]: note\n',
    'inline markdown stays literal': 'Some **bold**, _em_, `code` and [a link](https://example.com).\n',
    crlf: '# Title\r\n\r\n- a\r\n- b\r\n',
    'realistic note': [
      '# Plan',
      '',
      'Ship the editor.',
      '',
      '## Steps',
      '',
      '1. Parse',
      '   - lists',
      '   - [x] fences',
      '2. Render',
      '',
      '> [!TIP]',
      '> Keep markdown canonical.',
      '',
      '```sh',
      'moon run notes:test',
      '```',
      '',
      '---',
      '',
      'Done.',
      '',
    ].join('\n'),
  };
  for (const [name, md] of Object.entries(cases)) {
    it(name, () => expect(roundTrip(md)).toBe(md));
  }
});

describe('serialising editor-made blocks', () => {
  const doc = (blocks: Block[]): BlockDoc => ({ blocks, trailing: 1, eol: '\n' });

  it('writes canonical markdown with one blank line between non-list blocks', () => {
    const md = serializeBlocks(
      doc([
        createBlock('heading1', 'Title'),
        createBlock('paragraph', 'Body'),
        createBlock('bullet', 'a'),
        createBlock('bullet', 'b'),
        createBlock('todo', 'c'),
        createBlock('divider'),
        createBlock('code', 'x', { lang: 'ts' }),
        createBlock('callout', 'hey'),
      ]),
    );
    expect(md).toBe('# Title\n\nBody\n\n- a\n- b\n- [ ] c\n\n---\n\n```ts\nx\n```\n\n> [!NOTE]\n> hey\n');
  });

  it('numbers new numbered items sequentially and indents their children by the marker width', () => {
    const items = Array.from({ length: 10 }, (_, k) => createBlock('numbered', `n${k + 1}`));
    items[9]!.children = [createBlock('bullet', 'kid')];
    const md = serializeBlocks(doc(items));
    expect(md.split('\n').slice(-3)).toEqual(['10. n10', '    - kid', '']);
  });

  it('skips empty paragraphs (editor spacing has no markdown form)', () => {
    expect(serializeBlocks(doc([createBlock('paragraph', 'a'), createBlock('paragraph', ''), createBlock('paragraph', 'b')]))).toBe('a\n\nb\n');
  });

  it('separates blocks that would otherwise merge on re-parse', () => {
    const [a, b] = [createBlock('paragraph', 'a'), createBlock('paragraph', 'b')];
    b.meta.gapBefore = 0;
    const q1 = createBlock('quote', 'q1');
    const q2 = createBlock('quote', 'q2');
    q2.meta.gapBefore = 0;
    expect(serializeBlocks(doc([a, b, q1, q2]))).toBe('a\n\nb\n\n> q1\n\n> q2\n');
  });

  it('puts a blank line before a paragraph nested straight under an item', () => {
    const item = createBlock('bullet', 'item');
    item.children = [createBlock('paragraph', 'detail')];
    const md = serializeBlocks(doc([item]));
    expect(md).toBe('- item\n\n  detail\n');
    expect(shape(parseMarkdown(md).blocks)).toEqual([['bullet:item', ['paragraph:detail']]]);
  });

  it('closes an unclosed fence once something follows it', () => {
    const parsed = parseMarkdown('```\ncode');
    parsed.blocks.push(createBlock('paragraph', 'after'));
    expect(serializeBlocks(parsed)).toBe('```\ncode\n```\n\nafter');
  });

  it('re-parses its own output to the same tree', () => {
    const root = createBlock('todo', 'root', { checked: true });
    const mid = createBlock('numbered', 'mid');
    mid.children = [createBlock('bullet', 'leaf'), createBlock('code', 'x\ny', { lang: 'sh' })];
    root.children = [mid, createBlock('quote', 'q')];
    const md = serializeBlocks(doc([createBlock('heading2', 'H'), root]));
    expect(shape(parseMarkdown(md).blocks)).toEqual([
      'heading2:H',
      ['todo:root', [['numbered:mid', ['bullet:leaf', 'code:x\ny']], 'quote:q']],
    ]);
  });
});
