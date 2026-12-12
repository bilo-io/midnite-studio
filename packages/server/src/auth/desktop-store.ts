import { and, eq, gt, isNull, lt } from 'drizzle-orm';

import type { Db } from '../db/client';
import { desktopAuthCodes, desktopAuthRequests, type DesktopClient } from '../db/schema';

// Where the desktop flow keeps its pending requests and one-time codes: Postgres
// in production (serverless instances share nothing else), a Map in tests.
// Both consume atomically — a request or a code is handed out at most once.

export interface DesktopAuthRequest {
  id: string;
  client: DesktopClient;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  expiresAt: Date;
}

export interface DesktopAuthCode {
  codeHash: string;
  userId: string;
  client: DesktopClient;
  codeChallenge: string;
  expiresAt: Date;
}

export interface DesktopAuthStore {
  createRequest(request: DesktopAuthRequest): Promise<void>;
  /** The request, unconsumed and unexpired at `now`, without consuming it (the consent page reads it). */
  peekRequest(id: string, now: Date): Promise<DesktopAuthRequest | null>;
  /** Marks the request used and returns it — once, and only while unexpired at `now`. */
  consumeRequest(id: string, now: Date): Promise<DesktopAuthRequest | null>;
  createCode(code: DesktopAuthCode): Promise<void>;
  /** Deletes the code and returns it, expired or not: the caller checks expiry, and a code dies on first use either way. */
  takeCode(codeHash: string): Promise<DesktopAuthCode | null>;
  /** Drops expired requests and codes. */
  prune(now: Date): Promise<void>;
}

export function createMemoryDesktopAuthStore(): DesktopAuthStore & { sizes(): { requests: number; codes: number } } {
  const requests = new Map<string, DesktopAuthRequest & { consumed: boolean }>();
  const codes = new Map<string, DesktopAuthCode>();
  return {
    async createRequest(request) {
      requests.set(request.id, { ...request, consumed: false });
    },
    async peekRequest(id, now) {
      const found = requests.get(id);
      if (!found || found.consumed || found.expiresAt <= now) return null;
      const { consumed: _consumed, ...request } = found;
      return request;
    },
    async consumeRequest(id, now) {
      const found = requests.get(id);
      if (!found || found.consumed || found.expiresAt <= now) return null;
      found.consumed = true;
      const { consumed: _consumed, ...request } = found;
      return request;
    },
    async createCode(code) {
      codes.set(code.codeHash, code);
    },
    async takeCode(codeHash) {
      const found = codes.get(codeHash) ?? null;
      codes.delete(codeHash);
      return found;
    },
    async prune(now) {
      for (const [id, r] of requests) if (r.expiresAt <= now) requests.delete(id);
      for (const [hash, c] of codes) if (c.expiresAt <= now) codes.delete(hash);
    },
    sizes: () => ({ requests: requests.size, codes: codes.size }),
  };
}

const requestColumns = {
  id: desktopAuthRequests.id,
  client: desktopAuthRequests.client,
  redirectUri: desktopAuthRequests.redirectUri,
  state: desktopAuthRequests.state,
  codeChallenge: desktopAuthRequests.codeChallenge,
  expiresAt: desktopAuthRequests.expiresAt,
};

export function createPostgresDesktopAuthStore(db: () => Db): DesktopAuthStore {
  return {
    async peekRequest(id, now) {
      const [row] = await db()
        .select(requestColumns)
        .from(desktopAuthRequests)
        .where(
          and(eq(desktopAuthRequests.id, id), isNull(desktopAuthRequests.consumedAt), gt(desktopAuthRequests.expiresAt, now)),
        )
        .limit(1);
      return row ?? null;
    },
    async createRequest(request) {
      await db().insert(desktopAuthRequests).values(request);
    },
    async consumeRequest(id, now) {
      const [row] = await db()
        .update(desktopAuthRequests)
        .set({ consumedAt: now })
        .where(
          and(eq(desktopAuthRequests.id, id), isNull(desktopAuthRequests.consumedAt), gt(desktopAuthRequests.expiresAt, now)),
        )
        .returning(requestColumns);
      return row ?? null;
    },
    async createCode(code) {
      await db().insert(desktopAuthCodes).values(code);
    },
    async takeCode(codeHash) {
      const [row] = await db()
        .delete(desktopAuthCodes)
        .where(eq(desktopAuthCodes.codeHash, codeHash))
        .returning({
          codeHash: desktopAuthCodes.codeHash,
          userId: desktopAuthCodes.userId,
          client: desktopAuthCodes.client,
          codeChallenge: desktopAuthCodes.codeChallenge,
          expiresAt: desktopAuthCodes.expiresAt,
        });
      return row ?? null;
    },
    async prune(now) {
      await db().delete(desktopAuthRequests).where(lt(desktopAuthRequests.expiresAt, now));
      await db().delete(desktopAuthCodes).where(lt(desktopAuthCodes.expiresAt, now));
    },
  };
}
