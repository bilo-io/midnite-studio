import { useState } from 'react';

import { FORGE_HOST_RUNNER_HARDENING_BOUNDS, ForgeHostRunnerHardeningSchema, type ForgeHostRunnerHardening } from '@midnite/studio-shared';

type HardeningKey = keyof typeof FORGE_HOST_RUNNER_HARDENING_BOUNDS;

/** The opt-in fields, in order. An empty field is off: the runner as it was (Theme E item 1). */
const FIELDS: { key: HardeningKey; label: string; unit: string; placeholder: string }[] = [
  { key: 'jobUid', label: 'Run jobs as user id', unit: 'uid', placeholder: 'off' },
  { key: 'workspaceTmpfsMb', label: 'Workspace in memory (tmpfs)', unit: 'MB', placeholder: 'off' },
];

/** The text fields as settings, or the first problem in words. An empty field means "off" and is left out. */
export function runnerHardeningParse(
  text: Partial<Record<HardeningKey, string>>,
): { ok: true; value: ForgeHostRunnerHardening } | { ok: false; message: string } {
  const value: ForgeHostRunnerHardening = {};
  for (const f of FIELDS) {
    const raw = (text[f.key] ?? '').trim();
    if (raw === '') continue;
    const n = Number(raw);
    const b = FORGE_HOST_RUNNER_HARDENING_BOUNDS[f.key];
    if (!Number.isInteger(n) || n < b.min || n > b.max) return { ok: false, message: `${f.label} is a whole number of ${f.unit}, ${b.min} to ${b.max}.` };
    value[f.key] = n;
  }
  const parsed = ForgeHostRunnerHardeningSchema.safeParse(value);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, message: 'Those settings are not valid.' };
}

/**
 * Settings ▸ Midnite Git ▸ Actions runner, with the sandbox on: the opt-in job hardening, beside the caps and in
 * the same shape. Both are off by default because each breaks workflows that run today; the note says how.
 */
export function RunnerHardeningSection({
  hardening,
  onSave,
  disabled,
}: {
  hardening: ForgeHostRunnerHardening | undefined;
  onSave: (next: ForgeHostRunnerHardening) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState<Partial<Record<HardeningKey, string>>>(() =>
    Object.fromEntries(FIELDS.map((f) => [f.key, hardening?.[f.key] === undefined ? '' : String(hardening[f.key])])),
  );
  const [problem, setProblem] = useState<string | null>(null);
  const save = () => {
    const parsed = runnerHardeningParse(text);
    if (!parsed.ok) return setProblem(parsed.message);
    setProblem(null);
    onSave(parsed.value);
  };
  return (
    <div className="flex flex-col gap-2 rounded-md border p-2" data-testid="git-settings-runner-hardening">
      <p className="text-xs opacity-70">
        Extra hardening, off unless you fill a field in. A user id runs every job and its services as that user instead of root: jobs whose
        services or images expect root will fail, and a workflow can still choose its own user. A workspace in memory holds every job’s
        checkout in RAM of that size, on top of the memory cap, and a checkout larger than it fails. A read-only root filesystem is not
        offered: the runner copies each action into the job in a way Docker refuses on one. A change applies the next time the runner starts.
      </p>
      {FIELDS.map((f) => (
        <label key={f.key} className="flex items-center gap-2 text-xs">
          <span className="w-64">{f.label}</span>
          <input
            aria-label={f.label}
            className="w-24 rounded-md border px-2 py-1"
            inputMode="numeric"
            disabled={disabled}
            value={text[f.key] ?? ''}
            placeholder={f.placeholder}
            onChange={(e) => setText({ ...text, [f.key]: e.target.value })}
          />
          <span className="opacity-70">{f.unit}</span>
        </label>
      ))}
      <button type="button" className="self-start rounded px-2 py-1 text-xs hover:bg-accent" onClick={save} disabled={disabled}>
        Save hardening
      </button>
      {problem ? (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
