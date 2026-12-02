import {
  HOSTED_MODEL_PROMPT_MAX,
  HOSTED_MODEL_PROVIDER_INFO,
  HOSTED_MODEL_PROVIDERS,
  hostedBlockedReason,
  hostedOffDeviceNotice,
  MODEL_STAGE_LABELS,
  type HostedModelProvider,
  type ModelImageAttachment,
} from '@midnite/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { LuCloudUpload, LuExternalLink, LuImagePlus, LuSquare, LuX } from 'react-icons/lu';

import { bridge, RingSpinner as Spinner } from '@midnite/studio-frame';
import { readImageAttachment } from './model-utils';
import { useModelGeneration, useModelPrefs } from './use-model';

/** Pictures each provider takes — the rest are refused here before anything is sent. */
const HOSTED_IMAGE_ACCEPT: Record<HostedModelProvider, string> = { meshy: 'image/png,image/jpeg', tripo: 'image/png,image/jpeg,image/webp' };

/** Whether the provider's key is set in main's vault — the renderer never sees the key itself. */
export function useHostedKey(provider: HostedModelProvider) {
  return useQuery<boolean>({
    queryKey: ['media-model-hosted-key', provider],
    queryFn: async () => Boolean((await bridge()?.secrets?.has({ key: HOSTED_MODEL_PROVIDER_INFO[provider].secretKey }))?.hasKey),
    staleTime: 0,
  });
}

/**
 * Media ▸ Models ▸ Hosted (Phase 103 Theme K): Tier 2, Meshy or Tripo with the user's own key. Shown only while
 * Settings ▸ Media ▸ Models has the tier switched on. Nothing leaves the Mac until the user has ticked the
 * off-device notice for that provider and pressed Generate; the request then carries the acknowledgement, and main
 * refuses one without it.
 */
export function HostedPanel({ repoId, project, onGenerated }: { repoId: string; project: string; onGenerated: (project: string, primary: string) => void }) {
  const provider = useModelPrefs((s) => s.hostedProvider);
  const acknowledgedList = useModelPrefs((s) => s.hostedAcknowledged);
  const setPrefs = useModelPrefs((s) => s.set);
  const key = useHostedKey(provider);
  const generation = useModelGeneration(repoId);
  const [prompt, setPrompt] = useState('');
  const [image, setImage] = useState<ModelImageAttachment | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  const info = HOSTED_MODEL_PROVIDER_INFO[provider];
  const acknowledged = acknowledgedList.includes(provider);
  const running = generation.pending.length > 0 || generation.generate.isPending;
  const blocked = hostedBlockedReason({ provider, hasKey: key.isLoading ? undefined : key.data === true, acknowledged, prompt, hasImage: image !== null, running });
  const live = generation.pending[0];

  const acknowledge = (on: boolean) =>
    setPrefs({ hostedAcknowledged: on ? [...new Set([...acknowledgedList, provider])] : acknowledgedList.filter((p) => p !== provider) });

  const pickFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = HOSTED_IMAGE_ACCEPT[provider];
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (!HOSTED_IMAGE_ACCEPT[provider].split(',').includes(file.type)) {
        setImageError(`${info.label} takes ${provider === 'meshy' ? 'a PNG or JPEG' : 'a PNG, JPEG or WebP'} picture.`);
        return;
      }
      const read = await readImageAttachment(file);
      setImageError(read.ok ? null : read.error);
      if (read.ok) setImage(read.attachment);
    };
    input.click();
  };

  const onGenerate = () => {
    if (blocked) return;
    generation.generate.mutate(
      { project, prompt: prompt.trim(), engine: { kind: 'hosted', provider, acknowledgedOffDevice: true }, ...(image ? { image } : {}) },
      {
        onSuccess: (result) => {
          if (!result.ok) return;
          onGenerated(project, result.value.primary);
          setPrompt('');
          setImage(null);
        },
      },
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-xs" data-testid="model-hosted">
      <div role="radiogroup" aria-label="Hosted provider" className="flex gap-1">
        {HOSTED_MODEL_PROVIDERS.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={provider === id}
            disabled={running}
            data-testid={`model-hosted-${id}`}
            onClick={() => {
              setPrefs({ hostedProvider: id });
              setImage(null);
              setImageError(null);
            }}
            className="h-7 flex-1 rounded-md border border-transparent px-2 text-[11px] text-muted-foreground hover:bg-accent disabled:opacity-50 aria-checked:border-border aria-checked:bg-card aria-checked:font-medium aria-checked:text-foreground"
          >
            {HOSTED_MODEL_PROVIDER_INFO[id].label}
          </button>
        ))}
      </div>

      <div role="note" data-testid="model-hosted-notice" className="flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-foreground">
        <p className="flex items-center gap-1.5 font-medium">
          <LuCloudUpload aria-hidden className="size-3.5" /> Sends your prompt off-device
        </p>
        <p>{hostedOffDeviceNotice(provider)}</p>
        <button type="button" onClick={() => void bridge()?.shell.openExternal({ url: info.termsUrl })} className="inline-flex w-fit items-center gap-1 text-primary hover:underline">
          {info.label}&apos;s terms <LuExternalLink aria-hidden className="size-3" />
        </button>
        <label className="flex items-center gap-2">
          <input type="checkbox" data-testid="model-hosted-ack" checked={acknowledged} onChange={(event) => acknowledge(event.target.checked)} />
          I understand that this sends my prompt and picture to {info.label}.
        </label>
      </div>

      {key.data === false ? (
        <p data-testid="model-hosted-no-key" className="rounded-md border border-border/60 bg-card/40 p-2 text-[11px] text-muted-foreground">
          No {info.label} API key is set. Add yours in Settings ▸ Media ▸ Models (it is kept in the app&apos;s encrypted vault and only ever sent to{' '}
          {new URL(info.apiOrigin).host}).{' '}
          <button type="button" onClick={() => void bridge()?.shell.openExternal({ url: info.keyUrl })} className="inline-flex items-center gap-1 text-primary hover:underline">
            Get a key <LuExternalLink aria-hidden className="size-3" />
          </button>
        </p>
      ) : null}

      <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">
        Description
        <textarea
          aria-label="Hosted description"
          data-testid="model-hosted-prompt"
          value={prompt}
          maxLength={HOSTED_MODEL_PROMPT_MAX}
          rows={4}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder={image ? 'Optional — a name for the model' : 'A weathered wooden treasure chest with iron bands'}
          className="resize-none rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none"
        />
      </label>

      {image ? (
        <div className="flex items-center gap-2 rounded-md border border-border/60 bg-card/40 px-2 py-1.5" data-testid="model-hosted-image">
          <span className="flex-1 truncate">{image.name}</span>
          <button type="button" aria-label="Remove picture" onClick={() => setImage(null)} className="text-muted-foreground hover:text-foreground">
            <LuX aria-hidden className="size-3.5" />
          </button>
        </div>
      ) : (
        <button type="button" onClick={pickFile} disabled={running} className="inline-flex w-fit items-center gap-1.5 text-[11px] text-primary hover:underline disabled:opacity-50">
          <LuImagePlus aria-hidden className="size-3.5" /> Attach a picture (image → 3D)
        </button>
      )}

      {imageError ? (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive">
          {imageError}
        </p>
      ) : null}
      {generation.lastError ? (
        <p role="alert" className="whitespace-pre-wrap rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive">
          {generation.lastError}
        </p>
      ) : null}
      {running && live ? (
        <p role="status" data-testid="model-hosted-stage" className="flex items-center gap-2 text-muted-foreground">
          <Spinner /> {MODEL_STAGE_LABELS[live.stage]}
        </p>
      ) : null}

      <div className="mt-auto flex flex-col gap-2">
        {running ? (
          <button
            type="button"
            onClick={generation.cancelAll}
            className="flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-card text-xs text-foreground hover:bg-accent"
          >
            <LuSquare aria-hidden className="h-3.5 w-3.5" /> Cancel
          </button>
        ) : (
          <button
            type="button"
            data-testid="model-hosted-generate"
            disabled={blocked !== null}
            title={blocked ?? `Generate with ${info.label}`}
            onClick={onGenerate}
            className="flex h-8 items-center justify-center rounded-md bg-primary text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            Generate with {info.label}
          </button>
        )}
        {blocked && !running ? (
          <p data-testid="model-hosted-blocked" className="text-center text-[11px] text-muted-foreground">
            {blocked}
          </p>
        ) : null}
      </div>
    </div>
  );
}
