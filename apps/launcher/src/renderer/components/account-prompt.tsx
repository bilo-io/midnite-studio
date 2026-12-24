import { useState } from 'react';
import { LuX } from 'react-icons/lu';

const DISMISS_KEY = 'midnite-launcher.accountPromptDismissed';

/** Whether the prompt was dismissed in this launcher version (a new version may ask once more). */
export function promptDismissed(version: string): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === version;
  } catch {
    return false;
  }
}

/**
 * The one-line, signed-out-only prompt under the tile grid (Phase 156 Theme D). It never blocks a tile:
 * it sits after them. ✕ hides it for good in this version.
 */
export function AccountPrompt({ version, onCreate }: { version: string; onCreate: () => void }) {
  const [dismissed, setDismissed] = useState(() => promptDismissed(version));
  if (dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, version);
    } catch {
      // Storage refused: hidden for this session only.
    }
  };
  return (
    <div className="banner account-prompt" role="note">
      <span className="banner-text">Create a free Midnyte Account to sync your plan across apps.</span>
      <div className="banner-actions">
        <button type="button" className="btn btn-primary btn-compact" onClick={onCreate}>
          Create account
        </button>
        <button type="button" className="btn btn-icon" aria-label="Dismiss" onClick={dismiss}>
          <LuX size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
