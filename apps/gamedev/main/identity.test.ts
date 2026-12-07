// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runtimeDataDirectory } from '@midnite/studio-runtime';

import { gamedevUserData, isSmoke, legacyGamerUserData, migrateLegacyUserData, SMOKE_ENV } from './identity';

describe('GameDev identity', () => {
  it('keeps userData under the runtime data directory', () => {
    expect(gamedevUserData('/data')).toBe(`${runtimeDataDirectory('/data')}/apps/gamedev`);
  });
  it('lets a throwaway run override it, and ignores an empty override', () => {
    expect(gamedevUserData('/data', '/tmp/x')).toBe('/tmp/x');
    expect(gamedevUserData('/data', '')).toContain('Midnite Runtime');
  });
  it('treats only MIDNITE_GAMEDEV_SMOKE=1 as a smoke run', () => {
    expect(isSmoke({ [SMOKE_ENV]: '1' })).toBe(true);
    expect(isSmoke({ [SMOKE_ENV]: 'true' })).toBe(false);
    expect(isSmoke({})).toBe(false);
  });

  describe('migrating the old Gamer userData', () => {
    let dir = '';
    afterEach(() => rmSync(dir, { recursive: true, force: true }));
    const seed = (): void => {
      dir = mkdtempSync(join(tmpdir(), 'gamedev-identity-'));
      mkdirSync(legacyGamerUserData(dir), { recursive: true });
      writeFileSync(join(legacyGamerUserData(dir), 'keep.txt'), 'games');
    };

    it('moves apps/gamer to apps/gamedev when the new directory is absent', () => {
      seed();
      expect(migrateLegacyUserData(dir)).toBe(true);
      expect(readFileSync(join(gamedevUserData(dir), 'keep.txt'), 'utf8')).toBe('games');
      expect(existsSync(legacyGamerUserData(dir))).toBe(false);
    });
    it('leaves both alone when GameDev already has its directory', () => {
      seed();
      mkdirSync(gamedevUserData(dir), { recursive: true });
      expect(migrateLegacyUserData(dir)).toBe(false);
      expect(existsSync(join(legacyGamerUserData(dir), 'keep.txt'))).toBe(true);
    });
    it('does nothing with no old directory, and never touches a throwaway override run', () => {
      dir = mkdtempSync(join(tmpdir(), 'gamedev-identity-'));
      expect(migrateLegacyUserData(dir)).toBe(false);
      seed();
      expect(migrateLegacyUserData(dir, '/tmp/x')).toBe(false);
      expect(existsSync(gamedevUserData(dir))).toBe(false);
    });
  });
});
