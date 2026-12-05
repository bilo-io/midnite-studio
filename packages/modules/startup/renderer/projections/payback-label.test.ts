import { describe, expect, it } from 'vitest';

import { paybackLabelPosition } from './payback-label';

describe('paybackLabelPosition', () => {
  it('puts the label right of a marker at the left edge (month 1)', () => {
    expect(paybackLabelPosition(0, 24)).toBe('insideTopLeft');
  });
  it('keeps it right through the middle of the horizon', () => {
    expect(paybackLabelPosition(12, 24)).toBe('insideTopLeft');
  });
  it('flips left near the right edge', () => {
    expect(paybackLabelPosition(22, 24)).toBe('insideTopRight');
  });
  it('is safe for a one-month horizon', () => {
    expect(paybackLabelPosition(0, 1)).toBe('insideTopLeft');
  });
});
