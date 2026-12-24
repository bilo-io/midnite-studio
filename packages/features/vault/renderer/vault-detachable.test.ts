import { PAGE_WINDOW_ROLES } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

// Source scan, like Notes': the mark itself is Studio's, tested in `page-detach-mark.test.tsx`.
const SOURCES = import.meta.glob<string>('./vault-page.tsx', { query: '?raw', import: 'default', eager: true });

describe('Vault is detachable', () => {
  it('is a page window role and its header renders the detach mark', () => {
    expect(PAGE_WINDOW_ROLES as readonly string[]).toContain('vault');
    expect(Object.values(SOURCES).join('\n')).toContain('<PageDetachMark role="vault" />');
  });
});
