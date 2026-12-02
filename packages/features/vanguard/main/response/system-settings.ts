/**
 * Phase 122 Theme D: the System Settings panes Guard names, as the `x-apple.systempreferences:` URL that opens
 * each. The finding carries a human-readable pane path; only a path in this table opens anything, so a finding
 * (or a renderer) can never make the host open an arbitrary URL.
 */
const PANES: Readonly<Record<string, string>> = {
  'Privacy & Security > FileVault': 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension',
  'Network > Firewall': 'x-apple.systempreferences:com.apple.Network-Settings.extension',
  'General > Sharing > Remote Login': 'x-apple.systempreferences:com.apple.Sharing-Settings.extension',
  'General > Sharing > Screen Sharing': 'x-apple.systempreferences:com.apple.Sharing-Settings.extension',
  'General > Software Update': 'x-apple.systempreferences:com.apple.Software-Update-Settings.extension',
  'General > Software Update > Automatic Updates': 'x-apple.systempreferences:com.apple.Software-Update-Settings.extension',
};

/** The URL that opens a named pane, or `null` for a pane this table does not know. */
export function systemSettingsUrl(pane: string): string | null {
  return PANES[pane] ?? null;
}
