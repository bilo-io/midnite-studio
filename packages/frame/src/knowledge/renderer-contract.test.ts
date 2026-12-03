// Layer: vitest — pure registry logic, no DOM/canvas involved. `load()`
// itself is deliberately NOT exercised here: it dynamically imports
// `use-sigma-graph.tsx`, and importing sigma at all — not just instantiating
// it — reaches into `WebGL2RenderingContext` at module scope, which jsdom
// does not define (the real coverage for that path is
// `knowledge-canvas.spec.ts`'s Playwright suite, a real browser).
import { describe, expect, it } from 'vitest';

import { DEFAULT_VARIANT_ID, resolveVariant, VARIANTS } from './renderer-contract';

describe('renderer-contract', () => {
  it('registers Theme D’s four sigma looks, the 3D presentation styles Theme F’s force-graph Theme G’s cytoscape Theme H’s vis-network and Theme I’s d3-force', () => {
    expect(VARIANTS.map((v) => v.id)).toEqual([
      'atlas',
      'constellation',
      'orbit',
      'clusters',
      'telemetry-3d',
      'synapse-3d',
      'force-graph',
      'cytoscape',
      'vis-network',
      'd3-force',
    ]);
    expect(DEFAULT_VARIANT_ID).toBe('atlas');
  });

  it('sigma looks share one load() reference and 3D styles share one load() reference — no remount switching within an engine', () => {
    const sigmaVariants = VARIANTS.filter((v) => v.engine === 'sigma');
    expect(sigmaVariants).toHaveLength(4);
    expect(new Set(sigmaVariants.map((v) => v.load)).size).toBe(1);

    const threeDVariants = VARIANTS.filter((v) => v.engine === 'canvas-3d');
    expect(threeDVariants).toHaveLength(2);
    expect(new Set(threeDVariants.map((v) => v.load)).size).toBe(1);
  });

  it('resolves a known id to its own registry entry', () => {
    expect(resolveVariant('atlas').id).toBe('atlas');
    expect(resolveVariant('constellation').id).toBe('constellation');
    expect(resolveVariant('orbit').id).toBe('orbit');
    expect(resolveVariant('clusters').id).toBe('clusters');
    expect(resolveVariant('telemetry-3d').id).toBe('telemetry-3d');
    expect(resolveVariant('synapse-3d').id).toBe('synapse-3d');
  });

  it('falls back to the default variant for an unknown or removed id — Decision 1', () => {
    expect(resolveVariant('some-retired-library').id).toBe(DEFAULT_VARIANT_ID);
    expect(resolveVariant('').id).toBe(DEFAULT_VARIANT_ID);
    // A stale localStorage value from before Theme D's rename falls back too.
    expect(resolveVariant('sigma').id).toBe(DEFAULT_VARIANT_ID);
  });

  it('sigma consumes worker-computed layout coordinates (Phase 89 Theme E, Decision 9)', () => {
    expect(resolveVariant('sigma').consumesWorkerLayout).toBe(true);
  });

  it('every entry has a unique id, a label, an icon and a loader, and resolves to itself', () => {
    expect(new Set(VARIANTS.map((v) => v.id)).size).toBe(VARIANTS.length);
    expect(new Set(VARIANTS.map((v) => v.label)).size).toBe(VARIANTS.length);
    for (const variant of VARIANTS) {
      expect(variant.label.trim()).not.toBe('');
      expect(variant.icon).toBeTruthy();
      expect(typeof variant.load).toBe('function');
      expect(resolveVariant(variant.id)).toBe(variant);
    }
  });

  it('the default is the first registered variant, and no variant declares a gate limit yet', () => {
    expect(DEFAULT_VARIANT_ID).toBe(VARIANTS[0]!.id);
    expect(resolveVariant('unknown')).toBe(VARIANTS[0]);
    expect(VARIANTS.some((v) => v.maxNodes !== undefined || v.maxEdges !== undefined)).toBe(false);
  });

  it('only the variants that compute their own layout opt out of the worker layout row', () => {
    expect(VARIANTS.filter((v) => !v.consumesWorkerLayout).map((v) => v.id)).toEqual(['orbit', 'd3-force']);
  });
});
