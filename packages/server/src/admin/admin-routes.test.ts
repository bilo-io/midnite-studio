import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// Every `/api/admin/*` route goes through `requireAdminClient`: each exported
// method of each route file is an `adminHandlers.<name>` (all built by
// `adminRoute`, which `handlers.test.ts`'s 404 matrix proves member by member)
// or the sign-in handler, which checks the app credential alone. A new route
// that exports anything else fails here.

const ADMIN_API = fileURLToPath(new URL('../app/api/admin', import.meta.url));
const HANDLERS = fileURLToPath(new URL('./handlers.ts', import.meta.url));
const CONFIG_HANDLERS = fileURLToPath(new URL('./config-handlers.ts', import.meta.url));

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === 'route.ts' ? [full] : [];
  });
}

const EXPORT = /export\s+(?:const|function|async\s+function)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b([^;\n]*)/g;

describe('admin routes all go through requireAdminClient', () => {
  const files = routeFiles(ADMIN_API);

  it('finds the admin routes', () => {
    expect(files.length).toBeGreaterThanOrEqual(9);
  });

  it.each(files.map((f) => [path.relative(ADMIN_API, f), f]))('%s', (_rel, file) => {
    const source = readFileSync(file, 'utf8');
    const exports = [...source.matchAll(EXPORT)];
    expect(exports.length).toBeGreaterThan(0);
    for (const [, method, rest] of exports) {
      const value = rest!.replace(/^\s*=\s*/, '').trim();
      const isSignIn = file.endsWith(path.join('auth', 'sign-in', 'route.ts'));
      expect(value, `${method} in ${file}`).toMatch(isSignIn ? /^adminSignInHandler$/ : /^adminHandlers\.\w+$/);
    }
  });

  it('every admin handler is built by adminRoute', () => {
    const source = readFileSync(HANDLERS, 'utf8');
    const body = source.slice(source.indexOf('export function makeAdminHandlers'), source.indexOf('// ── Sign-in'));
    const members = [...body.matchAll(/^\s{4}(\w+):\s*(\w+)/gm)];
    expect(members.length).toBeGreaterThanOrEqual(9);
    for (const [, name, builder] of members) expect(builder, name).toBe('adminRoute');
  });

  it('every config handler (Phase 157 Theme F) is built by adminRoute', () => {
    const source = readFileSync(CONFIG_HANDLERS, 'utf8');
    const body = source.slice(source.indexOf('  return {', source.indexOf('export function makeConfigHandlers')));
    const members = [...body.matchAll(/^\s{4}(\w+):\s*(\w+)/gm)];
    expect(members.map(([, name]) => name)).toEqual([
      'getConfigDraft',
      'saveConfigDraft',
      'publishConfig',
      'listConfigVersions',
      'rollbackConfig',
      'uploadConfigImage',
    ]);
    for (const [, name, builder] of members) expect(builder, name).toBe('adminRoute');
  });
});
