'use client';

import { ThemeProvider } from '@bilo-io/ui/theme';
import type { ReactNode } from 'react';

export function AdminThemeProvider({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}
