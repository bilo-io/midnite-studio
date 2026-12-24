import { describe, expect, it } from 'vitest';
import { checkE2eBudget, findOrphans, MAX_DECLARED_E2E, scanSpecSource } from './e2e-budget.mjs';

describe('checkE2eBudget', () => {
  it('passes when declared count and visual budget are within limits', () => {
    const result = checkE2eBudget({
      declaredCount: 267,
      visualSizes: [15_000, 20_000],
      unitTimingViolations: [],
    });
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/e2e-budget OK: 267 declared E2E test\(s\)/);
  });

  it('fails when declared functional test count exceeds the ratchet cap', () => {
    const result = checkE2eBudget(
      { declaredCount: 434, visualSizes: [], unitTimingViolations: [] },
      { maxDeclaredE2e: 433 },
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain('434 functional E2E tests declared, over the committed ratchet cap of 433');
    expect(result.message).toContain('A new test belongs in Vitest unless it requires a real browser capability');
  });

  it('fails when visual budget is exceeded', () => {
    const hugeSizes = [4 * 1024 * 1024]; // 4 MB > 3 MB cap
    const result = checkE2eBudget({
      declaredCount: 100,
      visualSizes: hugeSizes,
      unitTimingViolations: [],
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('visual-budget FAILED');
  });

  it('fails when unit timing violations are present', () => {
    const result = checkE2eBudget({
      declaredCount: 100,
      visualSizes: [],
      unitTimingViolations: [
        {
          file: 'packages/desktop/src/example.test.ts',
          line: 42,
          lineContent: 'expect(elapsed).toBeLessThan(50);',
        },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Found 1 wall-clock duration assertion(s) in unit tests');
    expect(result.message).toContain('packages/desktop/src/example.test.ts:42 -> expect(elapsed).toBeLessThan(50);');
    expect(result.message).toContain('Unit tests must not assert wall-clock durations');
  });

  it('reports multiple budget breaches simultaneously', () => {
    const result = checkE2eBudget(
      {
        declaredCount: 500,
        visualSizes: [4 * 1024 * 1024],
        unitTimingViolations: [
          {
            file: 'foo.test.ts',
            line: 10,
            lineContent: 'expect(Date.now() - t0).toBeLessThan(100);',
          },
        ],
      },
      { maxDeclaredE2e: 433 },
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain('500 functional E2E tests declared, over the committed ratchet cap of 433');
    expect(result.message).toContain('visual-budget FAILED');
    expect(result.message).toContain('Found 1 wall-clock duration assertion(s)');
  });

  it('the committed ratchet cap matches its own committed value (lowered by Phase 116 Theme C waves 2-7 and C7a, ending at 267, then raised once to 268 for a scroll regression only a real layout can show; lower it again when specs move to Vitest, never raise it for what Vitest can test)', () => {
    expect(MAX_DECLARED_E2E).toBe(268);
  });
});

describe('scanSpecSource', () => {
  const scan = (src) => scanSpecSource('packages/app/e2e/x.spec.ts', src);

  it('flags a screenshot written to a path, in either call shape', () => {
    expect(scan("await el.screenshot({ path: 'a.png' });").disk).toHaveLength(1);
    expect(scan("await el.screenshot({ type: 'png', path: p });").disk).toHaveLength(1);
    expect(scan("await el.screenshot('a.png');").disk).toHaveLength(1);
  });

  it('lets an in-memory screenshot through', () => {
    expect(scan('const buf = await canvas.screenshot();').disk).toHaveLength(0);
    expect(scan('const raster = decodePng(await page.screenshot({ clip: box }));').disk).toHaveLength(0);
  });

  it('flags a bare waitForTimeout and reports its line', () => {
    const { timeouts } = scan('test(1);\nawait page.waitForTimeout(300);\n');
    expect(timeouts).toHaveLength(1);
    expect(timeouts[0].line).toBe(2);
  });

  it('accepts an allow-timeout reason on the same or the preceding line', () => {
    expect(scan('await page.waitForTimeout(80); // allow-timeout: dnd-kit swallows the click').timeouts).toHaveLength(0);
    expect(scan('// allow-timeout: debounce\nawait page.waitForTimeout(600);').timeouts).toHaveLength(0);
  });

  it('rejects an allow-timeout marker with no reason, and ignores commented-out calls', () => {
    expect(scan('await page.waitForTimeout(80); // allow-timeout:').timeouts).toHaveLength(1);
    expect(scan('// await page.waitForTimeout(80);').timeouts).toHaveLength(0);
  });
});

describe('spec header guard', () => {
  const scan = (src) => scanSpecSource('packages/app/e2e/x.spec.ts', src);

  it('accepts a capability or candidate header on the first lines', () => {
    expect(scan('// e2e-capability: computed CSS\nimport x;').headerless).toBe(false);
    expect(scan('// e2e-candidate: pure DOM — migrate to Vitest\nimport x;').headerless).toBe(false);
  });

  it('flags a spec with no header, or an empty one', () => {
    expect(scan("import { test } from '@playwright/test';\n").headerless).toBe(true);
    expect(scan('// e2e-capability:\nimport x;').headerless).toBe(true);
  });

  it('fails the budget naming the headerless spec', () => {
    const r = checkE2eBudget({
      declaredCount: 1,
      visualSizes: [],
      unitTimingViolations: [],
      headerViolations: [{ file: 'packages/app/e2e/x.spec.ts', line: 1, lineContent: '' }],
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('without a capability header');
  });
});

describe('findOrphans', () => {
  it('keeps an image whose docs/screenshots path is mentioned and drops the rest', () => {
    const corpus = '![x](docs/screenshots/website-wordmark/candidates.png) and ../screenshots/a.png';
    expect(findOrphans(['website-wordmark/candidates.png', 'a.png', 'b/a.png', 'other/c.png'], corpus)).toEqual([
      'b/a.png',
      'other/c.png',
    ]);
  });
});

describe('checkE2eBudget invariants', () => {
  const base = { declaredCount: 1, visualSizes: [], unitTimingViolations: [] };
  const v = { file: 'packages/app/e2e/x.spec.ts', line: 3, lineContent: 'await page.waitForTimeout(1);' };

  it('fails on a disk screenshot, an orphaned image and an un-allowlisted sleep', () => {
    const r = checkE2eBudget({
      ...base,
      diskScreenshotViolations: [v],
      orphanedScreenshots: ['docs/screenshots/a/b.png'],
      timeoutViolations: [v],
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('disk screenshot(s) in functional E2E');
    expect(r.message).toContain('docs/screenshots/a/b.png');
    expect(r.message).toContain('un-allowlisted waitForTimeout');
  });

  it('passes when none are present', () => {
    expect(
      checkE2eBudget({ ...base, diskScreenshotViolations: [], orphanedScreenshots: [], timeoutViolations: [] }).ok,
    ).toBe(true);
  });
});
