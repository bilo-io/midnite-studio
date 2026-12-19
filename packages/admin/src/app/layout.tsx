import type { ReactNode } from 'react';

import { currentSession } from '../lib/session';
import './globals.css';

export const metadata = {
  title: 'Midnyte admin',
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = await currentSession();
  return (
    <html lang="en">
      <body>
        {session ? (
          <header>
            <strong>Midnyte admin</strong>
            <a href="/">Overview</a>
            <a href="/users">Users</a>
            <a href="/subscriptions">Subscriptions</a>
            <a href="/audit">Audit</a>
            <a href="/config">Config</a>
            <span className="muted">{session.admin.email}</span>
            <form action="/logout" method="post">
              <button type="submit">Sign out</button>
            </form>
          </header>
        ) : null}
        {children}
      </body>
    </html>
  );
}
