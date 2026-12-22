'use client';

import { useTheme, type ThemePreference } from '@bilo-io/ui/theme';

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

export function ThemeSwitcher() {
  const { preference, setPreference } = useTheme();
  return (
    <div className="theme-switcher" role="group" aria-label="Theme">
      {OPTIONS.map((opt) => {
        const active = preference === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            className={active ? 'theme-btn active' : 'theme-btn'}
            aria-pressed={active}
            onClick={() => setPreference(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
