import { guardedFetch } from '@midnite/studio-runtime';
import { failure, ok, type GitOpResult } from '@midnite/studio-shared';

import { parseCollaboratorPermission, type CollaboratorPermission } from '../host-runner/host-runner-trust';

/**
 * The slice of Forgejo's HTTP API the runner needs (Phase 119 Theme D), all behind the admin token the
 * supervisor stored in the vault: a runner registration token, the runner list, runner removal and a repo's
 * recent Actions runs. `fetch` is injected, so nothing here touches a network in a test.
 */

export type AdminFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; signal: AbortSignal; body?: string },
) => Promise<{ status: number; json(): Promise<unknown>; text?(): Promise<string> }>;

/** `busy`: running a job now (Forgejo's `status: active`, or Gitea's `busy`); absent when the forge said neither. */
export type ForgejoRunnerInfo = { id: number; name: string; online: boolean; busy?: boolean };
/**
 * A job waiting for a runner on one repository (Theme L's dispatcher); `handle` is what `one-job --handle` takes.
 * `runId` is null on Forgejo 15, whose job listing does not name the run (`run_id` arrived in 16).
 */
export type ForgejoWaitingJob = { id: number; handle: string; runId: number | null; name: string; runsOn: string[] };
/** An ephemeral, repo-scoped runner registration (Theme L): the forge deletes it after its one job. */
export type ForgejoEphemeralRunner = { id: number; uuid: string; token: string };
export type ForgejoActionRun = { id: number; name: string; status: string; sha: string; branch: string | null; url: string | null };

const TIMEOUT_MS = 10_000;

export type ForgejoAdminApi = {
  registrationToken(): Promise<GitOpResult<string>>;
  listRunners(): Promise<GitOpResult<ForgejoRunnerInfo[]>>;
  deleteRunner(id: number): Promise<GitOpResult>;
  recentRuns(owner: string, repo: string): Promise<GitOpResult<ForgejoActionRun[]>>;
  /** A registration token scoped to ONE repository (Theme K.6): a runner on another machine can take that repo's jobs and nothing else. */
  repoRegistrationToken(owner: string, repo: string): Promise<GitOpResult<string>>;
  /** Creates a non-admin account (Theme K.5). The password is chosen by the caller and must be changed at first sign-in. */
  createUser(input: { username: string; email: string; password: string }): Promise<GitOpResult>;
  /**
   * Jobs waiting for a runner across the forge (Theme C's stop confirm). `null` when this forge has no such
   * listing (older lines answer 404): the confirm then says it cannot count them. Optional for test fakes.
   */
  queuedJobs?(): Promise<GitOpResult<number | null>>;
  /** Theme L: one repository's jobs waiting for a runner with any of these labels. */
  waitingJobs?(owner: string, repo: string, labels: readonly string[]): Promise<GitOpResult<ForgejoWaitingJob[]>>;
  /** Theme L: a run's raw `ActionRun` body, for the trust gate's parser (which fails closed on anything it cannot read). */
  runDetail?(owner: string, repo: string, runId: number): Promise<GitOpResult<unknown>>;
  /** Theme L: a user's permission on a repository; `none` for a non-collaborator, `null` when unreadable. */
  collaboratorPermission?(owner: string, repo: string, user: string): Promise<GitOpResult<CollaboratorPermission | null>>;
  /** Theme L: registers an ephemeral runner on one repository (Forgejo's `POST /repos/{owner}/{repo}/actions/runners`). */
  registerEphemeralRunner?(owner: string, repo: string, name: string): Promise<GitOpResult<ForgejoEphemeralRunner>>;
  /**
   * Theme L.5: a workflow file's text at a commit (`GET /repos/{owner}/{repo}/raw/{path}?ref=`), looked for in the
   * directories Forgejo reads, in its order: the first that has the file is the one Forgejo ran. `null`: none has it.
   */
  workflowText?(owner: string, repo: string, workflowFile: string, ref: string): Promise<GitOpResult<string | null>>;
};

/** Where Forgejo looks for workflows, in its own order (`modules/actions/workflows.go`, `ListWorkflows`). */
export const FORGEJO_WORKFLOW_DIRS = ['.forgejo/workflows', '.gitea/workflows', '.github/workflows'] as const;
/** A workflow file name (Forgejo's `workflow_id`): one path segment ending .yml/.yaml. */
const WORKFLOW_FILE = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,200}\.ya?ml$/;
/** A commit sha or a plain ref name, as `?ref=` takes it. */
const REF = /^[A-Za-z0-9_./-]{1,200}$/;
/** A workflow file over this is not read (the parser walks it line by line). */
const MAX_WORKFLOW_BYTES = 512 * 1024;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
/** One owner or repo path segment: never `.` or `..`, which would walk the API path. */
const SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9_.-]+$/;

export function createForgejoAdminApi(options: { baseUrl: string; token: string; fetch?: AdminFetch }): ForgejoAdminApi {
  const doFetch: AdminFetch = options.fetch ?? ((url, init) => guardedFetch('forge-host', url, init));
  const base = options.baseUrl.endsWith('/') ? options.baseUrl : `${options.baseUrl}/`;

  async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown } | { error: string }> {
    try {
      const r = await doFetch(`${base}api/v1/${path}`, {
        method,
        headers: { Authorization: `token ${options.token}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const parsed = await r.json().catch(() => null);
      return { status: r.status, body: parsed };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  /** A GET whose body is text (a raw file), not JSON. */
  async function raw(path: string): Promise<{ status: number; text: string | null } | { error: string }> {
    try {
      const r = await doFetch(`${base}api/v1/${path}`, { method: 'GET', headers: { Authorization: `token ${options.token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      return { status: r.status, text: r.status === 200 && r.text ? await r.text() : null };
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
        const busy = typeof item['busy'] === 'boolean' ? item['busy'] : typeof item['status'] === 'string' ? status === 'active' : undefined;
        runners.push({
          id: item['id'],
          name: typeof item['name'] === 'string' ? item['name'] : String(item['id']),
          online: status !== 'offline' && status !== 'unknown',
          ...(busy === undefined ? {} : { busy }),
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

    async repoRegistrationToken(owner, repo) {
      if (!SEGMENT.test(owner) || !SEGMENT.test(repo)) return failure('Invalid repository.');
      const r = await call('GET', `repos/${owner}/${repo}/actions/runners/registration-token`);
      if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
      const token = isRecord(r.body) ? r.body['token'] : undefined;
      if (r.status === 200 && typeof token === 'string' && token !== '') return ok(token);
      return failure(r.status === 404 ? `${owner}/${repo} is not on the forge.` : `The forge refused a runner token (HTTP ${r.status}).`);
    },

    async createUser(input) {
      const r = await call('POST', 'admin/users', {
        username: input.username,
        email: input.email,
        password: input.password,
        must_change_password: true,
        send_notify: false,
        visibility: 'private',
      });
      if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
      if (r.status === 201) return ok();
      if (r.status === 422) return failure('The forge refused that username or email (already taken, or not allowed).');
      return failure(`Creating the account failed (HTTP ${r.status}).`);
    },

    async queuedJobs() {
      // Forgejo's job search: the jobs a runner could pick up now, i.e. the queue. Absent on older lines.
      const r = await call('GET', 'admin/runners/jobs');
      if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
      if (r.status === 404 || r.status === 405) return ok(null);
      if (r.status !== 200 || !Array.isArray(r.body)) return failure(`Listing queued jobs failed (HTTP ${r.status}).`);
      return ok((r.body as unknown[]).filter((j) => isRecord(j) && (j['status'] === 'waiting' || j['status'] === 'blocked')).length);
    },

    async waitingJobs(owner, repo, labels) {
      if (!SEGMENT.test(owner) || !SEGMENT.test(repo)) return failure('Invalid repository.');
      const query = labels.length > 0 ? `?labels=${encodeURIComponent(labels.join(','))}` : '';
      const r = await call('GET', `repos/${owner}/${repo}/actions/runners/jobs${query}`);
      if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
      if (r.status !== 200) return failure(`Listing waiting jobs failed (HTTP ${r.status}).`);
      const list = Array.isArray(r.body) ? r.body : isRecord(r.body) && Array.isArray(r.body['jobs']) ? r.body['jobs'] : [];
      const jobs: ForgejoWaitingJob[] = [];
      for (const j of list as unknown[]) {
        if (!isRecord(j) || j['status'] !== 'waiting') continue;
        if (typeof j['id'] !== 'number' || typeof j['handle'] !== 'string' || j['handle'] === '') continue;
        const runsOn = Array.isArray(j['runs_on']) ? (j['runs_on'] as unknown[]).filter((l): l is string => typeof l === 'string') : [];
        // Forgejo 15 leaves `run_id` out: the job is still listed, so the dispatcher can say why it will not take it.
        const runId = typeof j['run_id'] === 'number' && Number.isInteger(j['run_id']) && j['run_id'] >= 0 ? j['run_id'] : null;
        jobs.push({ id: j['id'], handle: j['handle'], runId, name: typeof j['name'] === 'string' ? j['name'] : String(j['id']), runsOn });
      }
      return ok(jobs);
    },

    async runDetail(owner, repo, runId) {
      if (!SEGMENT.test(owner) || !SEGMENT.test(repo) || !Number.isInteger(runId) || runId < 0) return failure('Invalid run.');
      const r = await call('GET', `repos/${owner}/${repo}/actions/runs/${runId}`);
      if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
      return r.status === 200 ? ok(r.body) : failure(`Reading run ${runId} failed (HTTP ${r.status}).`);
    },

    async collaboratorPermission(owner, repo, user) {
      if (!SEGMENT.test(owner) || !SEGMENT.test(repo) || !SEGMENT.test(user)) return failure('Invalid repository or user.');
      const r = await call('GET', `repos/${owner}/${repo}/collaborators/${user}/permission`);
      if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
      return ok(parseCollaboratorPermission(r.status, r.body));
    },

    async registerEphemeralRunner(owner, repo, name) {
      if (!SEGMENT.test(owner) || !SEGMENT.test(repo)) return failure('Invalid repository.');
      const r = await call('POST', `repos/${owner}/${repo}/actions/runners`, { name, description: 'Midnite Git host runner (one job)', ephemeral: true });
      if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
      const b = isRecord(r.body) ? r.body : {};
      if ((r.status === 201 || r.status === 200) && typeof b['id'] === 'number' && typeof b['uuid'] === 'string' && typeof b['token'] === 'string')
        return ok({ id: b['id'], uuid: b['uuid'], token: b['token'] });
      return failure(r.status === 404 || r.status === 405 ? 'This Forgejo cannot register ephemeral runners through its API.' : `Registering a host runner failed (HTTP ${r.status}).`);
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

    async workflowText(owner, repo, workflowFile, ref) {
      if (!SEGMENT.test(owner) || !SEGMENT.test(repo) || !WORKFLOW_FILE.test(workflowFile) || !REF.test(ref) || ref.includes('..'))
        return failure('Invalid workflow.');
      for (const dir of FORGEJO_WORKFLOW_DIRS) {
        const r = await raw(`repos/${owner}/${repo}/raw/${dir}/${workflowFile}?ref=${encodeURIComponent(ref)}`);
        if ('error' in r) return failure(`The forge did not answer: ${r.error}`);
        if (r.status === 404) continue;
        if (r.status !== 200 || r.text === null) return failure(`Reading ${dir}/${workflowFile} failed (HTTP ${r.status}).`);
        if (r.text.length > MAX_WORKFLOW_BYTES) return failure(`${dir}/${workflowFile} is too large to read.`);
        return ok(r.text);
      }
      return ok(null);
    },
  };
}
