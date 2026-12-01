import { z } from 'zod';

import { failureText, succeeded, type ContainerExec } from './exec-port';

/**
 * Container-runtime detection (Phase 119 Theme B). Three runtimes, probed in preference order —
 * Apple `container` (native on Apple silicon, one lightweight VM per container), then Colima, then
 * Docker — each by non-interactive commands through the exec port. Detection reports and never
 * installs, starts or configures anything; what to install is Setup's job (Theme H).
 */

export const ContainerRuntimeKindSchema = z.enum(['apple-container', 'colima', 'docker']);
export type ContainerRuntimeKind = z.infer<typeof ContainerRuntimeKindSchema>;

/** The order a runtime is chosen in when several are present and running. */
export const RUNTIME_PREFERENCE: readonly ContainerRuntimeKind[] = ['apple-container', 'colima', 'docker'];

export const RuntimeProbeSchema = z.object({
  kind: ContainerRuntimeKindSchema,
  /** The CLI answered a version query. */
  installed: z.boolean(),
  version: z.string().nullable(),
  /** Installed *and* running, so a container can be started now. */
  ok: z.boolean(),
  /** Why `ok` is false, in a sentence the dashboard can show as it is; null when ok. */
  reason: z.string().nullable(),
});
export type RuntimeProbe = z.infer<typeof RuntimeProbeSchema>;

export const RuntimeDetectionSchema = z.object({
  probes: z.array(RuntimeProbeSchema),
  /** The first `ok` runtime in {@link RUNTIME_PREFERENCE} order, or null when none can run a container. */
  selected: ContainerRuntimeKindSchema.nullable(),
});
export type RuntimeDetection = z.infer<typeof RuntimeDetectionSchema>;

/** Probes answer in well under this; a hung daemon must not hold the dashboard up. */
const PROBE_TIMEOUT_MS = 10_000;

/** The first dotted version number in a CLI's banner (`container CLI version 0.6.0 (build …)`). */
export function parseVersion(text: string): string | null {
  return /\d+\.\d+(?:\.\d+)?/.exec(text)?.[0] ?? null;
}

async function version(exec: ContainerExec, command: string, args: readonly string[]): Promise<string | null | false> {
  const r = await exec(command, args, { timeoutMs: PROBE_TIMEOUT_MS });
  if (!r.ok) return false;
  // `docker version` prints the client's version and then exits 1 when no daemon answers.
  return parseVersion(r.stdout);
}

async function probeAppleContainer(exec: ContainerExec): Promise<RuntimeProbe> {
  const v = await version(exec, 'container', ['--version']);
  if (v === false) return absent('apple-container', 'Apple container is not installed.');
  const status = await exec('container', ['system', 'status'], { timeoutMs: PROBE_TIMEOUT_MS });
  return succeeded(status)
    ? { kind: 'apple-container', installed: true, version: v, ok: true, reason: null }
    : stopped('apple-container', v, `Apple container is installed but not running (container system start). ${failureText(status)}`);
}

async function probeColima(exec: ContainerExec, dockerCli: boolean): Promise<RuntimeProbe> {
  const v = await version(exec, 'colima', ['version']);
  if (v === false) return absent('colima', 'Colima is not installed.');
  const status = await exec('colima', ['status'], { timeoutMs: PROBE_TIMEOUT_MS });
  if (!succeeded(status)) return stopped('colima', v, 'Colima is installed but not running (colima start).');
  // Colima runs the daemon; the supervisor drives it through the docker CLI, which ships separately.
  if (!dockerCli) return stopped('colima', v, 'Colima is running but the docker CLI is not installed.');
  return { kind: 'colima', installed: true, version: v, ok: true, reason: null };
}

async function probeDocker(exec: ContainerExec): Promise<RuntimeProbe> {
  const v = await version(exec, 'docker', ['version', '--format', '{{.Client.Version}}']);
  if (v === false) return absent('docker', 'Docker is not installed.');
  const info = await exec('docker', ['info', '--format', '{{.ServerVersion}}'], { timeoutMs: PROBE_TIMEOUT_MS });
  return succeeded(info)
    ? { kind: 'docker', installed: true, version: v, ok: true, reason: null }
    : stopped('docker', v, 'The docker CLI is installed but no daemon is reachable.');
}

const absent = (kind: ContainerRuntimeKind, reason: string): RuntimeProbe => ({
  kind,
  installed: false,
  version: null,
  ok: false,
  reason,
});

const stopped = (kind: ContainerRuntimeKind, v: string | null, reason: string): RuntimeProbe => ({
  kind,
  installed: true,
  version: v,
  ok: false,
  reason,
});

/** Probes all three (Docker first, since Colima's answer depends on its CLI) and picks one. */
export async function detectContainerRuntime(exec: ContainerExec): Promise<RuntimeDetection> {
  const [apple, docker] = await Promise.all([probeAppleContainer(exec), probeDocker(exec)]);
  const colima = await probeColima(exec, docker.installed);
  const byKind: Record<ContainerRuntimeKind, RuntimeProbe> = { 'apple-container': apple, colima, docker };
  const probes = RUNTIME_PREFERENCE.map((kind) => byKind[kind]);
  return { probes, selected: probes.find((p) => p.ok)?.kind ?? null };
}
