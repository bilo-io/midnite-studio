/**
 * Media ▸ Models — Tier 2, hosted image/text-to-3D (Phase 103 Theme K).
 *
 * Opt-in twice over: the tier is hidden until the user switches it on in the Models panel (off by default),
 * and every request carries `acknowledgedOffDevice: true`, which the panel sets only after the user has read
 * the off-device notice below. Main refuses a request without it, and without the provider's API key in the
 * runtime vault (`media.meshyApiKey` / `media.tripoApiKey` — write-only from the renderer).
 *
 * The result is an imported mesh, so it lands as a design with one `asset` part through
 * `ModelService.importAsset`, exactly like an SF3D result: editable, riggable and exportable.
 *
 * zod only, per `shared`'s boundary.
 */
import { z } from 'zod';

import type { SecretKey } from './domain/secrets';

export const HOSTED_MODEL_PROVIDERS = ['meshy', 'tripo'] as const;
export type HostedModelProvider = (typeof HOSTED_MODEL_PROVIDERS)[number];
export const HostedModelProviderSchema = z.enum(HOSTED_MODEL_PROVIDERS);

export type HostedModelProviderInfo = {
  label: string;
  /** The API origin — the only place the key is ever sent. */
  apiOrigin: string;
  /** Where the user gets a key (opened in the system browser). */
  keyUrl: string;
  /** Where the provider's terms live, linked beside the notice. */
  termsUrl: string;
  /** The vault slot holding the user's key. */
  secretKey: SecretKey;
  /** Hosts a finished model may be downloaded from (suffix match, https only, no credentials sent). */
  downloadHostSuffixes: readonly string[];
};

export const HOSTED_MODEL_PROVIDER_INFO: Record<HostedModelProvider, HostedModelProviderInfo> = {
  meshy: {
    label: 'Meshy',
    apiOrigin: 'https://api.meshy.ai',
    keyUrl: 'https://www.meshy.ai/settings/api',
    termsUrl: 'https://www.meshy.ai/terms-of-use',
    secretKey: 'media.meshyApiKey',
    downloadHostSuffixes: ['meshy.ai'],
  },
  tripo: {
    label: 'Tripo',
    apiOrigin: 'https://api.tripo3d.ai',
    keyUrl: 'https://platform.tripo3d.ai/api-keys',
    termsUrl: 'https://www.tripo3d.ai/terms',
    secretKey: 'media.tripoApiKey',
    downloadHostSuffixes: ['tripo3d.ai', 'tripo3d.com'],
  },
};

/** The `agent.provider` a hosted model's `model.json` names: `hosted:meshy`, `hosted:tripo`. */
export const hostedModelEngineLabel = (provider: HostedModelProvider): string => `hosted:${provider}`;

/**
 * What the panel shows (and the user acknowledges) before anything leaves the Mac. Plain words: what is sent,
 * to whom, that it is billed to their account, and that the provider's terms — not ours — govern the result.
 */
export function hostedOffDeviceNotice(provider: HostedModelProvider): string {
  const { label } = HOSTED_MODEL_PROVIDER_INFO[provider];
  return (
    `This sends your prompt and any attached picture off this Mac to ${label}'s servers, with your ${label} API key. ` +
    `${label} generates the model, may keep what you send under its own terms, and bills the run to your ${label} account. ` +
    `Nothing is sent until you press Generate.`
  );
}

export const HostedModelEngineSchema = z.object({
  kind: z.literal('hosted'),
  provider: HostedModelProviderSchema,
  /** Set by the panel only once the user has acknowledged `hostedOffDeviceNotice`; main refuses without it. */
  acknowledgedOffDevice: z.literal(true),
});
export type HostedModelEngine = z.infer<typeof HostedModelEngineSchema>;

/** The longest a hosted run may take before it is given up on (both providers quote minutes, not hours). */
export const HOSTED_MODEL_TIMEOUT_MS = 15 * 60_000;
/** Meshy caps a text-to-3D prompt at 600 characters; Tripo's limit is looser, so the stricter one holds for both. */
export const HOSTED_MODEL_PROMPT_MAX = 600;
/** A downloaded `.glb` larger than this is refused rather than written. */
export const HOSTED_MODEL_MAX_BYTES = 200 * 1024 * 1024;

/** One-line reason the hosted Generate action is off, or null. */
export function hostedBlockedReason(input: {
  provider: HostedModelProvider;
  hasKey: boolean | undefined;
  acknowledged: boolean;
  prompt: string;
  hasImage: boolean;
  running: boolean;
}): string | null {
  const { label } = HOSTED_MODEL_PROVIDER_INFO[input.provider];
  if (input.hasKey === undefined) return `Checking for your ${label} key…`;
  if (!input.hasKey) return `Add your ${label} API key first.`;
  if (!input.acknowledged) return 'Read and accept the off-device notice first.';
  if (input.running) return 'A generation is already running.';
  if (!input.hasImage && input.prompt.trim().length === 0) return 'Describe the model, or attach a picture of one object.';
  return null;
}
