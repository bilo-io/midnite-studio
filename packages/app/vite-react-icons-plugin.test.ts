// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { reactIconsPerGlyphPlugin } from './vite-react-icons-plugin';

type Hook = (this: unknown, ...args: string[]) => unknown;

const plugin = reactIconsPerGlyphPlugin();
const transform = (code: string, id = '/src/x.js') =>
  (plugin.transform as Hook).call({}, code, id) as { code: string } | null;
const load = (id: string) => (plugin.load as Hook).call({}, id) as string | null;

const ROOT = join(dirname(createRequire(import.meta.url).resolve('react-icons/lib')), '..');

describe('reactIconsPerGlyphPlugin', () => {
  it('rewrites a named import into one virtual module per glyph, keeping aliases', () => {
    const out = transform("import { LuX, LuCopy as Copy } from 'react-icons/lu';\nuse(LuX, Copy);");
    expect(out?.code).toBe(
      'import { LuX } from "\\u0000react-icons:lu/LuX"; ' +
        'import { LuCopy as Copy } from "\\u0000react-icons:lu/LuCopy";\nuse(LuX, Copy);',
    );
  });

  it('keeps the line count of a multi-line import, so source maps stay aligned', () => {
    const out = transform("import {\n  LuX,\n  LuCopy,\n} from 'react-icons/lu';\nuse(LuX);");
    expect(out?.code.split('\n')).toHaveLength(5);
    expect(out?.code.endsWith('\nuse(LuX);')).toBe(true);
  });

  it('loads a glyph as its own export function, verbatim from the set file', () => {
    const code = load('\0react-icons:lu/LuX');
    expect(code).toMatch(
      /^import \{ GenIcon \} from 'react-icons\/lib';\nexport function LuX \(props\) \{\n/,
    );
    expect(readFileSync(join(ROOT, 'lu', 'index.mjs'), 'utf8')).toContain(
      code!.split('\n').slice(1, 4).join('\n'),
    );
  });

  it('leaves namespace imports, unknown names and unknown sets alone (whole-set fallback)', () => {
    expect(transform("import * as Lu from 'react-icons/lu';")).toBeNull();
    expect(transform("import { LuNoSuchGlyph } from 'react-icons/lu';")).toBeNull();
    expect(transform("import { X } from 'react-icons/nosuchset';")).toBeNull();
    expect(transform("import { useState } from 'react';")).toBeNull();
  });

  it('parses every glyph of every installed set — a react-icons bump that changes the file shape fails here', () => {
    // Without this the plugin would degrade silently: an unparsed set falls back to the whole-set import,
    // the build still passes, and the heap it was saving quietly comes back.
    const sets = readdirSync(ROOT).filter(
      (d) => d !== 'lib' && statSync(join(ROOT, d)).isDirectory() && /^[a-z0-9]+$/.test(d),
    );
    expect(sets.length).toBeGreaterThan(10);
    for (const set of sets) {
      const source = readFileSync(join(ROOT, set, 'index.mjs'), 'utf8');
      const exported = [...source.matchAll(/^export function (\w+)/gm)].map((m) => m[1]!);
      expect(exported.length, set).toBeGreaterThan(0);
      expect(source.match(/^export /gm)?.length, set).toBe(exported.length);
      // One import naming every glyph: the plugin rewrites it only if it knows all of them.
      expect(
        transform(`import { ${exported.join(', ')} } from 'react-icons/${set}';`),
        set,
      ).not.toBeNull();
    }
  });
});
