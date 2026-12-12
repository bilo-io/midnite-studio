import { headers } from 'next/headers';

import { resolveAppSession } from '../../../../auth/deps';
import { acceptInvite, type AcceptResult } from '../../../../tenants/accept';
import { tenantStore } from '../../../../tenants/deps';
import { hashInviteToken } from '../../../../tenants/invite-token';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Join a team · Midnyte Account' };

// Where an invite link lands (`<origin>/invite/<token>`, Phase 156 Theme F). Signed
// out, it asks the visitor to sign in and open the link again; signed in, one
// button accepts it through the same `acceptInvite` the API route uses. Nothing
// happens on GET: accepting is the form's POST (a Server Action).

// Fixed text per outcome: the query string carries a code, never a message, so a crafted link cannot put words on this page.
const OUTCOMES: Record<string, string> = {
  'not-found': 'This invite link is not valid.',
  conflict: 'This invite has expired, was already used, or the team is full. Ask for a new link.',
  forbidden: 'This invite was sent to a different email address. Sign in with that address and try again.',
  unauthorized: 'Sign in first, then open the invite link again.',
};

const shell = { maxWidth: 360, margin: '10vh auto', padding: '0 16px', fontFamily: 'system-ui, sans-serif' } as const;

async function currentUser() {
  return resolveAppSession(new Request('https://local.invalid/', { headers: await headers() }));
}

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const { result } = await searchParams;
  const user = await currentUser();

  if (!user) {
    return (
      <main style={shell}>
        <h1>Join a team</h1>
        <p>
          <a href="/login">Sign in</a> (or <a href="/signup">create an account</a>) with the email address this invite was sent
          to, then open the invite link again.
        </p>
      </main>
    );
  }

  if (typeof result === 'string') {
    // "joined" is only believed when it is true: the query string alone proves nothing.
    const invite = result === 'joined' ? await tenantStore.findInviteByHash(hashInviteToken(token)) : null;
    const joined = invite !== null && (await tenantStore.findMembership(invite.tenantId, user.userId)) !== null;
    return (
      <main style={shell}>
        <h1>{joined ? 'You have joined the team' : 'Could not join'}</h1>
        <p>{joined ? 'Switch to it from Settings ▸ Account in Midnite Studio.' : (OUTCOMES[result] ?? 'Something went wrong. Try the link again.')}</p>
      </main>
    );
  }

  async function accept() {
    'use server';
    const { redirect } = await import('next/navigation');
    const signedIn = await currentUser();
    const outcome: AcceptResult = signedIn
      ? await acceptInvite(tenantStore, signedIn, token, new Date())
      : { ok: false, kind: 'unauthorized', message: 'Sign in first.' };
    redirect(`/invite/${encodeURIComponent(token)}?result=${outcome.ok ? 'joined' : outcome.kind}`);
  }

  return (
    <main style={shell}>
      <h1>Join a team</h1>
      <p>You are signed in as {user.email}.</p>
      <form action={accept}>
        <button type="submit">Accept invite</button>
      </form>
    </main>
  );
}
