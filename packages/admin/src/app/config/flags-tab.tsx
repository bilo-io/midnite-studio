'use client';

import { PLAN_IDS, type PlanId } from '@midnite/studio-shared/account';
import { defaultRemoteConfigDraft, type RemoteConfigDraft } from '@midnite/studio-shared/admin-config';
import { useMemo, useState } from 'react';

import { addCustomFlag, FLAG_GROUPS, groupedFlagKeys, removeFlag, setFlag } from './editor-model';
import { FieldError } from './field-error';

const GROUP_LABEL = { app: 'Launcher apps', module: 'Studio modules', feature: 'Features', other: 'Other' } as const;

/** Every built-in key plus any custom one: an enabled toggle and the cheapest plan that unlocks it. */
export function FlagsTab({ draft, onChange, errors }: { draft: RemoteConfigDraft; onChange: (d: RemoteConfigDraft) => void; errors: Record<string, string> }) {
  const builtIn = useMemo(() => new Set(Object.keys(defaultRemoteConfigDraft().flags)), []);
  const groups = groupedFlagKeys(draft.flags);
  const [newKey, setNewKey] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  return (
    <div className="stack">
      <p className="muted">
        A disabled flag hides the surface; <code>minTier</code> is the cheapest plan that unlocks it (free users meet the upgrade gate).
        Keys are <code>app:&lt;id&gt;</code>, <code>module:&lt;id&gt;</code>, <code>feature:&lt;id&gt;</code> or <code>auth.required</code>.
      </p>
      {FLAG_GROUPS.map((group) =>
        groups[group].length === 0 ? null : (
          <section key={group}>
            <h2>{GROUP_LABEL[group]}</h2>
            <table>
              <thead>
                <tr><th>Key</th><th>Enabled</th><th>Min tier</th><th /></tr>
              </thead>
              <tbody>
                {groups[group].map((key) => {
                  const flag = draft.flags[key]!;
                  return (
                    <tr key={key}>
                      <td>
                        <code>{key}</code>
                        {builtIn.has(key) ? null : <span className="badge">custom</span>}
                        <FieldError message={errors[key] ?? errors[`${key}.enabled`] ?? errors[`${key}.minTier`]} />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`${key} enabled`}
                          checked={flag.enabled}
                          onChange={(e) => onChange(setFlag(draft, key, { enabled: e.target.checked }))}
                        />
                      </td>
                      <td>
                        <select aria-label={`${key} minimum tier`} value={flag.minTier} onChange={(e) => onChange(setFlag(draft, key, { minTier: e.target.value as PlanId }))}>
                          {PLAN_IDS.map((p) => <option key={p} value={p}>{p}</option>)}
                        </select>
                      </td>
                      <td>
                        {builtIn.has(key) ? null : (
                          <button type="button" className="danger" onClick={() => onChange(removeFlag(draft, key))}>Remove</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ),
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const added = addCustomFlag(draft, newKey);
          if ('error' in added) return setAddError(added.error);
          setAddError(null);
          setNewKey('');
          onChange(added.draft);
        }}
      >
        <label>
          Custom key
          <input value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="feature:my-flag" />
        </label>
        <button type="submit">Add flag</button>
        {addError ? <span className="field-error">{addError}</span> : null}
      </form>
    </div>
  );
}
