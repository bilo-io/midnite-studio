'use client';

import { validateDraft, type AdminConfigDraft, type AdminConfigVersion, type RemoteConfigDraft } from '@midnite/studio-shared/admin-config';
import { useEffect, useMemo, useState, useTransition } from 'react';

import { publishAction, rollbackAction, saveDraftAction, type ActionResult } from './actions';
import { AdsTab } from './ads-tab';
import { BannersTab } from './banners-tab';
import { errorsUnder } from './editor-model';
import { FlagsTab } from './flags-tab';
import { VersionsTab } from './versions-tab';

const TABS = [
  { id: 'flags', label: 'Flags' },
  { id: 'banners', label: 'Banners' },
  { id: 'ads', label: 'Ads' },
  { id: 'versions', label: 'Versions' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export interface ConfigEditorProps {
  initial: AdminConfigDraft;
  versions: AdminConfigVersion[];
  versionsError: string | null;
}

/** The whole /config editor: the draft lives here and every tab edits a slice of it. */
export function ConfigEditor({ initial, versions, versionsError }: ConfigEditorProps) {
  const [tab, setTab] = useState<TabId>('flags');
  const [draft, setDraft] = useState<RemoteConfigDraft>(initial.draft);
  const [saved, setSaved] = useState<string>(() => JSON.stringify(initial.draft));
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  // A server refresh (after save, publish or roll back) hands a new draft down.
  useEffect(() => {
    setDraft(initial.draft);
    setSaved(JSON.stringify(initial.draft));
  }, [initial.draft]);

  const validation = useMemo(() => validateDraft(draft), [draft]);
  const errors = validation.ok ? {} : validation.errors;
  const dirty = JSON.stringify(draft) !== saved;
  const errorCount = Object.keys(errors).length;

  const run = (action: () => Promise<ActionResult>) =>
    startTransition(async () => {
      setResult(await action());
    });

  const tabErrors = (id: TabId) => Object.keys(errors).filter((path) => path.startsWith(`${id}.`) || path === id).length;

  return (
    <div className="stack">
      <div className="row config-status">
        <span className="muted">
          Live: {initial.publishedVersion > 0 ? `version ${initial.publishedVersion}` : 'built-in defaults (nothing published yet)'}
          {initial.updatedAt ? ` · draft saved ${initial.updatedAt.slice(0, 16).replace('T', ' ')} UTC` : ''}
        </span>
        {dirty ? <span className="badge warn">unsaved changes</span> : initial.unpublished ? <span className="badge">saved, not published</span> : null}
        {errorCount > 0 ? <span className="badge danger">{errorCount} field error{errorCount === 1 ? '' : 's'}</span> : null}
        <span className="spacer" />
        <button type="button" disabled={pending || !dirty} onClick={() => setDraft(JSON.parse(saved) as RemoteConfigDraft)}>
          Discard
        </button>
        <button type="button" disabled={pending || !dirty || errorCount > 0} onClick={() => run(() => saveDraftAction(draft))}>
          Save draft
        </button>
        <button
          type="button"
          className="primary"
          disabled={pending || dirty || !initial.unpublished}
          title={dirty ? 'Save the draft first' : initial.unpublished ? undefined : 'Nothing to publish'}
          onClick={() => {
            if (window.confirm('Publish this draft? Every app picks it up within about 5 minutes.')) run(publishAction);
          }}
        >
          Publish
        </button>
      </div>
      {result ? (
        <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'ok' : 'error'}>
          {result.message}
        </p>
      ) : null}

      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id !== 'versions' && tabErrors(t.id) > 0 ? <span className="badge danger">{tabErrors(t.id)}</span> : null}
          </button>
        ))}
      </nav>

      <fieldset className="plain" disabled={pending}>
      {tab === 'flags' ? <FlagsTab draft={draft} onChange={setDraft} errors={errorsUnder(errors, 'flags')} /> : null}
      {tab === 'banners' ? <BannersTab draft={draft} onChange={setDraft} errors={errorsUnder(errors, 'banners')} /> : null}
      {tab === 'ads' ? <AdsTab draft={draft} onChange={setDraft} errors={errorsUnder(errors, 'ads')} /> : null}
      {tab === 'versions' ? (
        <VersionsTab
          versions={versions}
          error={versionsError}
          live={initial.publishedVersion}
          pending={pending}
          onRollback={(version) => {
            const warn = dirty ? ' Your unsaved changes will be lost.' : '';
            if (window.confirm(`Copy version ${version} into the draft?${warn}`)) run(() => rollbackAction(version));
          }}
        />
      ) : null}
      </fieldset>
    </div>
  );
}
