import { failure, ok, type GitOpResult } from '@midnite/studio-shared';

import { failureText, succeeded, type ContainerExec } from '../container/exec-port';

/**
 * Tailscale as the first way off this Mac (Phase 119 Theme K.2). If `tailscale` is installed and logged in,
 * `tailscale serve` publishes the loopback forge over HTTPS on the tailnet under the Mac's MagicDNS name, so
 * the forge keeps listening on 127.0.0.1 only and Tailscale terminates TLS with a certificate it provisions.
 * Every call goes through the injected exec port; nothing here spawns a process or touches the network.
 */

/** The CLI on PATH, then the one the Mac App Store / standalone app ships inside its bundle. */
export const TAILNET_BINARIES = ['tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'] as const;

export type TailnetStatus =
  | { state: 'not-installed' }
  | { state: 'logged-out'; binary: string; reason: string }
  | { state: 'ready'; binary: string; dnsName: string };

/** A MagicDNS name: dotted labels, no wildcard, no scheme, no path. */
const DNS_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export function parseTailnetStatus(stdout: string): { running: boolean; dnsName: string | null; reason: string } {
  try {
    const parsed = JSON.parse(stdout) as { BackendState?: unknown; Self?: { DNSName?: unknown } };
    const running = parsed.BackendState === 'Running';
    const raw = typeof parsed.Self?.DNSName === 'string' ? parsed.Self.DNSName.replace(/\.$/, '').toLowerCase() : '';
    const dnsName = DNS_NAME.test(raw) ? raw : null;
    return { running, dnsName, reason: running ? '' : `Tailscale is ${String(parsed.BackendState ?? 'not running')}.` };
  } catch {
    return { running: false, dnsName: null, reason: 'Tailscale did not answer.' };
  }
}

export async function tailnetDetect(exec: ContainerExec): Promise<TailnetStatus> {
  for (const binary of TAILNET_BINARIES) {
    const r = await exec(binary, ['status', '--json']);
    if (!r.ok && r.reason === 'not-installed') continue;
    // The CLI exits non-zero when the daemon is stopped but still prints the state; read it either way.
    const parsed = r.ok ? parseTailnetStatus(r.stdout) : { running: false, dnsName: null, reason: r.hint };
    if (parsed.running && parsed.dnsName) return { state: 'ready', binary, dnsName: parsed.dnsName };
    return { state: 'logged-out', binary, reason: parsed.running ? 'This Mac has no MagicDNS name (enable MagicDNS and HTTPS in the Tailscale admin console).' : parsed.reason };
  }
  return { state: 'not-installed' };
}

/** The forge's URL as a machine on the tailnet reaches it. */
export const tailnetUrl = (dnsName: string, httpsPort: number): string =>
  httpsPort === 443 ? `https://${dnsName}/` : `https://${dnsName}:${httpsPort}/`;

const validPort = (n: number): boolean => Number.isInteger(n) && n > 0 && n < 65_536;

/** `tailscale serve --bg --https=<port> http://127.0.0.1:<target>` — HTTPS on the tailnet, the target stays loopback. */
export async function tailnetServe(
  exec: ContainerExec,
  binary: string,
  options: { httpsPort: number; targetPort: number },
): Promise<GitOpResult> {
  if (!validPort(options.httpsPort) || !validPort(options.targetPort)) return failure('invalid port');
  const r = await exec(binary, ['serve', '--bg', `--https=${options.httpsPort}`, `http://127.0.0.1:${options.targetPort}`]);
  return succeeded(r) ? ok() : failure(`tailscale serve failed: ${failureText(r)}`);
}

/** Takes the forge off the tailnet. Already off is success. */
export async function tailnetServeOff(exec: ContainerExec, binary: string, httpsPort: number): Promise<GitOpResult> {
  if (!validPort(httpsPort)) return failure('invalid port');
  const r = await exec(binary, ['serve', `--https=${httpsPort}`, 'off']);
  return succeeded(r) ? ok() : failure(`tailscale serve off failed: ${failureText(r)}`);
}

/** `tailscale serve --bg --tcp=<port> tcp://127.0.0.1:<target>` — raw TCP on the tailnet, for Git over SSH (Theme K.4). */
export async function tailnetServeTcp(
  exec: ContainerExec,
  binary: string,
  options: { tcpPort: number; targetPort: number },
): Promise<GitOpResult> {
  if (!validPort(options.tcpPort) || !validPort(options.targetPort)) return failure('invalid port');
  const r = await exec(binary, ['serve', '--bg', `--tcp=${options.tcpPort}`, `tcp://127.0.0.1:${options.targetPort}`]);
  return succeeded(r) ? ok() : failure(`tailscale serve (ssh) failed: ${failureText(r)}`);
}

export async function tailnetServeTcpOff(exec: ContainerExec, binary: string, tcpPort: number): Promise<GitOpResult> {
  if (!validPort(tcpPort)) return failure('invalid port');
  const r = await exec(binary, ['serve', `--tcp=${tcpPort}`, 'off']);
  return succeeded(r) ? ok() : failure(`tailscale serve off (ssh) failed: ${failureText(r)}`);
}
