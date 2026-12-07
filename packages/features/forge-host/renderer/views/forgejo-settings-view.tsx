import { useEffect, useState } from 'react';

import { FORGE_HOST_DRILL_CADENCES, FORGE_HOST_START_MODES, type ForgeHostExposure, type ForgeHostLfsLimits, type ForgeHostDrillCadence, type ForgeHostSettings, type ForgeHostStartMode } from '@midnite/studio-shared';

import { forgeHostBridge, unwrap, useForgeHostRead } from '../data/use-forge-host';
import { StorageSettingsSection } from './storage-settings-section';
import { ExposureSection } from './exposure-views';
import { LfsLimitsSection } from './lfs-views';
import { RunnerEgressSection } from './egress-views';
import { RunnerCapsSection } from './runner-caps-views';
import { RunnerHardeningSection } from './runner-hardening-views';
import { HostRunnerTrustSection } from './host-runner-views';

const readSettings = (b: Parameters<Parameters<typeof useForgeHostRead>[0]>[0]) => b?.settings();

const START_MODE_COPY: Record<ForgeHostStartMode, { label: string; detail: string }> = {
  always: { label: 'Always', detail: 'Start the forge when the app opens and leave it running after you quit.' },
  'while-open': { label: 'While the app is open', detail: 'Start the forge when the app opens and stop it when you quit.' },
  manual: { label: 'Manually', detail: 'Start the forge only from the Host dashboard. It still stops when you quit.' },
};

const DRILL_COPY: Record<ForgeHostDrillCadence, { label: string; detail: string }> = {
  weekly: { label: 'Weekly', detail: 'Clone every mirror to a temp folder and check it, once a week.' },
  monthly: { label: 'Monthly', detail: 'The same check, once a month. The default.' },
  off: { label: 'Off', detail: 'Never on a schedule. “Run drill now” on the dashboard still works.' },
};

/**
 * Settings ▸ Midnite Git (Phase 119 Theme B): when the local forge starts. The file it saves is shared by Studio
 * and Midnite Git (one forge per Mac). A change applies from the next launch; the dashboard starts or stops the
 * forge now.
 */
export function ForgejoSettingsView() {
  const { data, error, loading, reload } = useForgeHostRead(readSettings);
  const [draft, setDraft] = useState<ForgeHostSettings | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setDraft(data);
  }, [data]);

  const choose = async (startMode: ForgeHostStartMode): Promise<void> => {
    if (!draft || draft.startMode === startMode) return;
    const previous = draft;
    setDraft({ ...draft, startMode });
    setSaving(true);
    setSaveError(null);
    try {
      setDraft(unwrap(await forgeHostBridge()?.saveSettings({ settings: { ...previous, startMode } })));
    } catch (e) {
      setDraft(previous);
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const saveLfs = async (lfs: ForgeHostLfsLimits): Promise<void> => {
    if (!draft) return;
    const previous = draft;
    setSaving(true);
    setSaveError(null);
    try {
      setDraft(unwrap(await forgeHostBridge()?.saveSettings({ settings: { ...previous, lfs } })));
    } catch (e) {
      setDraft(previous);
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const saveExposure = async (exposure: ForgeHostExposure): Promise<void> => {
    if (!draft) return;
    const previous = draft;
    setSaving(true);
    setSaveError(null);
    try {
      setDraft(unwrap(await forgeHostBridge()?.saveSettings({ settings: { ...previous, exposure } })));
    } catch (e) {
      setDraft(previous);
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const chooseDrill = async (drill: ForgeHostDrillCadence): Promise<void> => {
    if (!draft || (draft.drill ?? 'monthly') === drill) return;
    const previous = draft;
    setDraft({ ...draft, drill });
    setSaving(true);
    setSaveError(null);
    try {
      setDraft(unwrap(await forgeHostBridge()?.saveSettings({ settings: { ...previous, drill } })));
    } catch (e) {
      setDraft(previous);
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const saveAll = async (next: ForgeHostSettings): Promise<void> => {
    if (!draft) return;
    const previous = draft;
    setDraft(next);
    setSaving(true);
    setSaveError(null);
    try {
      setDraft(unwrap(await forgeHostBridge()?.saveSettings({ settings: next })));
    } catch (e) {
      setDraft(previous);
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-auto p-6" data-testid="git-settings">
      <h2 className="text-lg font-semibold">Midnyte Git</h2>
      {error ?? saveError ? (
        <p role="alert" className="text-sm text-destructive">
          {error ?? saveError}
        </p>
      ) : null}
      {draft ? (
        <>
        <fieldset className="flex flex-col gap-2" disabled={saving}>
          <legend className="mb-1 text-sm font-semibold">Start the local forge</legend>
          {FORGE_HOST_START_MODES.map((mode) => (
            <label key={mode} className="flex cursor-pointer items-start gap-2 rounded-md p-2 text-sm hover:bg-accent">
              <input type="radio" name="forge-start-mode" value={mode} checked={draft.startMode === mode} onChange={() => void choose(mode)} className="mt-1" />
              <span className="flex flex-col">
                <span>{START_MODE_COPY[mode].label}</span>
                <span className="text-xs opacity-70">{START_MODE_COPY[mode].detail}</span>
              </span>
            </label>
          ))}
          <p className="text-xs opacity-70">Studio and Midnyte Git share this setting.</p>
        </fieldset>
        <ExposureSection key={JSON.stringify(draft.exposure ?? null)} exposure={draft.exposure} onSave={(next) => void saveExposure(next)} disabled={saving} />
        <LfsLimitsSection key={JSON.stringify(draft.lfs ?? null)} limits={draft.lfs} onSave={(lfs) => void saveLfs(lfs)} disabled={saving} />
        <fieldset className="flex flex-col gap-2" disabled={saving}>
          <legend className="mb-1 text-sm font-semibold">Actions runner</legend>
          <label className="flex cursor-pointer items-start gap-2 rounded-md p-2 text-sm hover:bg-accent">
            <input
              type="checkbox"
              checked={draft.runnerSandbox === true}
              onChange={(e) => void saveAll({ ...draft, runnerSandbox: e.target.checked })}
              className="mt-1"
              data-testid="git-settings-runner-sandbox"
            />
            <span className="flex flex-col">
              <span>Sandbox the Actions runner (experimental)</span>
              <span className="text-xs opacity-70">
                Jobs run in a separate executor with no Docker socket, a default-deny egress allowlist and CPU, memory and time caps.
                Off, the runner works as before. A change applies the next time the runner starts. Before you turn it on for a repository that
                holds secrets, read “The supply-chain floor” in Midnyte Git’s docs: lockfile-only installs, a minimum release age, actions pinned by
                SHA, and install scripts as the way in.
              </span>
            </span>
          </label>
          {draft.runnerSandbox === true ? (
            <>
              <RunnerEgressSection
                key={JSON.stringify(draft.runnerEgress ?? null)}
                egress={draft.runnerEgress}
                onSave={(runnerEgress) => void saveAll({ ...draft, runnerEgress })}
                disabled={saving}
              />
              <RunnerCapsSection
                key={JSON.stringify(draft.runnerCaps ?? null)}
                caps={draft.runnerCaps}
                onSave={(runnerCaps) => void saveAll({ ...draft, runnerCaps })}
                disabled={saving}
              />
              <RunnerHardeningSection
                key={JSON.stringify(draft.runnerHardening ?? null)}
                hardening={draft.runnerHardening}
                onSave={(runnerHardening) => void saveAll({ ...draft, runnerHardening })}
                disabled={saving}
              />
            </>
          ) : null}
        </fieldset>
        <HostRunnerTrustSection
          key={JSON.stringify(draft.hostRunner ?? null)}
          hostRunner={draft.hostRunner}
          onSave={(hostRunner) => void saveAll({ ...draft, hostRunner })}
          disabled={saving}
        />
        </>
      ) : loading && !error ? (
        <p className="text-sm opacity-70">Loading…</p>
      ) : null}
      {draft ? (
        <fieldset className="flex flex-col gap-2" disabled={saving}>
          <legend className="mb-1 text-sm font-semibold">Restore drill</legend>
          {FORGE_HOST_DRILL_CADENCES.map((cadence) => (
            <label key={cadence} className="flex cursor-pointer items-start gap-2 rounded-md p-2 text-sm hover:bg-accent">
              <input type="radio" name="forge-drill-cadence" value={cadence} checked={(draft.drill ?? 'monthly') === cadence} onChange={() => void chooseDrill(cadence)} className="mt-1" />
              <span className="flex flex-col">
                <span>{DRILL_COPY[cadence].label}</span>
                <span className="text-xs opacity-70">{DRILL_COPY[cadence].detail}</span>
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {draft ? <StorageSettingsSection draft={draft} saving={saving} onSave={saveAll} onMoved={reload} /> : null}
    </div>
  );
}
