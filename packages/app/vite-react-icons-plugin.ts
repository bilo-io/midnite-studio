import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import type { Plugin } from 'vite';

/**
 * Feeds Rollup one react-icons glyph per module instead of a whole set (build only).
 *
 * Why: every `react-icons/<set>` entry is a single generated `index.mjs` holding every glyph in the
 * set — `lu` is 0.8 MB, `gi` 6.9 MB, `pi` 5.7 MB, `si` 5.2 MB — and the renderer imports 16 sets.
 * Rollup parses each imported module in full and keeps its AST until the bundle is written,
 * tree-shaking only afterwards, so those 33 MB of source (31% of the 108 MB the renderer graph
 * parses, for a few hundred glyphs) were the largest single slice of `app:build`'s heap. That heap
 * sat at ~3.95 GB live against the 4096 MB cap and tipped over on CI (perf-report, sha 16e622825).
 *
 * How: a named import from a set is rewritten to one virtual module per glyph —
 * `import { LuX, LuY as Z } from 'react-icons/lu'` becomes
 * `import { LuX } from '\0react-icons:lu/LuX'; import { LuY as Z } from '\0react-icons:lu/LuY'` —
 * and each virtual module is that glyph's own `export function`, cut verbatim out of the set file,
 * importing `GenIcon` from `react-icons/lib` as the set file does. The code that reaches the bundle
 * is the same functions the whole-set import tree-shook down to.
 *
 * Anything else — `import * as`, a default import, a type-only import (gone by the time this runs,
 * after esbuild), a name the set does not export — is left untouched and resolves to the whole set
 * as before, so this plugin can make a build smaller and never wrong. `icon-names.test.ts` already
 * guards that every imported name exists.
 */

const PREFIX = '\0react-icons:';
const IMPORT = /import\s*\{([^}]*)\}\s*from\s*(['"])react-icons\/([a-z0-9]+)\2;?/g;
/** The generated set file's one shape: `export function Name (props) {` + one body line + `};`. */
const GLYPH = /^export function ([A-Za-z0-9_]+) \(props\) \{\n.*\n\};$/gm;

export function reactIconsPerGlyphPlugin(): Plugin {
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve('react-icons/lib'));
  const sets = new Map<string, Map<string, string>>();

  function glyphs(set: string): Map<string, string> | undefined {
    if (!/^[a-z0-9]+$/.test(set)) return undefined;
    let map = sets.get(set);
    if (map) return map;
    let source: string;
    try {
      source = readFileSync(join(root, '..', set, 'index.mjs'), 'utf8');
    } catch {
      return undefined;
    }
    map = new Map();
    for (const match of source.matchAll(GLYPH)) map.set(match[1]!, match[0]);
    sets.set(set, map);
    return map;
  }

  return {
    name: 'midnite-react-icons-per-glyph',
    apply: 'build',
    transform(code, id) {
      if (id.startsWith('\0') || !code.includes('react-icons/')) return null;
      let changed = false;
      const out = code.replace(IMPORT, (whole, list: string, _q: string, set: string) => {
        const known = glyphs(set);
        if (!known) return whole;
        const specs = list
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const parsed = specs.map((s) => /^([A-Za-z0-9_]+)(?:\s+as\s+([A-Za-z0-9_$]+))?$/.exec(s));
        if (parsed.some((m) => !m || !known.has(m[1]!))) return whole;
        changed = true;
        return (
          parsed
            .map((m) => {
              const [, name, alias] = m!;
              const local = alias ? `${name} as ${alias}` : name;
              return `import { ${local} } from ${JSON.stringify(`${PREFIX}${set}/${name}`)};`;
            })
            .join(' ')
            // Keep the line count: a multi-line import must not shift every line after it, so the
            // `map: null` below stays true for MSTUDIO_SOURCEMAP=1 builds.
            .concat('\n'.repeat(whole.split('\n').length - 1))
        );
      });
      return changed ? { code: out, map: null } : null;
    },
    resolveId(id) {
      return id.startsWith(PREFIX) ? id : null;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const [set, name] = id.slice(PREFIX.length).split('/') as [string, string];
      const body = glyphs(set)?.get(name);
      if (!body) throw new Error(`react-icons/${set} has no glyph ${name}`);
      return `import { GenIcon } from 'react-icons/lib';\n${body}\n`;
    },
  };
}
