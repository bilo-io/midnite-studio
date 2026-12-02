import { defaultForgejoSettingsFile, forgejoSettingsStore } from '../container/forgejo-settings';
import { resolveStorageLayout, type StorageLayout } from './storage-layout';

/**
 * The layout as `Settings ▸ Midnite Git` has it now: read fresh on every call, so a changed root applies to the
 * next refresh or start without a relaunch. A missing or malformed settings file reads as the defaults.
 */
export async function loadStorageLayout(options: { home?: string; settingsFile?: string } = {}): Promise<StorageLayout> {
  const settings = await forgejoSettingsStore(options.settingsFile ?? defaultForgejoSettingsFile(options.home)).load();
  return resolveStorageLayout({ home: options.home, storage: settings.storage });
}
