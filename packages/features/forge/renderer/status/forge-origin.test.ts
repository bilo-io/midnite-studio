import { describe, expect, it } from 'vitest';

import { forgeOriginLabel } from './forge-origin';

describe('forgeOriginLabel', () => {
  it('calls the loopback Forgejo "Local" and any other forge by its product', () => {
    expect(forgeOriginLabel({ kind: 'forgejo', host: '127.0.0.1:3000' })).toBe('Local');
    expect(forgeOriginLabel({ kind: 'forgejo', host: 'codeberg.org' })).toBe('Forgejo');
    expect(forgeOriginLabel({ kind: 'github', host: 'github.com' })).toBe('GitHub');
  });
});
