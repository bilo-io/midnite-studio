import {
  agentHeadlessArgs,
  agentIteratesModel,
  MODEL_ITERATIONS_MAX,
  loopModelsFor,
  MODEL_DEFAULT_TEXT_MODEL,
  MODEL_DEFAULT_VISION_MODEL,
  MODEL_STAGE_LABELS,
  MODEL_SUGGESTED_TEXT,
  MODEL_SUGGESTED_VISION,
  modelPullHint,
  type LoopModel,
  type ModelEngine,
  type ModelImageAttachment,
} from '@midnite/studio-shared';
import { useMemo, useState, type DragEvent } from 'react';
import { LuInfo, LuSquare, LuX } from 'react-icons/lu';
import { SiOllama } from 'react-icons/si';

import { MediaPanelBody, MediaPanelFooter, MediaPanelLayout, RingSpinner as Spinner, BrandSlider, SwitchRow } from '@midnite/studio-frame';

import { ModelComposer } from './model-composer';
import { useAgentRoster, type ModelPickerProvider } from './host';
import { generateBlockedReason, pickOllamaModel, readImageAttachment, textModels, visionModels } from './model-utils';
import { HostedPanel } from './hosted-panel';
import { Sf3dPanel } from './sf3d-panel';
import { effectiveModelTier, useModelGeneration, useModelPrefs, useModelProviders, type ModelTier } from './use-model';

/**
 * The model open in the editor, offered to the prompt box as something to continue rather than replace
 * (an SF3D result above all). `path` is the 3D file inside `project`; `referenceUrl` is the picture the
 * model was made from, which the agent is given to compare against.
 */
export type ModelRefineTarget = {
  project: string;
  path: string;
  name: string;
  /** Made by SF3D — refining is the default for these, optional for the rest. */
  sf3d: boolean;
  referenceUrl: string | null;
};

/** Why a refine run is off, or `undefined` when it can run: it needs an agent that iterates and a request. */
export function refineBlockedReason(input: { prompt: string; running: boolean; iterative: boolean }): string | undefined {
  if (input.running) return 'Generating…';
  if (!input.iterative) return 'Refining needs an agent that iterates — pick Claude Code or Codex in the engine picker.';
  if (input.prompt.trim().length === 0) return 'Say what to change.';
  return undefined;
}

/**
 * The right-hand panel of Media ▸ Models: the prompt box (with its engine
 * picker and an "attach image" menu — a picture can also be dropped on the
 * panel), what the vision model will do with that picture, and the live stage
 * of a running generation. Generation itself runs in main.
 */
export function ModelPanel(props: {
  repoId: string;
  /** The project a generation lands in. */
  project: string;
  /** Fired with the new project/file once a run succeeds. */
  onGenerated: (project: string, primary: string) => void;
  /** The model open in the editor, when it has a design to continue. */
  refineTarget?: ModelRefineTarget | null;
}) {
  const hostedEnabled = useModelPrefs((s) => s.hostedEnabled);
  const tier = effectiveModelTier(useModelPrefs((s) => s.tier), hostedEnabled);
  const setPrefs = useModelPrefs((s) => s.set);
  const { agents, primaryAgent } = useAgentRoster();
  const { refineTarget, ...rest } = props;

  // An SF3D (or hosted) run hands over to the normal prompt box: the next thing to do with its model is refine it with
  // Claude (or Codex), so switch there and, if the engine picked is one-shot, to the primary agent.
  const afterSf3d = (project: string, primary: string) => {
    props.onGenerated(project, primary);
    const agent = agents.find((a) => a.id === primaryAgent);
    const iterates = agent !== undefined && agentHeadlessArgs(agent.id) !== null && agentIteratesModel(agent.id);
    setPrefs({ tier: 'procedural', ...(iterates ? { engineId: agent.id } : {}) });
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TierSwitch tier={tier} hosted={hostedEnabled} onChange={(next) => setPrefs({ tier: next })} />
      <div className="flex min-h-0 flex-1 flex-col">
        {tier === 'sf3d' ? (
          <Sf3dPanel {...rest} onGenerated={afterSf3d} />
        ) : tier === 'hosted' ? (
          <HostedPanel {...rest} onGenerated={afterSf3d} />
        ) : (
          <ProceduralPanel {...rest} refineTarget={refineTarget ?? null} />
        )}
      </div>
    </div>
  );
}

/**
 * The fidelity tier (Phase 103): Tier 0 is the LLM-authored, procedural design the editor rigs and
 * animates; Tier 1 is SF3D, an opt-in local neural network that returns a textured mesh; Tier 2 (hidden
 * until switched on) is a hosted provider.
 */
function TierSwitch({ tier, hosted, onChange }: { tier: ModelTier; hosted: boolean; onChange: (tier: ModelTier) => void }) {
  const options: { id: ModelTier; label: string; hint: string }[] = [
    { id: 'procedural', label: 'Procedural', hint: 'Tier 0 — an LLM designs editable parts; riggable, no download' },
    { id: 'sf3d', label: 'SF3D · image → 3D', hint: 'Tier 1 — a local neural network returns a textured mesh; opt-in download' },
    // Tier 2 is offered only once switched on in Settings ▸ Media ▸ Models (Phase 103 Theme K).
    ...(hosted ? [{ id: 'hosted' as const, label: 'Hosted', hint: 'Tier 2 — Meshy or Tripo builds it on their servers with your own key; sends your prompt off-device' }] : []),
  ];
  return (
    <div role="radiogroup" aria-label="Model engine tier" data-testid="model-tier" className="flex shrink-0 gap-1 border-b border-border/50 p-2">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={tier === option.id}
          title={option.hint}
          data-testid={`model-tier-${option.id}`}
          onClick={() => onChange(option.id)}
          className="h-7 flex-1 rounded-md border border-transparent px-2 text-[11px] text-muted-foreground hover:bg-accent aria-checked:border-border aria-checked:bg-card aria-checked:font-medium aria-checked:text-foreground"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function ProceduralPanel({
  repoId,
  project,
  onGenerated,
  refineTarget,
}: {
  repoId: string;
  project: string;
  onGenerated: (project: string, primary: string) => void;
  refineTarget: ModelRefineTarget | null;
}) {
  const [prompt, setPrompt] = useState('');
  const [image, setImage] = useState<ModelImageAttachment | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const prefs = useModelPrefs();
  const providers = useModelProviders();
  const generation = useModelGeneration(repoId);
  const { agents, primaryAgent } = useAgentRoster();
  const headless = useMemo(() => agents.filter((a) => agentHeadlessArgs(a.id) !== null), [agents]);

  const running = generation.pending.length > 0;

  const ollama = providers.data?.ollama;
  const installedText = ollama ? textModels(ollama.models) : [];
  const installedVision = ollama ? visionModels(ollama.models) : [];
  const engineId = prefs.engineId === 'ollama' || headless.some((a) => a.id === prefs.engineId) ? prefs.engineId : 'ollama';
  const ollamaModel = pickOllamaModel(ollama?.models ?? [], prefs.ollamaModel);

  const engine: ModelEngine =
    engineId === 'ollama'
      ? { kind: 'ollama', model: ollamaModel }
      : { kind: 'agent', agentId: engineId, ...(prefs.agentModel !== 'default' ? { model: prefs.agentModel } : {}) };

  const iterative = engine.kind === 'agent' && agentIteratesModel(engine.agentId);

  // Continue the open model instead of making a new one: on by default for an SF3D result, a choice for the rest.
  const refineKey = refineTarget ? `${refineTarget.project}/${refineTarget.path}` : null;
  const [refineChoice, setRefineChoice] = useState<{ key: string; on: boolean } | null>(null);
  const refining = refineTarget !== null && (refineChoice?.key === refineKey ? refineChoice.on : refineTarget.sf3d);
  const blocked = refining
    ? refineBlockedReason({ prompt, running, iterative })
    : generateBlockedReason({
        iterative,
        prompt,
        image,
        running,
        engine: { id: engineId, model: engineId === 'ollama' ? ollamaModel : prefs.agentModel },
        providers: providers.data,
      });

  // Say in the picker itself which engines iterate (build, render, look, refine) and which answer once.
  const pickerProviders: ModelPickerProvider[] = [
    { id: 'ollama', label: 'Ollama (local, free) · one-shot', icon: SiOllama, color: '#F5F5F5', recommended: true },
    ...headless.map((a) => ({
      id: a.id,
      label: `${a.label} · ${agentIteratesModel(a.id) ? 'iterative (MCP)' : 'one-shot'}`,
      icon: a.icon,
      ...(a.accent ? { color: a.accent } : {}),
      ...(a.id === primaryAgent ? { recommended: true } : {}),
    })),
  ];
  const pickerModels =
    engineId === 'ollama'
      ? installedText.map((m, i) => ({ id: m.id, label: m.label, ...(i === 0 ? { recommended: true } : {}) }))
      : loopModelsFor(engineId).map((m) => ({ id: m.id, label: m.label, ...(m.id === 'default' ? { recommended: true } : {}) }));

  const attach = async (file: File | undefined) => {
    if (!file) return;
    const read = await readImageAttachment(file);
    setImageError(read.ok ? null : read.error);
    if (read.ok) setImage(read.attachment);
  };

  const pickFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif';
    input.onchange = () => void attach(input.files?.[0]);
    input.click();
  };

  const onGenerate = () => {
    if (blocked) return;
    generation.generate.mutate(
      {
        project: refining ? refineTarget.project : project,
        prompt: prompt.trim(),
        engine,
        ...(iterative ? { maxIterations: prefs.maxIterations } : {}),
        // A refined model is compared with its own source picture, so no new one rides along.
        ...(refining ? { edit: { path: refineTarget.path } } : {}),
        ...(image && !refining ? { image } : {}),
        ...(image && !refining && prefs.visionModel ? { visionModel: prefs.visionModel } : {}),
      },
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

  const onDrop = (event: DragEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDragging(false);
    void attach([...event.dataTransfer.files].find((f) => f.type.startsWith('image/')));
  };

  const live = generation.pending[0];
  const stage = live?.stage;
  const ollamaDown = !refining && engineId === 'ollama' && ollama && !ollama.available;
  const noTextModel = !refining && engineId === 'ollama' && ollama?.available && installedText.length === 0;
  const noVision = image && !refining && !iterative && ollama?.available && installedVision.length === 0;

  return (
    <MediaPanelLayout
      as="form"
      aria-label="Create 3D model"
      data-dragging={dragging || undefined}
      className="data-[dragging]:bg-primary/5"
      onSubmit={(event) => {
        event.preventDefault();
        onGenerate();
      }}
      onDragOver={(event) => {
        if ([...event.dataTransfer.types].includes('Files')) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <MediaPanelBody className="flex flex-col gap-3 p-3">
        {refineTarget ? (
          <div data-testid="model-refine" data-refining={refining || undefined} className="flex flex-col gap-2 rounded-md border border-border/60 bg-card/40 p-2">
            <div className="flex items-center gap-2">
              {refineTarget.referenceUrl && refining ? (
                <img
                  alt="Source picture"
                  data-testid="model-refine-reference"
                  src={refineTarget.referenceUrl}
                  className="h-12 w-12 shrink-0 rounded border border-border object-contain"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-foreground" title={refineTarget.name}>
                  {refining ? 'Refining' : 'Selected'} · {refineTarget.name}
                </p>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {refining
                    ? refineTarget.referenceUrl
                      ? 'Claude edits this model in place and compares each render with the picture it was made from. A textured mesh keeps its texture.'
                      : 'Claude edits this model in place. A textured mesh keeps its texture.'
                    : 'Turn on Refine to continue this model with the agent instead of starting a new one.'}
                </p>
              </div>
            </div>
            <SwitchRow
              id="refine-selected"
              label="Refine this model"
              title="Edit the open model in place instead of generating a new one"
              on={refining}
              onToggle={(_id, on) => refineKey && setRefineChoice({ key: refineKey, on })}
            />
          </div>
        ) : null}

        {refining ? null : (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Describe an object — or attach a picture of one — and the engine designs it from boxes, spheres, cylinders and revolved
            profiles. You get an <span className="font-medium text-foreground">.obj</span> and an{' '}
            <span className="font-medium text-foreground">.fbx</span>.
          </p>
        )}

        <div data-testid="model-engine-mode" data-mode={iterative ? 'iterative' : 'one-shot'} className="flex flex-col gap-1.5 rounded-md border border-border/60 bg-card/40 px-2 py-1.5 text-[11px] text-muted-foreground">
          {iterative ? (
            <>
              <p>
                <span className="font-medium text-foreground">Iterative (MCP).</span> The agent builds a first design, renders previews of it,
                looks at them, and refines — up to the passes below — and you watch it take shape in the editor. With a picture attached it
                looks at the picture itself.
              </p>
              <label className="flex items-center gap-2">
                Refinement passes
                <BrandSlider
                  aria-label="Refinement passes"
                  min={1}
                  max={MODEL_ITERATIONS_MAX}
                  step={1}
                  value={prefs.maxIterations}
                  disabled={running}
                  onValueChange={(next) => prefs.set({ maxIterations: next })}
                  className="flex-1"
                />
                <span className="tabular-nums w-7 text-right text-[11px] text-foreground">{prefs.maxIterations}</span>
              </label>
            </>
          ) : (
            <p>
              <span className="font-medium text-foreground">One-shot.</span>{' '}
              {engineId === 'ollama'
                ? 'The model writes the whole design in one reply, and is asked to fix it if it does not validate.'
                : 'This agent writes the whole design in one reply — it cannot be attached to Midnite’s MCP tools here. Claude Code and Codex iterate.'}
            </p>
          )}
        </div>

        {image && !refining ? (
          <div className="flex flex-col gap-2 rounded-md border border-border/60 bg-card/40 p-2" data-testid="model-image">
            <div className="flex items-center gap-2">
              <img
                alt=""
                src={`data:${image.mime};base64,${image.data}`}
                className="h-12 w-12 shrink-0 rounded border border-border object-cover"
              />
              <span className="min-w-0 flex-1 truncate text-xs">{image.name}</span>
              <button
                type="button"
                aria-label="Remove image"
                onClick={() => setImage(null)}
                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <LuX aria-hidden className="h-3.5 w-3.5" />
              </button>
            </div>
            {!iterative && installedVision.length > 0 ? (
              <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                Vision model
                <select
                  aria-label="Vision model"
                  value={prefs.visionModel}
                  onChange={(event) => prefs.set({ visionModel: event.target.value })}
                  className="h-6 min-w-0 flex-1 rounded-md border border-border bg-background px-1 text-[11px] text-foreground"
                >
                  <option value="">Auto ({installedVision[0]!.id})</option>
                  {installedVision.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <p className="text-[11px] text-muted-foreground">
              {iterative
                ? 'The agent looks at this picture itself and compares each preview of the model with it.'
                : 'A vision model describes the picture, then the engine builds that description. It is not an image-to-3D network, so expect a stylised likeness.'}
            </p>
          </div>
        ) : null}

        {noVision ? (
          <Notice testId="model-no-vision">
            No vision model is installed. Run <Code>{modelPullHint(MODEL_DEFAULT_VISION_MODEL)}</Code> ({MODEL_SUGGESTED_VISION[0]!.downloadGb} GB,
            ~{MODEL_SUGGESTED_VISION[0]!.ramGb} GB RAM) or the lighter <Code>{modelPullHint(MODEL_SUGGESTED_VISION[1]!.id)}</Code> (
            {MODEL_SUGGESTED_VISION[1]!.downloadGb} GB), then attach again.
          </Notice>
        ) : null}
        {ollamaDown ? (
          <Notice testId="model-ollama-down">
            {ollama.reason ?? 'Ollama is not running.'} Or choose an agent in the picker below.
          </Notice>
        ) : null}
        {noTextModel ? (
          <Notice testId="model-no-text">
            No Ollama model is installed. Run <Code>{modelPullHint(MODEL_DEFAULT_TEXT_MODEL)}</Code> ({MODEL_SUGGESTED_TEXT[0]!.downloadGb} GB,
            ~{MODEL_SUGGESTED_TEXT[0]!.ramGb} GB RAM), or <Code>{modelPullHint(MODEL_SUGGESTED_TEXT[1]!.id)}</Code> for a lighter one.
          </Notice>
        ) : null}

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
        {running && stage ? (
          <div role="status" data-testid="model-stage" className="flex flex-col gap-1 text-xs text-muted-foreground">
            <p className="flex items-center gap-2">
              <Spinner /> {MODEL_STAGE_LABELS[stage]}
              {live?.iteration ? (
                <span data-testid="model-iteration" className="ml-auto tabular-nums text-foreground">
                  Pass {live.iteration.n} of {live.iteration.max}
                </span>
              ) : null}
            </p>
            {live?.score ? (
              <p data-testid="model-score" className="flex items-center gap-2 pl-6 tabular-nums">
                <span>Reference match {live.score.value.toFixed(2)}</span>
                <span className="text-foreground" title="Score per pass">
                  {live.score.history.map((s) => s.toFixed(2)).join(' → ')}
                </span>
              </p>
            ) : null}
            {live?.action ? (
              <p data-testid="model-action" className="truncate pl-6" title={live.action}>
                {live.action}
              </p>
            ) : null}
          </div>
        ) : null}
      </MediaPanelBody>

      <MediaPanelFooter className="flex flex-col gap-2 border-t border-border/50 p-3">
        <div className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">
          {refining ? 'What to change' : 'Description'}
          <ModelComposer
            ariaLabel="Description"
            value={prompt}
            onChange={setPrompt}
            onDictation={(text) => setPrompt((current) => appendDictation(current, text))}
            onSend={onGenerate}
            canSend={!blocked}
            sendTooltip={blocked ?? (refining ? 'Refine (Cmd/Ctrl+Enter)' : 'Generate (Cmd/Ctrl+Enter)')}
            sendAriaLabel={refining ? 'Refine' : 'Generate'}
            rows={5}
            placeholder={refining ? 'What should change? e.g. longer arms, add a red hat, match the picture’s colours' : 'A low-poly red fox sitting, with a bushy white-tipped tail'}
            testIdPrefix="model-prompt"
            picker={{
              testId: 'model-picker',
              providers: pickerProviders,
              provider: engineId,
              onProviderChange: (id) => prefs.set({ engineId: id }),
              models: pickerModels,
              model: engineId === 'ollama' ? ollamaModel : prefs.agentModel,
              onModelChange: (id) => prefs.set(engineId === 'ollama' ? { ollamaModel: id } : { agentModel: id as LoopModel }),
            }}
            attach={{ testId: 'model-attach', label: 'Attach image…', onSelect: pickFile }}
            outcome={{ busy: running, error: generation.lastError, done: 'Your 3D model is ready.' }}
          />
        </div>
        {running ? (
          <button
            type="button"
            onClick={generation.cancelAll}
            className="flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-card text-xs text-foreground hover:bg-accent"
          >
            <LuSquare aria-hidden className="h-3.5 w-3.5" />
            Cancel
          </button>
        ) : null}
      </MediaPanelFooter>
    </MediaPanelLayout>
  );
}

/** Join a dictated transcript onto an existing draft. */
export function appendDictation(draft: string, text: string): string {
  return draft.trim().length === 0 ? text : `${draft.replace(/\s+$/, '')} ${text}`;
}

function Notice({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <p role="status" data-testid={testId} className="flex items-start gap-1.5 rounded-md border border-border/60 bg-card/40 px-2 py-1.5 text-[11px] text-muted-foreground">
      <LuInfo aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-foreground">{children}</code>
);
