import { useState } from 'react';

import { FORGE_HOST_RUNNER_CAP_BOUNDS, ForgeHostRunnerCapsSchema, type ForgeHostRunnerCaps } from '@midnite/studio-shared';

type CapKey = keyof typeof FORGE_HOST_RUNNER_CAP_BOUNDS;

/** The fields, in order, with the default each shows as its placeholder (Theme E: 2 cores, 4 GB, 60 min). */
const FIELDS: { key: CapKey; label: string; unit: string; placeholder: string }[] = [
  { key: 'cpus', label: 'CPU cores per job', unit: 'cores', placeholder: '2' },
  { key: 'memoryMb', label: 'Memory per job', unit: 'MB', placeholder: '4096' },
  { key: 'timeoutMinutes', label: 'Time limit per job', unit: 'minutes', placeholder: '60' },
  { key: 'capacity', label: 'Jobs at once', unit: 'jobs', placeholder: '1' },
  { key: 'diskMb', label: 'Workspace disk (recorded, not enforced)', unit: 'MB', placeholder: '20480' },
];

/** The text fields as settings, or the first problem in words. An empty field means "the default" and is left out. */
export function runnerCapsParse(text: Partial<Record<CapKey, string>>): { ok: true; value: ForgeHostRunnerCaps } | { ok: false; message: string } {
  const value: ForgeHostRunnerCaps = {};
  for (const f of FIELDS) {
    const raw = (text[f.key] ?? '').trim();
    if (raw === '') continue;
    const n = Number(raw);
    const b = FORGE_HOST_RUNNER_CAP_BOUNDS[f.key];
    if (!Number.isInteger(n) || n < b.min || n > b.max) return { ok: false, message: `${f.label} is a whole number of ${f.unit}, ${b.min} to ${b.max}.` };
    value[f.key] = n;
  }
  const parsed = ForgeHostRunnerCapsSchema.safeParse(value);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, message: 'Those caps are not valid.' };
}

/** Settings ▸ Midnite Git ▸ Actions runner, with the sandbox on: the per-job caps. Empty fields keep the defaults. */
export function RunnerCapsSection({ caps, onSave, disabled }: { caps: ForgeHostRunnerCaps | undefined; onSave: (next: ForgeHostRunnerCaps) => void; disabled?: boolean }) {
  const [text, setText] = useState<Partial<Record<CapKey, string>>>(() =>
    Object.fromEntries(FIELDS.map((f) => [f.key, caps?.[f.key] === undefined ? '' : String(caps[f.key])])),
  );
  const [problem, setProblem] = useState<string | null>(null);
  const save = () => {
    const parsed = runnerCapsParse(text);
    if (!parsed.ok) return setProblem(parsed.message);
    setProblem(null);
    onSave(parsed.value);
  };
  return (
    <div className="flex flex-col gap-2 rounded-md border p-2" data-testid="git-settings-runner-caps">
      <p className="text-xs opacity-70">
        Caps for each job. A job over its time limit is stopped and the reason is in its log. Leave a field empty for the default. A change applies the
        next time the runner starts.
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
        Save caps
      </button>
      {problem ? (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
