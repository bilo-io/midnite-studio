import { MidniteLogo } from '@bilo-io/ui';
import { themeInitScript } from '@bilo-io/ui/theme';
import type { ReactNode } from 'react';

import { AdminThemeProvider } from '../components/theme-provider';
import { ThemeSwitcher } from '../components/theme-switcher';
import { currentSession } from '../lib/session';
import './globals.css';

export const metadata = {
  title: 'Midnyte admin',
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = await currentSession();
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <AdminThemeProvider>
          {session ? (
            <header className="admin-header">
              <a href="/" className="admin-brand" aria-label="Midnyte Admin Home">
                <MidniteLogo size={24} product="Admin" />
              </a>
              <nav className="admin-nav" aria-label="Admin navigation">
                <a href="/">Overview</a>
                <a href="/users">Users</a>
                <a href="/subscriptions">Subscriptions</a>
                <a href="/audit">Audit</a>
                <a href="/config">Config</a>
              </nav>
              <ThemeSwitcher />
              <span className="muted small">
                {session.admin.email}
                {session.token === 'dev-mock-token' ? <span className="badge warn">dev</span> : null}
              </span>
              <form action="/logout" method="post">
                <button type="submit">Sign out</button>
              </form>
            </header>
          ) : null}
          {children}
        </AdminThemeProvider>
      </body>
    </html>
  );
}
