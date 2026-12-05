import { discardPendingWrites } from '../src/store/debounced-storage';
import { useUiStore, type UiState } from '../src/store/ui-store';

/**
 * What `page.reload()` does to `useUiStore`, for a jsdom twin of an e2e reload test: serialise the
 * live store the way `persist` would have written it, wipe the in-memory slice named in `wipe`
 * (the fields under test, set back to their defaults), then rehydrate from `localStorage`.
 * The caller unmounts before and remounts after.
 */
export async function reloadUiStore(wipe: Partial<UiState>): Promise<void> {
  const opts = useUiStore.persist.getOptions();
  const blob = JSON.stringify({
    state: opts.partialize?.(useUiStore.getState()),
    version: opts.version,
  });
  useUiStore.setState(wipe);
  // `debouncedStorage` serves a queued write before storage; drop it.
  discardPendingWrites();
  localStorage.setItem('midnite-studio.ui', blob);
  await useUiStore.persist.rehydrate();
}
