import { guardedFetch } from '@midnite/studio-runtime';
import { failure, ok, type GitOpResult } from '@midnite/studio-shared';

/**
 * The slice of Forgejo's HTTP API the runner needs (Phase 119 Theme D), all behind the admin token the
 * supervisor stored in the vault: a runner registration token, the runner list, runner removal and a repo's
 * recent Actions runs. `fetch` is injected, so nothing here touches a network in a test.
 */

export type AdminFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

export type ForgejoRunnerInfo = { id: number; name: string; online: boolean };
export type ForgejoActionRun = { id: number; name: string; status: string; sha: string; branch: string | null; url: string | null };

const TIMEOUT_MS = 10_000;

export type ForgejoAdminApi = {
  registrationToken(): Promise<GitOpResult<string>>;
  listRunners(): Promise<GitOpResult<ForgejoRunnerInfo[]>>;
  deleteRunner(id: number): Promise<GitOpResult>;
  recentRuns(owner: string, repo: string): Promise<GitOpResult<ForgejoActionRun[]>>;
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const SEGMENT = /^[A-Za-z0-9_.-]+$/;

export function createForgejoAdminApi(options: { baseUrl: string; token: string; fetch?: AdminFetch }): ForgejoAdminApi {
  const doFetch: AdminFetch = options.fetch ?? ((url, init) => guardedFetch('forge-host', url, init));
  const base = options.baseUrl.endsWith('/') ? options.baseUrl : `${options.baseUrl}/`;

  async function call(method: string, path: string): Promise<{ status: number; body: unknown } | { error: string }> {
    try {
      const r = await doFetch(`${base}api/v1/${path}`, {
        method,
        headers: { Authorization: `token ${options.token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = await r.json().catch(() => null);
      return { status: r.status, body };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  return {
    async registrationToken() {
      // Forgejo 12+ serves `/admin/actions/runners/registration-token`; older lines served `/admin/runners/...`.
      for (const path of ['admin/actions/runners/registration-token', 'admin/runners/registration-token']) {
        const r = await call('GET', path);
        if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
        if (r.status === 404) continue;
        const token = isRecord(r.body) ? r.body['token'] : undefined;
        if (r.status === 200 && typeof token === 'string' && token !== '') return ok(token);
        return failure(`The forge refused a runner registration token (HTTP ${r.status}).`);
      }
      return failure('This Forgejo has no runner registration endpoint.');
    },

    async listRunners() {
      const r = await call('GET', 'admin/actions/runners');
      if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
      if (r.status !== 200) return failure(`Listing runners failed (HTTP ${r.status}).`);
      // `{ runners: [...] }` on current lines, a bare array on older ones.
      const list = Array.isArray(r.body) ? r.body : isRecord(r.body) && Array.isArray(r.body['runners']) ? r.body['runners'] : [];
      const runners: ForgejoRunnerInfo[] = [];
      for (const item of list as unknown[]) {
        if (!isRecord(item) || typeof item['id'] !== 'number') continue;
        const status = typeof item['status'] === 'string' ? item['status'] : 'offline';
        runners.push({
          id: item['id'],
          name: typeof item['name'] === 'string' ? item['name'] : String(item['id']),
          online: status !== 'offline' && status !== 'unknown',
        });
      }
      return ok(runners);
    },

    async deleteRunner(id) {
      if (!Number.isInteger(id) || id < 0) return failure('Invalid runner id.');
      const r = await call('DELETE', `admin/actions/runners/${id}`);
      if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
      // Already gone is the state the caller wanted.
      return r.status === 204 || r.status === 200 || r.status === 404 ? ok() : failure(`Removing the runner failed (HTTP ${r.status}).`);
    },

    async recentRuns(owner, repo) {
      if (!SEGMENT.test(owner) || !SEGMENT.test(repo)) return failure('Invalid repository.');
      const r = await call('GET', `repos/${owner}/${repo}/actions/tasks?limit=30`);
      if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
      if (r.status !== 200) return failure(`Listing runs failed (HTTP ${r.status}).`);
      const list = isRecord(r.body) && Array.isArray(r.body['workflow_runs']) ? (r.body['workflow_runs'] as unknown[]) : [];
      const runs: ForgejoActionRun[] = [];
      for (const item of list) {
        if (!isRecord(item) || typeof item['id'] !== 'number') continue;
        runs.push({
          id: item['id'],
          name: typeof item['name'] === 'string' ? item['name'] : '',
          status: typeof item['status'] === 'string' ? item['status'] : 'unknown',
          sha: typeof item['head_sha'] === 'string' ? item['head_sha'] : '',
          branch: typeof item['head_branch'] === 'string' ? item['head_branch'] : null,
          url: typeof item['url'] === 'string' ? item['url'] : null,
        });
      }
      return ok(runs);
    },
  };
}
