import { useCallback, useEffect, useState } from 'react';
import { LuDatabase, LuExternalLink, LuEye, LuGlobe, LuMapPin, LuShieldCheck } from 'react-icons/lu';

import { useFrameChrome } from '@midnite/studio-frame';
import { MIDNITE_SITE_ORIGIN, BESPOKE_PRIVACY_SWITCHES, PRIVACY_SWITCH_DEFAULTS, egressSwitchGroups, type PrivacySwitchId } from '@midnite/studio-shared';

import { SelectField } from '../../../components/form/select-field';
import { SettingsSwitchRow } from '../../../components/form/settings-switch-row';
import { bridge } from '../../../services/bridge';
import { openExternal } from '../../../services/queries';
import { useUiStore } from '../../../store/ui-store';
import { SettingsAccordion } from '../settings-section';

/** The public statement, generated from the same registry as the switches above. */
export const PRIVACY_STATEMENT_URL = `${MIDNITE_SITE_ORIGIN}/privacy/`;

type RetentionValue = 'forever' | '90' | '30' | '7';
const RETENTION_OPTIONS: readonly { value: RetentionValue; label: string }[] = [
  { value: 'forever', label: 'Forever' },
  { value: '90', label: '90 days' },
  { value: '30', label: '30 days' },
  { value: '7', label: '7 days' },
];
const retentionToValue = (days: number | null): RetentionValue =>
  days === 90 || days === 30 || days === 7 ? (String(days) as RetentionValue) : 'forever';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Phase 115 Theme B — how long local history is kept, a way to clear it, and the at-rest note. Chats,
 * settings and live sessions are never part of either.
 */
function LocalHistorySection() {
  const dialogs = useFrameChrome().useDialogs();
  const retention = useUiStore((s) => s.historyRetentionDays);
  const setRetention = useUiStore((s) => s.setHistoryRetentionDays);
  const [fileVault, setFileVault] = useState<'on' | 'off' | 'unknown' | null>(null);
  const [cleared, setCleared] = useState<string | null>(null);

  useEffect(() => {
    void bridge()
      ?.privacy.fileVault()
      .then((r) => setFileVault(r.status), () => setFileVault('unknown'));
  }, []);

  const clear = useCallback(async () => {
    const api = bridge()?.privacy;
    if (!api) return;
    const stats = await api.historyStats();
    dialogs.confirm({
      title: 'Clear all local history?',
      body: 'Deletes terminal scrollback, archived session transcripts and logs. Running sessions, chats and settings are kept.',
      confirmLabel: 'Clear history',
      danger: true,
      warnings: [
        stats.files === 0
          ? 'There is no local history to delete.'
          : `${stats.files} file${stats.files === 1 ? '' : 's'} (${formatBytes(stats.bytes)}) will be permanently deleted. This cannot be undone.`,
      ],
      onConfirm: () => {
        void api.clearHistory().then((r) => setCleared(`Deleted ${r.removedFiles} file${r.removedFiles === 1 ? '' : 's'} (${formatBytes(r.removedBytes)}).`));
      },
    });
  }, [dialogs]);

  return (
    <SettingsAccordion title="Local history" icon={<LuDatabase className="h-4 w-4" />} defaultOpen>
      <div className="flex flex-col gap-4 p-3">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-foreground">Keep local history</p>
          <p className="text-[11px] text-muted-foreground">
            Terminal scrollback and archived session transcripts older than this are deleted when the app starts and
            once a day. Sessions that are still open, and chats, are never deleted.
          </p>
          <SelectField<RetentionValue>
            settingKey="historyRetentionDays"
            label="Keep local history"
            value={retentionToValue(retention)}
            onChange={(v) => setRetention(v === 'forever' ? null : Number(v))}
            options={RETENTION_OPTIONS}
          />
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-foreground">Clear all local history</p>
          <p className="text-[11px] text-muted-foreground">
            Deletes scrollback, archived transcripts and logs now. You will be shown how much first.
          </p>
          <button
            type="button"
            onClick={() => void clear()}
            className="rounded-md border border-destructive/50 px-2.5 py-1 text-xs text-destructive hover:bg-destructive/10"
          >
            Clear all local history…
          </button>
          {cleared ? <p role="status" className="text-[11px] text-muted-foreground">{cleared}</p> : null}
        </div>
        <p className="text-[11px] text-muted-foreground" data-testid="at-rest-note">
          History is stored in files only your macOS account can read, and is protected at rest by macOS file
          permissions and FileVault.{' '}
          {fileVault === 'off' ? (
            <>
              FileVault is <strong>off</strong> on this Mac.{' '}
              <button type="button" className="underline" onClick={() => void bridge()?.privacy.openFileVault()}>
                Open FileVault settings
              </button>
            </>
          ) : fileVault === 'on' ? (
            'FileVault is on.'
          ) : null}
        </p>
      </div>
    </SettingsAccordion>
  );
}

/** Phase 115 Theme F — what Studio reads of Claude's and Codex's own files, and the switch that stops it. */
function AgentHistorySection() {
  const readAgentHistory = useUiStore((s) => s.readAgentHistory);
  const setReadAgentHistory = useUiStore((s) => s.setReadAgentHistory);
  return (
    <SettingsAccordion title="Claude and Codex" icon={<LuEye className="h-4 w-4" />} defaultOpen>
      <div className="flex flex-col gap-4 p-3">
        <p className="text-[11px] text-muted-foreground">
          Studio reads <code>~/.claude/settings.json</code> (<code>enabledPlugins</code>) and the plugin list to offer
          Claude&apos;s skills, <code>~/.claude/projects</code> and <code>~/.codex/sessions</code> to find a session&apos;s
          conversation and to total its token usage. It <strong>never writes</strong> to Claude&apos;s or Codex&apos;s
          configuration, and nothing it reads leaves this Mac.
        </p>
        <SettingsSwitchRow
          settingKey="readAgentHistory"
          id="read-agent-history"
          label="Read Claude and Codex history"
          description="When off, Claude's settings and plugin list and the transcripts under ~/.claude/projects and ~/.codex/sessions are not read. Token usage shows a prompt to turn this back on."
          on={readAgentHistory}
          onToggle={(_id, next) => setReadAgentHistory(next)}
        />
      </div>
    </SettingsAccordion>
  );
}

/**
 * Phase 115 Theme A — one switch per automatic network call, generated from `EGRESS_HOSTS` (shared), plus a
 * master switch that overrides them without touching their stored values. The two switches with their own
 * rows below (IP location, reputation feeds) are skipped here; `use-settings-sync.ts` mirrors all of them
 * into main for `guardedFetch`.
 */
function AutomaticNetworkSection() {
  const allOff = useUiStore((s) => s.egressAllAutomaticOff);
  const setAllOff = useUiStore((s) => s.setEgressAllAutomaticOff);
  const switches = useUiStore((s) => s.egressSwitches);
  const setSwitch = useUiStore((s) => s.setEgressSwitch);
  const groups = egressSwitchGroups().filter((g) => !BESPOKE_PRIVACY_SWITCHES.includes(g.id) && g.owner !== 'launcher');
  return (
    <SettingsAccordion title="Automatic network calls" icon={<LuGlobe className="h-4 w-4" />} defaultOpen>
      <div className="flex flex-col gap-4 p-3">
        <p className="text-[11px] text-muted-foreground">
          Everything the app fetches on its own, without you asking. There is no telemetry, analytics or crash upload.
          Calls you start yourself (an API request, a model search) are not listed here.
        </p>
        <SettingsSwitchRow
          settingKey="egressAllAutomaticOff"
          id="egress-all-automatic-off"
          label="Turn off all automatic network"
          description="Stops every call below, plus IP location and the reputation feeds, without changing their own settings."
          on={allOff}
          onToggle={(_id, next) => setAllOff(next)}
        />
        {groups.map((group) => (
          <SettingsSwitchRow
            key={group.id}
            id={`egress-${group.id}`}
            label={group.label}
            description={`${group.entries.map((e) => e.host).join(', ')} — ${[...new Set(group.entries.map((e) => e.sends))].join('; ')}.`}
            on={switches[group.id] ?? PRIVACY_SWITCH_DEFAULTS[group.id as PrivacySwitchId]}
            onToggle={(_id, next) => setSwitch(group.id, next)}
            disabled={allOff}
            {...(allOff ? { title: 'Turned off by “Turn off all automatic network”' } : {})}
          />
        ))}
      </div>
    </SettingsAccordion>
  );
}

/**
 * Phase 76 Theme D — privacy controls for network lookups the renderer would
 * otherwise make silently on first load. Phase 117 Theme C adds the browser's
 * reputation feeds: each one a Phase 115 `EGRESS_HOSTS` entry, off by default.
 */
export function PrivacyPage() {
  const locateByIpEnabled = useUiStore((s) => s.locateByIpEnabled);
  const setLocateByIpEnabled = useUiStore((s) => s.setLocateByIpEnabled);
  const reputationFeeds = useUiStore((s) => s.browserReputationFeeds);
  const setReputationFeed = useUiStore((s) => s.setBrowserReputationFeed);

  return (
    <div className="flex flex-col gap-3">
      <LocalHistorySection />
      <AgentHistorySection />
      <AutomaticNetworkSection />
      <SettingsAccordion title="Location" icon={<LuMapPin className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-4 p-3">
          <SettingsSwitchRow
            settingKey="locateByIpEnabled"
            id="locate-by-ip"
            label="Locate me by IP"
            description="When off, title-bar weather never calls ipwho.is. Set a city manually or enable this switch to allow IP geolocation as a fallback after browser geolocation is denied."
            on={locateByIpEnabled}
            onToggle={(_id, next) => setLocateByIpEnabled(next)}
          />
        </div>
      </SettingsAccordion>
      <SettingsAccordion title="Reputation feeds" icon={<LuShieldCheck className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-4 p-3">
          <p className="text-[11px] text-muted-foreground">
            Open lists of known-bad sites the embedded browser checks every address against. Each list is downloaded
            whole every six hours and matched on this machine, so no address you visit is ever sent anywhere. While
            both are off, the site badge reads &ldquo;No reputation data&rdquo;.
          </p>
          <SettingsSwitchRow
            id="reputation-feed-urlhaus"
            label="URLhaus (abuse.ch)"
            description="Sites distributing malware. Downloaded from urlhaus.abuse.ch; the list is CC0."
            on={reputationFeeds.urlhaus}
            onToggle={(_id, next) => setReputationFeed('urlhaus', next)}
          />
          <SettingsSwitchRow
            id="reputation-feed-openphish"
            label="OpenPhish"
            description="Phishing pages, from the OpenPhish community feed at openphish.com."
            on={reputationFeeds.openphish}
            onToggle={(_id, next) => setReputationFeed('openphish', next)}
          />
        </div>
      </SettingsAccordion>
      <p className="text-[11px] text-muted-foreground">
        The full statement of what leaves this Mac, what stays on it and who can reach in is on the{' '}
        <button
          type="button"
          onClick={() => openExternal(PRIVACY_STATEMENT_URL)}
          className="inline-flex items-center gap-0.5 underline decoration-dotted hover:text-foreground"
        >
          privacy page <LuExternalLink aria-hidden className="h-2.5 w-2.5" />
        </button>
        .
      </p>
    </div>
  );
}
