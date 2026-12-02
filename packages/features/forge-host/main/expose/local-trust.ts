import { request } from 'node:https';

/**
 * This Mac's own clients in LAN mode (Phase 119 Theme K.6). The forge then serves HTTPS from a certificate issued by
 * the local CA, which this Mac does not trust system-wide, so a plain request from the mirror import, the admin API or
 * the runner would fail verification. They never skip verification: each is handed the CA and the name to verify
 * (`pinned*`), and connects over loopback, so it works with no mDNS and no keychain change.
 */

export type PinnedResponse = {
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
  /** The raw body (an artefact zip). Optional so a fake that only answers JSON still fits. */
  bytes?(): Promise<Uint8Array>;
  /** The `Location` header of a redirect, if any. */
  location?: string | null;
}
export type PinnedFetch = (
  url: string,
  /** `maxBytes`: the request is aborted, and the promise rejects, once the body passes it. */
  init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal; maxBytes?: number },
) => Promise<PinnedResponse>;

/** An HTTPS client for the loopback forge that trusts only `caPem` and verifies the certificate for `serverName`. */
export function lanTlsClientFetch(caPem: string, serverName: string, port: number): PinnedFetch {
  return (url, init) =>
    new Promise((resolve, reject) => {
      const u = new URL(url);
      const req = request(
        { host: '127.0.0.1', port, path: `${u.pathname}${u.search}`, method: init.method, headers: init.headers, ca: caPem, servername: serverName, signal: init.signal },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (c: Buffer) => {
            size += c.byteLength;
            if (init.maxBytes !== undefined && size > init.maxBytes) {
              req.destroy();
              reject(new Error(`the response is larger than ${init.maxBytes} bytes`));
              return;
            }
            chunks.push(c);
          });
          res.on('end', () => {
            const body = Buffer.concat(chunks);
            const location = typeof res.headers.location === 'string' ? res.headers.location : null;
            // Decoded only when asked: a large binary body never becomes a string (V8 caps string length).
            resolve({
              status: res.statusCode ?? 0,
              json: async () => JSON.parse(body.toString('utf8')) as unknown,
              text: async () => body.toString('utf8'),
              bytes: async () => new Uint8Array(body.buffer, body.byteOffset, body.byteLength),
              location,
            });
          });
          res.on('error', reject);
        },
      );
      req.on('error', reject);
      req.end(init.body);
    });
}

/** What this Mac's own clients use in LAN mode instead of plain loopback HTTP. */
export type LocalForgeEndpoint = {
  /** The forge as this Mac's clients open it (HTTPS, the `.local` name). */
  baseUrl: string;
  fetch: PinnedFetch;
  /** The CA certificate file, for `GIT_SSL_CAINFO` and the runner container's trust mount. */
  caCertPath: string;
  /** The URL a job container or the runner reaches the forge by (`host.docker.internal`, a name on the certificate). */
  runnerUrl: string;
};

/** The runner container's read-only mount of the CA, and the file inside it. */
export const RUNNER_CA_DIR = '/etc/midnite-ca';
export const RUNNER_CA_FILE = `${RUNNER_CA_DIR}/ca.pem`;
/** A name the local certificate covers so the runner container can verify it. */
export const RUNNER_HOST_NAME = 'host.docker.internal';
