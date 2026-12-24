import { MidniteLogo } from '@bilo-io/ui';
import { redirect } from 'next/navigation';

import { ThemeSwitcher } from '../../components/theme-switcher';
import { currentSession } from '../../lib/session';
import { LoginForm } from './login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await currentSession()) redirect('/');
  const allowMockLogin = process.env.NODE_ENV !== 'production';
  return (
    <>
      <div className="login-topbar">
        <ThemeSwitcher />
      </div>
      <main className="narrow">
        <div className="login-brand">
          <MidniteLogo size={28} product="Admin" />
        </div>
        <p className="muted" style={{ textAlign: 'center', marginTop: 0 }}>
          Platform admins only. Email and password; there is no OAuth sign-in here.
        </p>
        <LoginForm allowMockLogin={allowMockLogin} />
      </main>
    </>
  );
}
