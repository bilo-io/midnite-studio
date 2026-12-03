import { describe, expect, it, vi } from 'vitest';

import { CHANNELS, ForgeHostRequestSchema } from '@midnite/studio-shared';

import { createForgeHostBridge } from './bridge';

describe('createForgeHostBridge', () => {
  it('sends every method as one op on the forgeHost channel, each a valid request', async () => {
    const call = vi.fn(async () => ({ ok: true }));
    const b = createForgeHostBridge({ call } as never);
    await b.status();
    await b.picker();
    await b.parseUrl({ url: 'https://github.com/a/b' });
    await b.saveSelection({ repos: [], interval: 'manual' });
    await b.forgeStart();
    await b.forgeStop();
    await b.settings();
    await b.saveSettings({ settings: { startMode: 'while-open' } });
    await b.importMirrors();
    await b.importMirrors({ keys: ['github.com/a/b'] });
    await b.mirrorBlastRadius({ key: 'github.com/a/b' });
    await b.deleteMirror({ key: 'github.com/a/b' });
    await b.removeRunner({ id: 3 });
    await b.runs({ owner: 'me', repo: 'app' });
    await b.downloadArtifacts({ owner: 'me', repo: 'app', runId: 9 });
    await b.drillRun();
    await b.restoreMirror({ key: 'github.com/a/b', target: { kind: 'forgejo' } });
    await b.restoreMirror({ key: 'github.com/a/b', target: { kind: 'url', url: 'https://example.com/a/b.git' } });
    await b.replayMetadata({ key: 'github.com/a/b', targetUrl: 'https://example.com/a/b.git' });
    for (const [channel, req] of call.mock.calls as unknown as [string, unknown][]) {
      expect(channel).toBe(CHANNELS.forgeHost);
      expect(ForgeHostRequestSchema.safeParse(req).success).toBe(true);
    }
    expect(call).toHaveBeenCalledTimes(19);
  });
});
