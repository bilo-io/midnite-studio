import { useAccess, useFeatureFlag } from '@midnite/studio-frame';

/**
 * Whether `councils.pro` is unlocked (Phase 157 Theme B): packaged builds gate
 * strictly on `useAccess('feature:councils.pro').state === 'open'`, while dev
 * builds also honour the local Settings testing toggle (`useFeatureFlag`).
 */
export function useCouncilsPro(isDev: boolean = import.meta.env.DEV): boolean {
  const localToggle = useFeatureFlag('councils.pro');
  const remoteOpen = useAccess('feature:councils.pro').state === 'open';
  return isDev ? localToggle || remoteOpen : remoteOpen;
}
