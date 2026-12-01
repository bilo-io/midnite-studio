import { request } from 'node:https';
import { hostname as osHostname } from 'node:os';
import { join } from 'node:path';

import { ok, type ForgeHostExposure, type GitOpResult } from '@midnite/studio-shared';

import { isExposableAddress } from '../container/container-runtime';
import type { ContainerExec } from '../container/exec-port';
import type { ForgejoExposure } from '../container/forgejo-config';
import { lanTlsEnsure, lanTlsHostName, type LanTlsMaterial } from './lan-tls';
import { tailnetDetect, tailnetServe, tailnetServeOff, tailnetUrl } from './tailnet';

/**
 * Turns `Settings ▸ Midnite Git ▸ exposure` into what a start needs (Phase 119 Theme K): the Forgejo config, the
 * URL the dashboard shows, the health probe that reaches the forge as it is actually served, and the steps that
 * bring the reachability up and down. `off` (the default, and an absent setting) resolves to no plan at all, so
 * the supervisor runs its original code path untouched.
 */

export type ExposureHealth = { url: string; fetch: (url: string, init: { signal: AbortSignal }) => Promise<{ status: number }> };

export type ExposurePlan = {
  mode: 'tailscale' | 'lan';
  /** The Forgejo configuration (`ROOT_URL`, TLS, the extra publish). */
  exposure: ForgejoExposure;
  /** What a client on another machine opens. */
  url: string;
  /** Set when the forge is not reachable over plain loopback HTTP (LAN serves HTTPS itself). */
  health?: ExposureHealth;
  /** Runs once the forge is healthy: `tailscale serve` on, for the tailnet mode. */
  activate(): Promise<GitOpResult>;
  /** Runs on stop. Never throws. */
  deactivate(): Promise<void>;
  /** LAN: the CA and certificate, so the dashboard can show how to trust them. */
  tls?: LanTlsMaterial;
};

/** `plan: null` is today's loopback-only forge; `warning` says why a requested exposure did not come up. */
export type ExposureResolution = { plan: ExposurePlan | null; warning?: string };

export type ExposureDeps = {
  exec: ContainerExec;
  port: number;
  /** The directory the LAN CA and certificate live in. */
  tlsDir: string;
  hostname?: () => string;
  ensureTls?: typeof lanTlsEnsure;
  detectTailnet?: typeof tailnetDetect;
};

export const defaultExposureTlsDir = (root: string): string => join(root, 'tls');

/** A health probe that talks TLS to 127.0.0.1 while presenting the `.local` name, trusting only the local CA. */
export function lanTlsHealthFetch(caPem: string, serverName: string, port: number): ExposureHealth['fetch'] {
  return (url, init) =>
    new Promise((resolve, reject) => {
      const path = new URL(url).pathname;
      const req = request({ host: '127.0.0.1', port, path, method: 'GET', ca: caPem, servername: serverName, signal: init.signal }, (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0 });
      });
      req.on('error', reject);
      req.end();
    });
}

export async function exposureResolve(setting: ForgeHostExposure | undefined, deps: ExposureDeps): Promise<ExposureResolution> {
  if (!setting || setting.mode === 'off') return { plan: null };
  if (setting.mode === 'tailscale') {
    const status = await (deps.detectTailnet ?? tailnetDetect)(deps.exec);
    if (status.state === 'not-installed') return { plan: null, warning: 'Reachability is on, but Tailscale is not installed; the forge is reachable from this Mac only.' };
    if (status.state === 'logged-out') return { plan: null, warning: `Reachability is on, but Tailscale is not ready (${status.reason}); the forge is reachable from this Mac only.` };
    const url = tailnetUrl(status.dnsName, deps.port);
    return {
      plan: {
        mode: 'tailscale',
        exposure: { kind: 'tailscale', rootUrl: url, domain: status.dnsName },
        url,
        activate: () => tailnetServe(deps.exec, status.binary, { httpsPort: deps.port, targetPort: deps.port }),
        deactivate: async () => {
          await tailnetServeOff(deps.exec, status.binary, deps.port).catch(() => undefined);
        },
      },
    };
  }
  const address = setting.lanAddress ?? '';
  if (!isExposableAddress(address))
    return { plan: null, warning: `Reachability is on, but ${address || 'no interface'} is not a usable LAN address; the forge is reachable from this Mac only.` };
  const hostName = lanTlsHostName((deps.hostname ?? osHostname)());
  const tls = await (deps.ensureTls ?? lanTlsEnsure)({ dir: deps.tlsDir, hostName, addresses: [address] });
  const url = `https://${hostName}:${deps.port}/`;
  return {
    plan: {
      mode: 'lan',
      exposure: { kind: 'lan', rootUrl: url, domain: hostName, address, tlsDir: tls.dir },
      url,
      health: { url: `https://${hostName}:${deps.port}/api/healthz`, fetch: lanTlsHealthFetch(tls.caPem, hostName, deps.port) },
      activate: async () => ok(),
      deactivate: async () => undefined,
      tls,
    },
  };
}
