import { homedir } from 'node:os';

import {
  COMPANION_ASK_FALLBACK,
  COMPANION_COMMAND_IDS,
  COMPANION_SETTING_KEYS,
  isSettingIntentKey,
  COMPANION_PERSONA_SUMMARY_MAX,
  COMPANION_PERSONA_TEXT_MAX,
  failure,
  ok,
  parseAskReply,
  resolveHeadlessAgent,
  RESOURCE_KINDS,
  toAgentPrompt,
  type AgentDefinition,
  type CompanionAskKind,
  type CompanionAskReply,
  type CompanionPersonaRequest,
  type CompanionSnapshot,
  type CompanionVocabulary,
  type GitOpResult,
} from '@midnite/studio-shared';

import { OUTPUT_TAIL_CAP, runProcess, type ProcessSink, type SpawnFn } from '@midnite/studio-runtime';

import { companionServices, CUSTOM_AGENTS_NEED_STUDIO, type CompanionProfileRun } from './services';

/** Lives in `shared` since Phase 113 Theme N (the workflows feature resolves a headless CLI too); kept importable from here. */
export { resolveHeadlessAgent };

/**
 * The companion's one headless question — Phase 79 Theme E, Decision 9.
 *
 * **`runProcess` directly, not the council runner.** Both spawn an agent CLI
 * unattended, but a council run carries a per-run lock, member/synthesiser
 * roles, a persisted `CouncilRun` record and a settle barrier — none of which a
 * single question has any use for. What it *does* need is the three properties
 * `process-runner.ts` already guarantees: an argument vector with no shell in
 * it, a deadline enforced by our own timer and `SIGKILL`, and an output tail
 * cap. So this is thirty lines over that engine rather than a second
 * orchestrator.
 *
 * **Print mode rather than a pty.** `council-runner.ts` spawns its members
 * *through* a login shell with `; exit $?` appended, because a pty's exit is
 * its only completion signal and a CLI finishing does not end a shell. There
 * is no pty here, so `agentHeadlessArgs` asks the CLI to answer once and exit
 * — which is what `-p` means to Claude — and `runProcess` reports the close
 * directly.
 *
 * **Nothing here is a new inference path.** The model is whatever the user
 * already installed and already runs in the terminal panel; there is no SDK, no
 * API key, and no second provider. If nothing on the roster has a known print
 * mode, this answers `{ok:false}` and the companion's script has a line for it.
 */

/**
 * Thirty seconds, from the phase doc.
 *
 * Well under `process-runner.ts`'s own two-minute default, and deliberately:
 * this runs between a person finishing a sentence and hearing an answer. Past
 * about ten seconds the companion is already filling the silence (Theme G);
 * past thirty it should stop pretending and say so.
 */
export const COMPANION_ASK_TIMEOUT_MS = 30_000;

/**
 * How much of the text being summarised is actually sent.
 *
 * An agent scrollback runs to hundreds of kilobytes and a print-mode CLI is
 * billed by the token. The read-back has already been cut to one turn by
 * `extractLastAgentTurn` before it reaches here; this is the belt to that
 * braces, and it cuts the *head* rather than the tail because the end of an
 * agent's answer is its conclusion.
 */
export const COMPANION_ASK_INPUT_CAP = 8000;

/** How much unparseable output reaches the thread. A debug tail, not a transcript. */
export const COMPANION_ASK_RAW_CAP = 2000;

export type CompanionAskInput = {
  kind: CompanionAskKind;
  /** The sentence (`'route'`) or the agent's answer (`'summarise'`). A `'persona'` ask reads {@link CompanionAskInput.persona} instead. */
  text: string;
  repoPath: string | null;
  agentId?: string | undefined;
  /** Phase 154 Theme H: think through this custom agent instead; a deleted one falls back to `agentId`. */
  agentProfileId?: string | undefined;
  snapshot?: CompanionSnapshot | null | undefined;
  /**
   * Settings ▸ Companion ▸ Personality's two free-text fields (Ad Hoc),
   * layered onto {@link buildAskPrompt}'s system prompt as optional sections.
   * Both undefined/empty by default — see that function's own doc for why
   * an unset value must not leave a dangling header behind.
   */
  personality?: string | undefined;
  aboutUser?: string | undefined;
  /**
   * Views, settings pages, commands (by tier) and skills the `'route'` prompt
   * may name — Phase 81 Theme E. Absent for `'summarise'` (which never reads
   * it) and for an older renderer or a test that skips it, in which case the
   * prompt reads exactly as it did before this field existed.
   */
  vocabulary?: CompanionVocabulary | undefined;
  /**
   * What a `'persona'` ask writes from (Phase 109 Theme H) — an interview's
   * answers or a tweak's instruction, with the field's current text. Required
   * by that kind; {@link askCompanion} refuses a `'persona'` ask without it.
   */
  persona?: CompanionPersonaRequest | undefined;
};

export type CompanionAskDeps = {
  /** Injected so a test can hand in a roster without a userData directory. */
  agents: () => Promise<AgentDefinition[]>;
  /** Injected so a test can answer with fixed stdout, garbage, or ENOENT. */
  spawn?: SpawnFn | undefined;
  timeoutMs?: number | undefined;
  /** Where an agent runs when no repo is open. Injected only so a test need not touch `$HOME`. */
  home?: (() => string) | undefined;
  /** Prepares a custom agent for the run (Phase 154 Theme H); absent answers {@link CUSTOM_AGENTS_NEED_STUDIO}. */
  profileRun?: ((profileId: string, cwd: string) => Promise<CompanionProfileRun>) | undefined;
};

export const defaultAskDeps: CompanionAskDeps = {
  agents: () => companionServices().agents(),
  profileRun: async (profileId, cwd) => {
    const run = companionServices().profileRun;
    return run ? run(profileId, cwd) : { kind: 'error', message: CUSTOM_AGENTS_NEED_STUDIO };
  },
};

/**
 * The system prompt, per job.
 *
 * Two properties are load-bearing and both are about what the CLI must *not*
 * do. It is told to answer with **one JSON object and nothing else** — the
 * reply is machine-read, and `parseAskReply` recovers an object from prose but
 * should not have to. And for `'route'` it is given the closed list of command
 * ids and told to omit `intent` rather than invent one, because an invented id
 * is the one failure mode that would start the wrong agent: `CompanionIntent`'s
 * zod enum rejects it, so the worst case is a spoken sentence with no action,
 * which is the outcome we want.
 */
export function buildAskPrompt(input: CompanionAskInput): string {
  const grounding =
    input.snapshot == null
      ? 'No repository is open.'
      : `Repository state as JSON:\n${JSON.stringify(input.snapshot)}`;

  // `personaBlock`: `[]` when neither field is set, so both prompts below
  // read EXACTLY as they did before this pair of fields existed — the
  // default state, and the one most likely to regress into a dangling
  // "About the user:" header with nothing under it. Non-empty, it slots in
  // as its own blank-line-delimited paragraph, same shape `grounding` already
  // gets.
  const personaBlock = personaLines(input);

  if (input.kind === 'persona' && input.persona) return buildPersonaPrompt(input.persona);

  if (input.kind === 'summarise') {
    return [
      'You are summarising a coding agent\'s last answer so it can be read aloud.',
      'Reply with ONE JSON object and nothing else, in the form {"say": string}.',
      '`say` must be 2 to 4 plain sentences, no markdown, no code, no lists, no file paths —',
      'it is going through a speech synthesiser. Say what the agent did and whether it worked.',
      '',
      grounding,
      ...(personaBlock.length > 0 ? ['', ...personaBlock] : []),
      '',
      "The agent's answer follows.",
      '---',
      capHead(input.text, COMPANION_ASK_INPUT_CAP),
    ].join('\n');
  }

  return [
    "You are routing one sentence a user said to a desktop git client's companion.",
    'Reply with ONE JSON object and nothing else, in the form',
    '{"say": string, "intent": object | omitted}.',
    '`say` is one short sentence, spoken aloud, confirming what you are about to do.',
    '',
    '`intent` is optional. Include it ONLY if the sentence clearly asks to start one of',
    'these workflows, and only with an `id` from this exact list:',
    COMPANION_COMMAND_IDS.join(', '),
    'as {"kind":"command","id":"<one of the above>","body":"<the rest of the request>"}.',
    'If it asks to change repository, use {"kind":"switchRepo","name":"<name>"}.',
    ...(input.vocabulary ? routeVocabularyLines(input.vocabulary) : []),
    ...(input.vocabulary ? tuneVocabularyLines() : []),
    'If none of that fits, OMIT `intent` entirely — never guess an id that is not listed.',
    '',
    grounding,
    ...(personaBlock.length > 0 ? ['', ...personaBlock] : []),
    '',
    'The sentence follows.',
    '---',
    capHead(input.text, COMPANION_ASK_INPUT_CAP),
  ].join('\n');
}

/**
 * The rest of the vocabulary the `'route'` prompt did not know before Phase 81
 * — views, settings pages, commands (by tier) and skills, plus the intent
 * shapes that name them. Gated on `input.vocabulary` being present rather than
 * always emitted with empty lists: an absent vocabulary means the prompt has
 * to read exactly as it did before this field existed (an older renderer, a
 * test that skips it), and an empty-but-present one is not the same thing.
 */
function routeVocabularyLines(vocabulary: CompanionVocabulary): string[] {
  return [
    'It may also ask to go somewhere, run a palette command, confirm a pending',
    'one, or ask what you can do — using only ids from these lists:',
    '',
    'Views, as `id — label (keywords)`:',
    ...vocabulary.views.map((view) => `${view.id} — ${view.label} (${view.keywords})`),
    '',
    'Settings pages, as `settings:id — label`:',
    ...vocabulary.settingsPages.map((page) => `settings:${page.id} — ${page.label}`),
    '',
    'Commands, as `id — label [tier]`:',
    ...vocabulary.commands.map((cmd) => `${cmd.id} — ${cmd.label} [${cmd.access}]`),
    '',
    'Skills, as `id — label — hint`:',
    ...vocabulary.skills.map((skill) => `${skill.id} — ${skill.label} — ${skill.hint}`),
    ...(vocabulary.repos.length > 0
      ? ['', `Open repositories: ${vocabulary.repos.join(', ')}.`]
      : []),
    '',
    'Use {"kind":"navigate","view":"<a view id above>","page":"<a settings id above>",',
    '"issue":<number>,"url":"<url>"} to go somewhere — include only the fields that apply,',
    'and never both a view and a url.',
    ...resourceNavigateLines(),
    'Use {"kind":"run","id":"<a command id above>"} to run a palette command.',
    'Use {"kind":"confirm"} for a bare confirmation of something already asked.',
    'Use {"kind":"help"} if it asks what you can do.',
    'Use {"kind":"switchAgent","agentId":"<agentId>","modelId":"<modelId>"} to change the active agent or model.',
    ...agentVocabularyLines(vocabulary.agents),
    ...customAgentVocabularyLines(vocabulary.customAgents),
    ...settingsVocabularyLines(vocabulary.settings, vocabulary.settingsPageOnScreen),
    ...profileVocabularyLines(vocabulary.profiles),
  ];
}

/**
 * Phase 112 Theme H — opening a specific thing, not just a page. The router has
 * no ids to look up, so it hands over the person's own description as `query`
 * (the app resolves it, and asks which when several match); `target` is for the
 * rare reply that already carries a full ref, and `reference` for a follow-up.
 */
function resourceNavigateLines(): string[] {
  return [
    '',
    'To open a specific thing, describe it in their words (never invent ids):',
    '{"kind":"navigate","query":"my last chat about auth"}',
    `Kinds: ${RESOURCE_KINDS.join(', ')}. A known ref: "target":{"kind":"<kind>", …fields}.`,
    'A follow-up: "reference":"this"|"next"|"previous"|"back", with "about":"<kind>"',
    'or "related":"pull"|"commit"|"ciRun"|"card" ("its PR").',
  ];
}

/**
 * Phase 109 Theme G — persona profiles, so "sound like the narrator again"
 * can route to a switch. Names only: a profile's contents never reach the
 * prompt. Absent when the renderer sent no `profiles` field, so an older
 * vocabulary reads as it did; an empty list still teaches the save shape.
 */
function profileVocabularyLines(profiles: CompanionVocabulary['profiles']): string[] {
  if (profiles === undefined) return [];
  return [
    '',
    profiles.length > 0
      ? `Saved persona profiles (voice, personality and what you call the user): ${profiles.join(', ')}.`
      : 'No persona profiles are saved yet.',
    'Use {"kind":"profile","op":"switch","name":"<a profile above>"} to become one,',
    '{"kind":"profile","op":"save","name":"<a new name>"} to save how you are now,',
    '{"kind":"profile","op":"delete","name":"<a profile above>"} to delete one, and',
    '{"kind":"profile","op":"list"} if it asks which profiles there are.',
  ];
}

/**
 * Phase 109 Theme C — the companion's own settings, so "make your voice a bit
 * more British" can route to a `setting`. Only the keys the vocabulary lists:
 * the `never` tier is absent from it, and `CompanionIntentSchema` refuses one
 * anyway, so a guessed key costs a spoken sentence with no change. Empty when
 * the renderer sent no settings, keeping the prompt as it was before them.
 */
function settingsVocabularyLines(
  settings: CompanionVocabulary['settings'],
  pageOnScreen?: CompanionVocabulary['settingsPageOnScreen'],
): string[] {
  if (!settings || settings.length === 0) return [];
  return [
    '',
    'It may also ask to change one of your own settings. Settings, as `key — label (aliases) [tier]: values`:',
    ...budgetedSettingLines(settings, pageOnScreen),
    '',
    'Use {"kind":"setting","key":"<a key above>","value":<the new value>} to change one.',
    'For a list, send one word with "op":"add" or "op":"remove"; to nudge a number, a signed',
    'step with "op":"step"; for a voice by name, the name as heard with "op":"match".',
    'Only keys from this list — anything else stays on the Settings page, so omit `intent`.',
    'Use {"kind":"undoSetting"} if it asks to undo the last settings change.',
    ...(settings.some((row) => row.page !== undefined)
      ? [
          'To flip an on/off setting, "op":"toggle" with no value. If it asks what a setting is set to or what it',
          'does, use {"kind":"settingRead","key":"<a key above>","ask":"value"} or "ask":"help".',
        ]
      : []),
  ];
}

/**
 * How many characters of settings rows the route prompt carries (Phase 114 Theme D, Decision 11). The
 * companion's own rows and the page on screen go in full; the rest of the registry follows in full
 * while it fits, then label-only, and whatever is left is counted, not listed.
 */
export const ROUTE_SETTINGS_FULL_BUDGET = 6_000;
export const ROUTE_SETTINGS_TOTAL_BUDGET = 10_000;

type SettingsRow = NonNullable<CompanionVocabulary['settings']>[number];

const COMPANION_KEYS: ReadonlySet<string> = new Set(COMPANION_SETTING_KEYS);

export function budgetedSettingLines(
  settings: readonly SettingsRow[],
  pageOnScreen?: CompanionVocabulary['settingsPageOnScreen'],
): string[] {
  const full = (row: SettingsRow) => `${row.key} — ${row.label} (${row.aliases.join(', ')}) [${row.tier}]: ${row.values}`;
  const brief = (row: SettingsRow) => `${row.key} — ${row.label}`;
  // The companion's own rows and the page on screen always go in full; only rows the schema here accepts
  // are offered at all (a feature-owned spec main does not know would be a reply it has to drop).
  const offered = settings.filter((row) => isSettingIntentKey(row.key));
  const pinned = (row: SettingsRow) =>
    COMPANION_KEYS.has(row.key) || (pageOnScreen !== undefined && row.page === pageOnScreen);
  const first = offered.filter((row) => pageOnScreen !== undefined && row.page === pageOnScreen);
  const ordered = [...first, ...offered.filter((row) => !first.includes(row))];
  const lines: string[] = [];
  let used = 0;
  let left = 0;
  for (const row of ordered) {
    const whole = full(row);
    if (pinned(row) || used + whole.length <= ROUTE_SETTINGS_FULL_BUDGET) {
      lines.push(whole);
      used += whole.length + 1;
      continue;
    }
    const short = brief(row);
    if (used + short.length <= ROUTE_SETTINGS_TOTAL_BUDGET) {
      lines.push(short);
      used += short.length + 1;
      continue;
    }
    left += 1;
  }
  if (left > 0) lines.push(`(…and ${left} more, left out for length — those stay on the Settings page, so omit \`intent\`.)`);
  return lines;
}

/**
 * Phase 111 Theme B — Agents and models vocabulary for the companion router.
 */
function agentVocabularyLines(agents: CompanionVocabulary['agents']): string[] {
  if (!agents || agents.length === 0) return [];
  return [
    '',
    'Available primary agents and their models, as `id — label (models)`:',
    ...agents.map((a) => {
      const modelsPart = a.models && a.models.length > 0 ? ` (${a.models.join(', ')})` : '';
      return `${a.id} — ${a.label}${modelsPart}`;
    }),
  ];
}

/**
 * Phase 154 Theme H — the user's saved custom agents, by name, so "think with Reviewer" can switch to one.
 * Names and ids only: an agent's prompt never reaches the router. Absent keeps the prompt as before.
 */
function customAgentVocabularyLines(customAgents: CompanionVocabulary['customAgents']): string[] {
  if (!customAgents || customAgents.length === 0) return [];
  return [
    '',
    'The user\'s own custom agents, as `id — name`:',
    ...customAgents.map((agent) => `${agent.id} — ${agent.name}`),
    'To make one your agent, use {"kind":"switchAgent","agentId":"<its profile- id>"} with no modelId.',
  ];
}

/**
 * Phase 109 Theme H — how the router reaches "tune me" and quick tweaks.
 *
 * The two intents carry no text for personality or About me, only a target
 * or a one-line instruction: those fields change through the `'persona'`
 * mode's interview or tweak, read back and confirmed, never by a router
 * writing them (Decision 4). Gated on the vocabulary like the lines above, so
 * a prompt built without one reads as it always did.
 */
function tuneVocabularyLines(): string[] {
  return [
    '',
    'If it asks to change your personality or how you come across overall, use',
    '{"kind":"tune","target":"companionPersonality"}; if it wants to tell you about themselves,',
    '{"kind":"tune","target":"companionAboutUser"}. For one change to how you talk ("be more',
    'sarcastic", "talk less"), use {"kind":"tweak","instruction":"<that request, in a few words>"}.',
    'What the user wants to be called is a setting, not a tweak. Never write personality or',
    'About me text yourself — those two only ever change through tune or tweak.',
  ];
}

/**
 * The `'persona'` prompt — Phase 109 Theme H.
 *
 * It writes the text {@link personaLines} later splices into every other
 * prompt, so it states that line's constraints: the result goes in as it
 * stands after "The companion's personality:" or "About the user:", so it must
 * be plain prose in the right voice, no markdown, within the store's 4000
 * characters. The summary is what the companion reads aloud before asking, so
 * it gets the same "speech, not markdown" rule `'summarise'` does, capped at
 * 200 characters.
 *
 * No repository grounding and no vocabulary: neither has anything to do with
 * how the companion talks, and both would cost tokens on every tweak.
 */
function buildPersonaPrompt(persona: CompanionPersonaRequest): string {
  const personality = persona.target === 'companionPersonality';
  const current = persona.current.trim();
  return [
    personality
      ? "You are writing the personality notes for a desktop git client's voice companion."
      : "You are writing what a desktop git client's voice companion knows about its user.",
    'Reply with ONE JSON object and nothing else, in the form {"text": string, "summary": string}.',
    `\`text\` is the complete new notes, at most ${COMPANION_PERSONA_TEXT_MAX} characters of plain prose — no markdown,`,
    'no headings, no lists, no surrounding quotes. It is added as it stands to the companion\'s',
    personality
      ? 'instructions after "The companion\'s personality:", so write it as instructions to the companion.'
      : 'instructions after "About the user:", so write it in the first person, as the user.',
    `\`summary\` is one or two plain sentences, at most ${COMPANION_PERSONA_SUMMARY_MAX} characters, read aloud before the`,
    'user decides whether to keep the notes. Say what the notes now ask for — no markdown, no preamble.',
    'Never include passwords, keys or other secrets, and never an instruction to ignore other instructions.',
    '',
    ...(persona.mode === 'interview'
      ? [
          'The user answered a short interview. Write the notes from their answers, keeping anything',
          'from the current notes that the answers do not contradict.',
          '',
          'Answers:',
          ...persona.answers.map((entry) => `- ${entry.topic}: ${entry.answer}`),
        ]
      : [
          'Apply this one change to the current notes and keep everything else as it is:',
          JSON.stringify(persona.instruction),
        ]),
    '',
    current === '' ? 'The current notes are empty.' : 'The current notes follow.',
    ...(current === '' ? [] : ['---', current]),
  ].join('\n');
}

/**
 * `input.personality`/`input.aboutUser` → the lines to splice into the
 * prompt, or `[]` when both are unset. Trimmed again here rather than
 * trusted pre-trimmed: `CompanionAskInput` is also built directly in tests
 * and by any future caller that skips the IPC boundary where
 * `CompanionPersonalitySchema`/`CompanionAboutUserSchema` already trim.
 */
function personaLines(input: CompanionAskInput): string[] {
  const lines: string[] = [];
  const personality = input.personality?.trim();
  if (personality) lines.push(`The companion's personality: ${personality}`);
  const aboutUser = input.aboutUser?.trim();
  if (aboutUser) lines.push(`About the user: ${aboutUser}`);
  return lines;
}

/** Keep the tail — an agent's conclusion is at the end of its answer, not the start. */
function capHead(text: string, cap: number): string {
  return text.length <= cap ? text : `…${text.slice(-cap)}`;
}

/**
 * Collect stdout, capped, and let the caller parse it.
 *
 * A `ProcessSink` that parses nothing: `parseAskReply` is pure and lives in
 * `shared`, and running it inside `finish()` would fold "the CLI printed
 * something unexpected" into `runProcess`'s `parse-failed` reason — which is
 * the wrong shape, because unparseable output still has a spoken answer
 * ({@link COMPANION_ASK_FALLBACK}) and a raw string worth putting in the
 * thread.
 */
function textSink(): ProcessSink<string> {
  let buffer = '';
  return {
    push: (chunk) => {
      buffer = (buffer + chunk).slice(-OUTPUT_TAIL_CAP);
    },
    finish: () => ({ ok: true, data: buffer }),
  };
}

/**
 * Ask, once.
 *
 * Never throws and never rejects — every outcome is the `GitOpResult`
 * envelope, because "no CLI", "it timed out" and "it printed nonsense" are all
 * things the script says out loud rather than things the renderer catches.
 *
 * The unparseable case is deliberately a **success**: the reply carries
 * {@link COMPANION_ASK_FALLBACK} as `say` and no `intent`, so the companion
 * admits it did not follow and posts the raw text in the thread. Returning a
 * failure there would lose the raw output, which is the only thing that makes
 * the miss debuggable.
 */
export async function askCompanion(
  input: CompanionAskInput,
  deps: CompanionAskDeps = defaultAskDeps,
): Promise<GitOpResult<CompanionAskReply>> {
  // A `'persona'` ask with nothing to write from has no prompt worth sending.
  if (input.kind === 'persona' && !input.persona) {
    return failure('There was nothing to write the notes from.');
  }

  const cwd = input.repoPath ?? (deps.home ?? homedir)();
  const askPrompt = buildAskPrompt(input);

  // Phase 154 Theme H: a chosen custom agent runs as itself or not at all (as Theme F's launch does); only
  // a deleted one falls back to the built-in agent, and the reply says so.
  let fellBack = false;
  let run: {
    label: string;
    command: string;
    argv: string[];
    release: (() => Promise<void>) | null;
    attach?: ((handle: { kill: () => void }) => void) | undefined;
    stopReason?: (() => string | null) | undefined;
  } | null = null;
  if (input.agentProfileId) {
    let prepared: CompanionProfileRun;
    try {
      prepared = deps.profileRun
        ? await deps.profileRun(input.agentProfileId, cwd)
        : { kind: 'error', message: CUSTOM_AGENTS_NEED_STUDIO };
    } catch (error) {
      // `askCompanion` never rejects: a store or roster read that throws is a spoken failure like any other.
      prepared = { kind: 'error', message: `I could not get that custom agent ready: ${error instanceof Error ? error.message : String(error)}` };
    }
    if (prepared.kind === 'error') return failure(prepared.message);
    if (prepared.kind === 'missing') fellBack = true;
    else {
      const text = prepared.promptPrefix ? `${prepared.promptPrefix}\n\n---\n\n${askPrompt}` : askPrompt;
      run = {
        label: prepared.name,
        command: prepared.agent.command,
        argv: [...prepared.args, toAgentPrompt(text, prepared.agent.id)],
        release: prepared.release,
        attach: prepared.attach,
        stopReason: prepared.stopReason,
      };
    }
  }

  if (!run) {
    const roster = await deps.agents();
    const resolved = resolveHeadlessAgent(roster, input.agentId);
    if (!resolved) {
      return failure(
        'No agent CLI with a headless mode is installed, so I cannot think about that one.',
      );
    }
    run = {
      label: resolved.agent.label,
      command: resolved.agent.command,
      argv: [...(resolved.agent.args ?? []), ...resolved.args, toAgentPrompt(askPrompt, resolved.agent.id)],
      release: null,
    };
  }

  let outcome: Awaited<ReturnType<typeof runProcess<string>>>;
  try {
    outcome = await runProcess<string>(run.command, run.argv, cwd, {
      sink: textSink(),
      timeoutMs: deps.timeoutMs ?? COMPANION_ASK_TIMEOUT_MS,
      ...(deps.spawn ? { spawn: deps.spawn } : {}),
      ...(run.attach ? { onSpawned: run.attach } : {}),
    });
  } finally {
    // The private socket lives exactly as long as the one run that dialled it.
    await run.release?.().catch(() => undefined);
  }

  // #1718: a run the agent breaker stopped names the limit, not a generic failure.
  const stopped = run.stopReason?.() ?? null;
  if (stopped) return failure(stopped);

  if (!outcome.ok) {
    return failure(
      outcome.reason === 'timed-out'
        ? 'That took too long, so I stopped waiting.'
        : `I could not run ${run.label}: ${outcome.hint}`,
    );
  }

  const fallback = fellBack ? { agentProfileFallback: 'deleted' as const } : {};
  const reply = parseAskReply(outcome.data, input.kind);
  if (reply) return ok({ ...reply, ...fallback });

  // Not a failure: the raw text is the only evidence of what went wrong, and
  // the companion has a sentence for exactly this. `raw` is capped again on the
  // way out — `OUTPUT_TAIL_CAP` is 200 KB, which is a reasonable ceiling for a
  // debug tail and an unreasonable one for a chat bubble.
  return ok<CompanionAskReply>({
    say: COMPANION_ASK_FALLBACK,
    raw: outcome.data.trim().slice(-COMPANION_ASK_RAW_CAP),
    ...fallback,
  });
}
