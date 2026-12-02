import { HOSTED_MODEL_PROVIDER_INFO, HOSTED_MODEL_PROVIDERS } from '@midnite/studio-shared';
import { useModelPrefs } from '@midnite/studio-feature-media-model/events';
import { LuExternalLink } from 'react-icons/lu';

import { SettingsSwitchRow } from '@midnite/studio-frame';
import { ApiKeyRow } from '../features/media/image/image-settings';
import { bridge } from '../services/bridge';

/**
 * Settings ▸ Media ▸ Models (Phase 103 Theme K): the opt-in hosted 3D tier — Meshy and Tripo with your own key.
 * Off by default; while off, Media ▸ Models shows exactly the Procedural and SF3D tiers it always has. Keys go to
 * main's vault, this page only learns whether one is set, and main sends each only to its provider's API.
 * Switching the tier off also withdraws every off-device acknowledgement, so turning it back on asks again.
 */
export function ModelSettingsSection() {
  const enabled = useModelPrefs((s) => s.hostedEnabled);
  const set = useModelPrefs((s) => s.set);
  return (
    <div className="flex flex-col gap-4 p-3" data-testid="model-settings">
      <SettingsSwitchRow
        id="model-hosted-enabled"
        label="Hosted 3D generation (Meshy, Tripo)"
        description="Adds a Hosted tier to Media ▸ Models. It sends your prompt and any attached picture off this Mac to the provider you pick, with your own API key, and the provider bills the run to your account. Off by default."
        on={enabled}
        onToggle={(_id, next) => set(next ? { hostedEnabled: true } : { hostedEnabled: false, hostedAcknowledged: [] })}
      />
      {enabled
        ? HOSTED_MODEL_PROVIDERS.map((provider) => {
            const info = HOSTED_MODEL_PROVIDER_INFO[provider];
            return (
              <div key={provider} className="flex flex-col gap-1">
                <ApiKeyRow label={info.label} secretKey={info.secretKey} />
                <p className="text-[11px] text-muted-foreground">
                  Kept in the app&apos;s encrypted vault and only ever sent to {new URL(info.apiOrigin).host}.{' '}
                  <button type="button" onClick={() => void bridge()?.shell.openExternal({ url: info.keyUrl })} className="inline-flex items-center gap-1 text-primary hover:underline">
                    Get a {info.label} key <LuExternalLink aria-hidden className="size-3" />
                  </button>
                </p>
              </div>
            );
          })
        : null}
    </div>
  );
}
