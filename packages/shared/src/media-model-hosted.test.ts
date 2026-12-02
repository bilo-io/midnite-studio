import { describe, expect, it } from 'vitest';

import { SECRET_KEYS } from './domain/secrets';
import { findEgressEntry } from './egress';
import { HOSTED_MODEL_PROVIDER_INFO, HOSTED_MODEL_PROVIDERS, hostedBlockedReason, hostedOffDeviceNotice } from './media-model-hosted';

describe('hosted 3D providers (Phase 103 Theme K)', () => {
  it.each(HOSTED_MODEL_PROVIDERS)('%s: key slot in the vault, API and download hosts registered for media-model', (provider) => {
    const info = HOSTED_MODEL_PROVIDER_INFO[provider];
    expect(SECRET_KEYS).toContain(info.secretKey);
    expect(info.apiOrigin.startsWith('https://')).toBe(true);
    expect(findEgressEntry(info.apiOrigin, 'media-model')?.owner).toBe('media-model');
    for (const suffix of info.downloadHostSuffixes) expect(findEgressEntry(`https://cdn.${suffix}/m.glb`, 'media-model')?.owner).toBe('media-model');
  });

  it('the notice says what leaves the Mac, to whom, and who bills it', () => {
    const text = hostedOffDeviceNotice('tripo');
    expect(text).toContain('off this Mac');
    expect(text).toContain('Tripo');
    expect(text).toContain('bills');
  });

  it('blocks Generate in order: key, notice, running, input', () => {
    const base = { provider: 'meshy' as const, hasKey: true, acknowledged: true, prompt: 'a chair', hasImage: false, running: false };
    expect(hostedBlockedReason({ ...base, hasKey: undefined })).toMatch(/Checking/);
    expect(hostedBlockedReason({ ...base, hasKey: false, acknowledged: false })).toMatch(/Meshy API key/);
    expect(hostedBlockedReason({ ...base, acknowledged: false })).toMatch(/off-device notice/);
    expect(hostedBlockedReason({ ...base, running: true })).toMatch(/already running/);
    expect(hostedBlockedReason({ ...base, prompt: '  ' })).toMatch(/Describe/);
    expect(hostedBlockedReason({ ...base, prompt: '', hasImage: true })).toBeNull();
    expect(hostedBlockedReason(base)).toBeNull();
  });
});
