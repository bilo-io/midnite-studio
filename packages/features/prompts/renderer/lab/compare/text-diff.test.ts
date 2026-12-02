// vitest: two model outputs as a FileDiff for the app's diff renderer.
import { FileDiffSchema } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { changedSpan, outputDiff } from './text-diff';

const labels = { before: 'llama3', after: 'claude' };

describe('outputDiff', () => {
  it('keeps shared lines as context and pairs a changed line with an intraline span', () => {
    const diff = outputDiff('Intro\nThe answer is 41.\nBye', 'Intro\nThe answer is 42.\nBye\nP.S.', labels);
    expect(FileDiffSchema.parse(diff)).toBeTruthy();
    expect(diff).toMatchObject({ path: 'claude', oldPath: 'llama3', insertions: 2, deletions: 1 });
    const lines = diff.hunks[0]!.lines;
    expect(lines.map((l) => `${l.kind}:${l.text}`)).toEqual(['ctx:Intro', 'del:The answer is 41.', 'add:The answer is 42.', 'ctx:Bye', 'add:P.S.']);
    expect(lines[1]!.ranges).toEqual([{ start: 15, end: 16 }]);
    expect(lines[4]).toMatchObject({ oldNo: null, newNo: 4 });
  });

  it('has no changes for identical outputs and no hunks for two empty ones', () => {
    expect(outputDiff('same\n', 'same', labels)).toMatchObject({ insertions: 0, deletions: 0 });
    expect(outputDiff('', '', labels).hunks).toEqual([]);
  });

  it('treats an empty side as all added', () => {
    expect(outputDiff('', 'a\nb', labels)).toMatchObject({ insertions: 2, deletions: 0 });
  });
});

describe('changedSpan', () => {
  it('trims the common prefix and suffix', () => {
    expect(changedSpan('abcXdef', 'abcYYdef')).toEqual([{ start: 3, end: 4 }]);
    expect(changedSpan('same', 'same')).toEqual([]);
  });
});
