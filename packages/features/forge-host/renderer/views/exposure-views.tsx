import { useState } from 'react';

import { FORGE_HOST_EXPOSURE_MODES, type ForgeHostExposure, type ForgeHostExposureMode } from '@midnite/studio-shared';
import { useFrameChrome } from '@midnite/studio-frame';

import { confirmExposeForge } from '../confirms';

const COPY: Record<ForgeHostExposureMode, { label: string; detail: string }> = {
  off: { label: 'This Mac only', detail: 'The forge listens on 127.0.0.1 and nothing else. The default.' },
  tailscale: { label: 'Tailscale', detail: 'HTTPS on your tailnet through “tailscale serve”, at this Mac’s MagicDNS name. Needs Tailscale installed and signed in.' },
  lan: { label: 'Local network', detail: 'HTTPS on one interface address, with a certificate from a local authority that other machines trust once. Never plain HTTP.' },
};

/**
 * Settings ▸ Midnite Git ▸ Reachability (Phase 119 Theme K). Off until chosen, and turning it on is behind a confirm
 * that says what becomes reachable and from where. A change applies the next time the forge starts.
 */
export function ExposureSection({ exposure, onSave, disabled }: { exposure: ForgeHostExposure | undefined; onSave: (next: ForgeHostExposure) => void; disabled?: boolean }) {
  const dialogs = useFrameChrome().useDialogs();
  const current = exposure?.mode ?? 'off';
  const [address, setAddress] = useState(exposure?.lanAddress ?? '');

  const choose = (mode: ForgeHostExposureMode): void => {
    if (mode === current) return;
    if (mode === 'off') return onSave({ mode: 'off', ...(exposure?.lanAddress ? { lanAddress: exposure.lanAddress } : {}) });
    if (mode === 'lan' && !address.trim()) return dialogs.notify({ title: 'Enter an interface address first', body: 'Type this Mac’s address on the network (for example 192.168.1.20), then choose Local network.' });
    confirmExposeForge(dialogs, mode, address.trim(), () => onSave({ mode, ...(mode === 'lan' ? { lanAddress: address.trim() } : {}) }));
  };

  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled} data-testid="forge-exposure">
      <legend className="mb-1 text-sm font-semibold">Reachable from other machines</legend>
      {FORGE_HOST_EXPOSURE_MODES.map((mode) => (
        <label key={mode} className="flex cursor-pointer items-start gap-2 rounded-md p-2 text-sm hover:bg-accent">
          <input type="radio" name="forge-exposure" value={mode} checked={current === mode} onChange={() => choose(mode)} className="mt-1" />
          <span className="flex flex-col">
            <span>{COPY[mode].label}</span>
            <span className="text-xs opacity-70">{COPY[mode].detail}</span>
          </span>
        </label>
      ))}
      <label className="flex flex-col gap-1 text-xs">
        <span className="opacity-70">Local network: interface address</span>
        <input aria-label="LAN interface address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.20" className="rounded-md border px-2 py-1 text-sm" />
      </label>
      {current !== 'off' ? (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            aria-label="Git over SSH"
            checked={exposure?.ssh !== false}
            onChange={(e) => {
              const { ssh: _ssh, ...rest } = exposure ?? { mode: current };
              onSave(e.target.checked ? rest : { ...rest, ssh: false });
            }}
          />
          <span>Git over SSH, on port 3940 (Forgejo’s built-in server, never 22)</span>
        </label>
      ) : null}
      <p className="text-xs opacity-70">Registration stays off and sign-in stays required. Turn on two-factor authentication for every account you add.</p>
    </fieldset>
  );
}
