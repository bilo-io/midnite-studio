import { describe, expect, it } from 'vitest';

import { KNOWLEDGE_PERF_METRICS, knowledgeVariantMarkName } from './perf';
import { PerfMarkSchema } from './perf';

describe('knowledge variant marks (Phase 89 Theme J)', () => {
  it('names a mark per variant and metric', () => {
    expect(knowledgeVariantMarkName('telemetry-3d', 'ttfp')).toBe('knowledge-telemetry-3d-ttfp');
  });

  it('stays inside the wire schema name cap for every metric and a long id', () => {
    for (const metric of KNOWLEDGE_PERF_METRICS) {
      const name = knowledgeVariantMarkName('a-very-long-variant-id-indeed', metric);
      expect(PerfMarkSchema.safeParse({ name, tMs: 1 }).success).toBe(true);
    }
  });
});
