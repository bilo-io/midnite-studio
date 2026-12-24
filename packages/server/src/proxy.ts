import { NextResponse } from 'next/server';

import { getEnv } from './env';
import { hasAdminAppCredential, notFound } from './lib/admin-client';

// Next.js proxy (Phase 156 Theme G): a request under `/api/admin/*` without the
// admin app's credential is answered 404 before any route is matched. Every
// handler checks again (`adminRoute`), but only this layer also hides what the
// router itself would reveal — a 405 for a method a route does not export, which
// would otherwise confirm the route exists to a stranger.

export function adminGate(request: Request, appSecret: () => string): Response {
  let secret = '';
  try {
    secret = appSecret();
  } catch {
    secret = '';
  }
  return hasAdminAppCredential(request, secret) ? NextResponse.next() : notFound();
}

export function proxy(request: Request): Response {
  return adminGate(request, () => getEnv('admin').ADMIN_APP_SECRET);
}

export const config = { matcher: ['/api/admin/:path*'] };
