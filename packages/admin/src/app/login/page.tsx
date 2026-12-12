import { redirect } from 'next/navigation';

import { currentSession } from '../../lib/session';
import { LoginForm } from './login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await currentSession()) redirect('/');
  return (
    <main className="narrow">
      <h1>Midnyte admin</h1>
      <p className="muted">Platform admins only. Email and password; there is no OAuth sign-in here.</p>
      <LoginForm />
    </main>
  );
}
