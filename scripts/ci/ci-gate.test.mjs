import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { SKIPPABLE, verdict } from './ci-gate.mjs';

const needs = (outputs, results = {}) => ({
  'detect-changes': { result: 'success', outputs },
  ...Object.fromEntries(['gate-node', 'gate-audit', 'gate-node-app-test', 'gate-native', 'e2e'].map((j) => [j, { result: results[j] ?? 'success' }])),
});

describe('ci-gate', () => {
  it('passes when all ran, and when a lane was ruled out', () => {
    expect(verdict(needs({}))).toEqual([]);
    expect(verdict(needs({ run_native: 'false', run_e2e: 'false' }, { 'gate-native': 'skipped', e2e: 'skipped' }))).toEqual([]);
  });

  it('fails on a failure, a cancellation and a skip nobody asked for', () => {
    expect(verdict(needs({ run_e2e: 'true' }, { 'gate-node': 'failure', 'gate-native': 'cancelled', e2e: 'skipped' }))).toHaveLength(3);
    expect(verdict(needs({}, { e2e: 'skipped' }))).toHaveLength(1);
    expect(verdict(needs({ run_node: 'false' }, { 'gate-node': 'skipped' }))).toHaveLength(1);
  });

  it('fails when detection did, whatever else says', () => {
    expect(verdict({ ...needs({}), 'detect-changes': { result: 'failure' } })).toHaveLength(1);
    expect(verdict({})).toHaveLength(1);
  });

  it('waits for every gating job, and skips by the outputs the workflow uses', () => {
    const yml = readFileSync(path.resolve(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
    const job = (name) => yml.split(new RegExp(`^  ${name}:$`, 'm'))[1].split(/^ {2}[\w-]+:$/m)[0];
    expect(job('ci-gate')).toContain('needs: [detect-changes, gate-node, gate-audit, gate-node-app-test, gate-native, e2e]');
    for (const [name, output] of Object.entries(SKIPPABLE)) expect(job(name)).toContain(`if: needs.detect-changes.outputs.${output} == 'true'`);
  });
});
