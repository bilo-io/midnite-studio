import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TempRepo } from '../testing/temp-repo';
import { parseChangedPaths, readChangedPaths } from './changed-paths';

let repo: TempRepo;

beforeEach(async () => {
  repo = await TempRepo.create();
});

afterEach(async () => {
  await repo.cleanup();
});

describe('readChangedPaths', () => {
  it('lists each commit’s paths in one call, root commit included, and odd names intact', async () => {
    const root = await repo.commitFile('a.txt', 'a', 'root');
    await repo.writeFile('dir/with space\tand tab.ts', 'x');
    await repo.git(['add', '-A']);
    const second = await repo.commitFile('b.txt', 'b', 'second');
    const result = await readChangedPaths(repo.path, [root, second]);
    expect(result[root]).toEqual(['a.txt']);
    expect(result[second]?.sort()).toEqual(['b.txt', 'dir/with space\tand tab.ts']);
  });

  it('drops an unknown sha and still answers for the rest', async () => {
    const sha = await repo.commitFile('a.txt', 'a', 'root');
    const result = await readChangedPaths(repo.path, [sha, 'f'.repeat(40)]);
    expect(Object.keys(result)).toEqual([sha]);
  });

  it('parses an empty record set', () => {
    expect(parseChangedPaths('')).toEqual({});
  });
});
