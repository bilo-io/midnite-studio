import { execFile } from 'node:child_process';
import { describe, expect, it } from 'vitest';

import { probeLaunchClis } from './launch-clis';

describe('probeLaunchClis', () => {
  it('reads each answer past rc-file noise, and leaves out a CLI the shell never reached', async () => {
    const clis = await probeLaunchClis(async () => ({
      output: 'welcome\n/opt/bin/hermes\n\n__MSTUDIO_CLI_claude=1\n\n__MSTUDIO_CLI_opencode=0\n',
    }));
    expect(clis).toEqual([
      { id: 'claude', installed: true },
      { id: 'opencode', installed: false },
    ]);
  });

  it('asks a question a real shell can answer', async () => {
    const clis = await probeLaunchClis(
      (command) =>
        new Promise((resolve) => {
          execFile('/bin/sh', ['-c', command], { env: { PATH: '/nonexistent' } }, (_error, output) => resolve({ output }));
        }),
    );
    expect(clis.map((c) => c.installed)).toEqual([false, false, false, false]);
  });
});
