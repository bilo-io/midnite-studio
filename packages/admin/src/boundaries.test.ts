import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import pkg from '../package.json' with { type: 'json' };

// The admin app holds no database and leaks nothing server-side to the browser.
// eslint enforces the import side (eslint.config.mjs); this pins the rest.

const SRC = fileURLToPath(new URL('.', import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe('packages/admin boundaries', () => {
  it('depends on no database driver or ORM', () => {
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(deps.filter((d) => /drizzle|neon|postgres|^pg$|prisma|kysely/.test(d))).toEqual([]);
  });

  it('reads no DATABASE_URL', () => {
    expect(files(SRC).filter((f) => readFileSync(f, 'utf8').includes('DATABASE_URL'))).toEqual([]);
  });

  it('no client component imports the env, the server-api client or the session helpers', () => {
    const offenders = files(SRC).filter((f) => {
      const src = readFileSync(f, 'utf8');
      if (!/^['"]use client['"]/m.test(src)) return false;
      return /from ['"][./]*(?:\.\.\/)*(?:lib\/)?(?:env|server-api|session|session-cookie)['"]/.test(src);
    });
    expect(offenders).toEqual([]);
  });

  it('nothing reads a NEXT_PUBLIC_ secret', () => {
    expect(files(SRC).filter((f) => /NEXT_PUBLIC_/.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});
