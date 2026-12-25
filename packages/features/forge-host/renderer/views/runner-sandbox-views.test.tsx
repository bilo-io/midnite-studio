// @vitest-environment jsdom
// vitest/jsdom: DOM text and roles — no browser capability needed.
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { ForgeHostRunnerSandboxStatus } from '@midnite/studio-shared';

import { RunnerSandboxSummary } from './runner-sandbox-views';

afterEach(cleanup);

const guarantees: ForgeHostRunnerSandboxStatus['guarantees'] = [
  { id: 'no-runtime-socket', status: 'enforced', note: 'no socket' },
  { id: 'egress', status: 'advisory', note: 'untested on Docker Desktop' },
  { id: 'job-user', status: 'off', note: 'jobs run as root' },
  { id: 'disk', status: 'not-enforceable', note: 'no per-container disk quota' },
];

describe('RunnerSandboxSummary', () => {
  it('names what cannot be enforced instead of leaving it out', () => {
    render(<RunnerSandboxSummary sandbox={{ state: 'applied', guarantees }} />);
    const section = screen.getByTestId('runner-sandbox');
    expect(section.textContent).toContain('1 not enforceable here');
    const items = within(section).getAllByRole('listitem', { hidden: true }).map((li) => li.textContent);
    expect(items).toEqual([
      'enforced: no socket',
      'advisory: untested on Docker Desktop',
      'off: jobs run as root',
      'not enforceable: no per-container disk quota',
    ]);
    expect(section.textContent).toContain('not yet on a live runtime');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says when the saved settings are not what is running, and how to apply them', () => {
    render(<RunnerSandboxSummary sandbox={{ state: 'pending', guarantees }} />);
    expect(screen.getByRole('status').textContent).toMatch(/earlier settings.*Stop and start the forge/);
  });

  it('claims no running sandbox when there is none', () => {
    render(<RunnerSandboxSummary sandbox={{ state: 'not-running', guarantees: [] }} />);
    expect(screen.getByTestId('runner-sandbox').textContent).toContain('No sandboxed runner is running.');
  });
});
