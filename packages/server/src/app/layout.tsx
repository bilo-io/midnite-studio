import { MidniteLogo } from '@bilo-io/ui';
import { themeInitScript } from '@bilo-io/ui/theme';
import type { ReactNode } from 'react';

import { ServerThemeProvider } from '../components/theme-provider';
import { ThemeSwitcher } from '../components/theme-switcher';
import './globals.css';

export const metadata = {
  title: 'Midnyte Account',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <ServerThemeProvider>
          <header className="account-header">
            <a href="/" className="account-brand" aria-label="Midnyte Account Home">
              <MidniteLogo size={24} product="Account" />
            </a>
            <ThemeSwitcher />
          </header>
          {children}
        </ServerThemeProvider>
      </body>
    </html>
  );
}
