import type { AccountSummary, PlanId } from '@midnite/studio-shared/account';

import type { AppInstallProgress, AppsStatus, InstallProgress, InstalledBundle, LauncherBridge, StudioStatus } from '../common/bridge';

/**
 * A stand-in bridge for the renderer running outside Electron. It never
 * touches anything: Install animates a fake download, Open resolves.
 */
export function createMockBridge(mode: string | null, accountMode: string | null = null): LauncherBridge {
  const latest = { version: '0.4.1', releasedAt: '2026-10-12T09:00:00Z', notesUrl: null };
  let status: StudioStatus = {
    installed:
      mode === 'installed'
        ? { path: '/Applications/Midnite Studio.app', version: '0.4.1' }
        : mode === 'update'
          ? { path: '/Applications/Midnite Studio.app', version: '0.3.2' }
          : null,
    latest,
    feedError: null,
    running: false,
    checkedAt: Date.now(),
  };
  // `?studio=bundles` seeds the per-app states: gamedev Installed, mind Update (catalog newer),
  // vanguard published but Not installed, the rest hosted by Studio. Studio itself is installed.
  const runtimeVersion = '0.4.1';
  const bundles = mode === 'bundles';
  if (bundles) status = { ...status, installed: { path: '/Applications/Midnite Studio.app', version: '0.4.1' } };
  let installed: InstalledBundle[] = bundles
    ? [
        { id: 'gamedev', version: '0.4.1', runtimeVersion },
        { id: 'mind', version: '0.4.0', runtimeVersion },
      ]
    : [];
  const published = bundles ? ['gamedev', 'mind', 'vanguard'] : [];
  const appsStatus = (): AppsStatus => ({
    runtimeVersion,
    canManageBundles: true,
    installed,
    catalog: bundles ? { runtimeVersion, apps: published.map((id) => ({ id, version: '0.4.1' })) } : null,
  });
  const appListeners = new Set<(e: AppInstallProgress) => void>();
  const listeners = new Set<(p: InstallProgress) => void>();
  const emit = (p: InstallProgress) => listeners.forEach((l) => l(p));
  const ok = async () => ({ ok: true as const });
  const mockAccount: AccountSummary | null =
    accountMode === 'free' || accountMode === 'pro' || accountMode === 'team'
      ? {
          userId: 'mock-user',
          email: 'ada@example.com',
          name: 'Ada Lovelace',
          tenantId: '00000000-0000-4000-8000-000000000001',
          tenantName: 'Ada’s workspace',
          role: 'admin',
          isPlatformAdmin: false,
        }
      : null;

  return {
    // Signed out unless `?account=free|pro|team` signs the mock in; sign-in itself is not available here.
    account: {
      get: async () => ({ ok: true as const, value: mockAccount }),
      signIn: async () => ({ ok: false as const, kind: 'error' as const, message: 'not available in the mock' }),
      signUp: async () => ({ ok: false as const, kind: 'error' as const, message: 'not available in the mock' }),
      signOut: ok,
      cancel: ok,
      onChanged: () => () => {},
    },
    accountExtras: {
      plan: async () => (mockAccount ? (accountMode as PlanId) : null),
      manage: ok,
    },
    remoteConfig: {
      get: async () => ({
        schemaVersion: 1 as const,
        version: 0,
        publishedAt: '2026-12-11T00:00:00.000Z',
        flags: {},
        banners: [],
        ads: {
          enabled: false,
          everyActiveMinutes: 30,
          maxPerDay: 3,
          skipAfterSeconds: 5,
          graceFirstSessionMinutes: 15,
          audience: { anonymous: true },
          creatives: [],
        },
      }),
      onChanged: () => () => {},
    },
    banners: {
      dismissed: async () => [],
      dismiss: async () => [],
      onChanged: () => () => {},
      openHref: ok,
    },
    launcherVersion: '0.0.1',
    platform: { os: 'darwin', arch: 'arm64' },
    studio: {
      status: async () => ({ ...status, checkedAt: Date.now() }),
      install: () =>
        new Promise((resolve) => {
          const total = 270 * 1024 * 1024;
          let received = 0;
          const tick = setInterval(() => {
            received = Math.min(total, received + total / 25);
            emit({ phase: 'download', received, total });
            if (received >= total) {
              clearInterval(tick);
              emit({ phase: 'install', received, total });
              setTimeout(() => {
                status = { ...status, installed: { path: '/Applications/Midnite Studio.app', version: latest.version } };
                emit({ phase: 'done', received, total });
                resolve({ ok: true });
              }, 400);
            }
          }, 80);
        }),
      uninstall: async () => {
        status = { ...status, installed: null };
        return { ok: true };
      },
      reveal: ok,
      onProgress: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    apps: {
      open: ok,
      status: async () => appsStatus(),
      install: async (id) => {
        if (!published.includes(id)) return { ok: false, message: `Midnyte ${id} has no published build yet.` };
        const total = 40 * 1024 * 1024;
        for (let i = 1; i <= 5; i++) {
          appListeners.forEach((l) => l({ id, progress: { phase: 'download', received: (total * i) / 5, total } }));
          await new Promise((r) => setTimeout(r, 120));
        }
        installed = [...installed.filter((a) => a.id !== id), { id, version: '0.4.1', runtimeVersion }];
        return { ok: true };
      },
      uninstall: async (id) => {
        installed = installed.filter((a) => a.id !== id);
        return { ok: true };
      },
      onProgress: (listener) => {
        appListeners.add(listener);
        return () => appListeners.delete(listener);
      },
      onShow: () => () => undefined,
      takePending: async () => null,
    },
    // `?studio=launcher-update` puts the launcher itself one release behind its feed.
    self: {
      status: async () => ({
        current: '0.0.1',
        latest: { version: mode === 'launcher-update' ? '0.0.2' : '0.0.1', releasedAt: null, notesUrl: null },
        feedError: null,
        canUpdate: true,
      }),
      update: ok,
      onFailed: () => () => undefined,
    },
    links: { open: ok },
    changelog: {
      latest: async (app) => ({
        sections: [
          { version: '0.4.1', date: '2026-10-12', body: `### Added\n\n- ${app} fixture\n- A **version drop-up** lists the last few releases.\n\n### Fixed\n\n- The rail hairline no longer flickers.` },
          { version: '0.4.0', date: '2026-09-28', body: '### Added\n\n- Media Maps.\n- GameDev showreels.' },
          { version: '0.3.9', date: '2026-09-10', body: '### Fixed\n\n- Terminal reconnect after sleep.' },
        ],
        error: null,
      }),
      openFull: ok,
      get: async () => ({
        releases: [
          {
            version: '0.0.6',
            date: '2026-10-31',
            items: [
              {
                id: '0.0.6-Added-0',
                version: '0.0.6',
                category: 'Added',
                title: 'Vanguard: Fleet policy dashboard',
                body: 'Interactive fleet overview and enforcement.',
                raw: '- **Vanguard**: Fleet policy dashboard.',
                appIds: ['vanguard', 'studio'],
              },
              {
                id: '0.0.6-Added-1',
                version: '0.0.6',
                category: 'Added',
                title: 'Agents: Subagent fan-out orchestration',
                body: 'Autonomous delegation across agent swarms.',
                raw: '- **Agents**: Subagent fan-out orchestration.',
                appIds: ['agents', 'studio'],
              },
            ],
          },
        ],
        rawMarkdown: '## [0.0.6] - 2026-10-31\n\n### Added\n- **Vanguard**: Fleet policy dashboard.\n- **Agents**: Subagent fan-out orchestration.',
        error: null,
      }),
    },
    privacy: (() => {
      let privacy = { allAutomaticOff: false, switches: { 'launcher-updates': true, 'launcher-catalog': true } };
      return {
        get: async () => privacy,
        set: async (next) => {
          privacy = next;
          return privacy;
        },
      };
    })(),
    theme: { set: () => undefined },
  };
}
