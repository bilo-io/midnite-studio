import { orSignOut, requireAdmin } from '../../lib/session';
import { Failed } from '../result';
import { ConfigEditor } from './config-editor';

export const dynamic = 'force-dynamic';

/**
 * Remote config (Phase 157 Theme F): one shared draft, edited in three tabs and
 * served to apps only once published. Versions are immutable; Roll back copies
 * one into the draft.
 */
export default async function ConfigPage() {
  const { api } = await requireAdmin();
  const [rawDraft, rawVersions] = await Promise.all([api.getConfigDraft(), api.listConfigVersions()]);
  const draft = orSignOut(rawDraft);
  const versions = orSignOut(rawVersions);
  return (
    <main>
      <h1>Remote config</h1>
      {!draft.ok ? (
        <Failed result={draft} />
      ) : (
        <ConfigEditor initial={draft.data} versions={versions.ok ? versions.data.items : []} versionsError={versions.ok ? null : versions.message} />
      )}
    </main>
  );
}
