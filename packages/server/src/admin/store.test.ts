import { describe, expect, it } from 'vitest';

import { decodeCursor, encodeCursor, likeEscape } from './store';

describe('cursors', () => {
  it('keep Postgres microseconds (a millisecond cursor would skip rows)', () => {
    const at = '2026-12-12 12:00:00.123456+00';
    expect(decodeCursor(encodeCursor({ at, id: 'row-1' }))).toEqual({ at, id: 'row-1' });
  });

  it('refuse anything this server did not write', () => {
    expect(decodeCursor('zzz')).toBeNull();
    expect(decodeCursor(Buffer.from(JSON.stringify(["now(); drop table x", 'id'])).toString('base64url'))).toBeNull();
    expect(decodeCursor(Buffer.from(JSON.stringify(['2026-12-12 12:00:00+00', ''])).toString('base64url'))).toBeNull();
  });
});

describe('likeEscape', () => {
  it('takes %, _ and \\ literally', () => {
    expect(likeEscape('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
});
