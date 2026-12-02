import { useEffect } from 'react';

import {
  COMMANDS,
  COMPANION_MCP_CONFIRM_MS,
  COMPANION_MCP_DIRECT_REPLY_MS,
  COMPANION_SETTING_KEYS,
  describeCompanionProfiles,
  failure,
  isCompanionLocalVoiceId,
  ok,
  summarizeCompanionProfile,
  type CommandId,
  type CompanionProfile,
  type CompanionProfileOpOutput,
  type CompanionSettingKey,
  type CompanionSettingsSetOutput,
  type CompanionUiAction,
  type CompanionUiReplyResult,
  type CompanionUiRequest,
  type PanelWindowRole,
  type WindowRole,
} from '@midnite/studio-shared';

import { bridge } from '@midnite/studio-frame';
import { useCompanionStore } from './companion-store';
import { useToastStore } from '@midnite/studio-frame';
import { useUiStore } from './ext';
import { getCompanionHost } from './host';
import { runCommand } from './command-runtime';
import { resolveNavigation, settingsPageLabel, type NavigationState } from './navigate';
import { askToConfirmMcpProfile, askToConfirmMcpSetting } from './mcp-setting-confirm';
import {
  deleteCompanionProfile,
  previewDeleteCompanionProfile,
  previewSaveCompanionProfile,
  saveCompanionProfile,
  switchCompanionProfile,
  type CompanionProfileRefused,
} from './profiles';
import {
  applyCompanionSetting,
  previewCompanionSetting,
  readCompanionSetting,
  type CompanionSettingApplied,
  type CompanionSettingRefused,
} from './settings-apply';
import { announceCompanionProfileSwitch, announceCompanionSettingChange } from './settings-announce';
import { inSettingOrder, revealSettingChange } from './settings-reveal';
import { loadCompanionVoices } from './speaker';
import { buildAgentStateReply, buildModelsListReply, resolveAgentSet } from './agent-switch';
import { buildAppSettingsListReply, resolveAppSettingApply } from './app-settings-requests';
import { revealResource } from './reveal/reveal';
import { lastRevealed } from './reveal/reveal-history';
import { findResources } from './reveal/resolve';

/**
 * The main window's side of the ui.* MCP tools (Phase 81 Theme F) — the
 * renderer half of `main/companion/ui-bridge.ts`'s request/reply.
 *
 * `useCompanionUiRequests()` is mounted unconditionally from `app.tsx`; the
 * `windowRole === 'main'` check lives *inside* it, not at the call site —
 * `ui-bridge.ts` only ever targets `getMainWindow()`, so a popout's own copy
 * of this hook would never receive a request anyway, but the guardrail ("every
 * action executes in the main window") is enforced here too rather than
 * trusted to main alone.
 *
 * Every request runs through the SAME `resolveNavigation`/`runCommand` path
 * Themes B and C wired for the companion's own spoken sentences — an agent
 * gets no wider a door than a person talking to the companion, and a
 * `confirm`-tier command, a `never`-tier command, and a locked screen are
 * refused here for the identical reason they are refused there. The one
 * difference is that a steer is never silent even when nobody is looking at
 * the companion panel: every successful action posts a toast, and — only
 * when `companionEnabled` — a line in the companion's own transcript, so a
 * later "what did that agent just do" has an answer in two places.
 */
export function useCompanionUiRequests(): void {
  useEffect(() => {
    if ((bridge()?.windowRole ?? 'main') !== 'main') return undefined;

    const unsubscribe = bridge()?.companion.onUiRequest((req: CompanionUiRequest) => {
      void handleUiRequest(req);
    });
    return () => unsubscribe?.();
  }, []);
}

async function handleUiRequest(req: CompanionUiRequest): Promise<void> {
  const result = await resolveUiAction(req.action);
  bridge()?.companion.uiReply({ id: req.id, result });
}

/** Exported for `ui-requests.test.ts` — resolves one action without the request/reply envelope around it, since a test asserts on the outcome, not the wire shape. */
export async function resolveUiAction(action: CompanionUiAction): Promise<CompanionUiReplyResult> {
  if (action.kind === 'state') return ok(await buildStateReply());

  // Phase 109 Theme D's three arms answer before the lock check below: the
  // reads answer while locked, as `state` does, and the setter refuses a
  // locked write itself — as a `refused` status an agent can read, rather
  // than a bare failure.
  if (action.kind === 'settingsState') return ok(buildSettingsStateReply());
  if (action.kind === 'voices') return ok(await buildVoicesReply());
  if (action.kind === 'setting') return ok(await resolveSettingAction(action));
  // Phase 109 Theme G's four arms, on the same footing: the list answers while
  // locked, and `profiles.ts` refuses a locked write as a status.
  if (action.kind === 'profileList') return ok(buildProfileListReply());
  if (action.kind === 'profileSave') return ok(await resolveProfileSave(action.name));
  if (action.kind === 'profileSwitch') return ok(resolveProfileSwitch(action.name));
  if (action.kind === 'profileDelete') return ok(await resolveProfileDelete(action.name));
  // Phase 111 Theme E: the reads answer while locked; the write refuses a locked screen as a status.
  if (action.kind === 'agentState') return ok({ did: 'agentState', ...(await buildAgentStateReply()) });
  if (action.kind === 'modelsList') return ok({ did: 'modelsList', ...(await buildModelsListReply(action)) });
  if (action.kind === 'agentSet') return ok(await resolveAgentSetAction(action));
  // Phase 114 Theme E: the `settings_*` tools. The list answers while locked; the setter refuses a
  // locked write itself, as a status. A companion key goes through the `setting` arm's own path.
  if (action.kind === 'settingsList') return ok(buildAppSettingsListReply(action));
  if (action.kind === 'settingApply') {
    return ok(await resolveAppSettingApply(action, { companionSetting: resolveCompanionSettingReply }));
  }

  // Both write actions share the lock check — a misheard sentence and an
  // unattended agent are the identical hazard while the screen is locked.
  if (useUiStore.getState().screensaverLocked) {
    return failure('The screen is locked — unlock it first.');
  }

  if (action.kind === 'reveal') return resolveRevealAction(action);
  if (action.kind === 'find') return resolveFindAction(action);

  return action.kind === 'navigate' ? resolveNavigateAction(action) : resolveCommandAction(action);
}

// --- find (Phase 112 Theme G) -----------------------------------------------

/**
 * An agent's `find` runs the resolver and answers with titles and ids only —
 * `ResourceMatch.score` stays here, and a source's matching-only text (a chat
 * preview, a note body) was never a field to begin with. A find only reads,
 * so it posts no toast; it still sits behind the lock check above, because it
 * enumerates the user's work.
 */
async function resolveFindAction(action: Extract<CompanionUiAction, { kind: 'find' }>): Promise<CompanionUiReplyResult> {
  const matches = await findResources(action.query, {
    ...(action.kinds ? { kinds: action.kinds } : {}),
    ...(action.limit !== undefined ? { limit: action.limit } : {}),
  });
  return ok({
    did: 'found',
    matches: matches.map(({ ref, title, detail }) => ({ ref, title, ...(detail === undefined ? {} : { detail }) })),
  });
}

// --- reveal (Phase 112 Theme B) ---------------------------------------------

/**
 * An agent's `reveal` runs the same `revealResource` engine a spoken "open
 * that commit" does, with `caller: 'mcp'` — and, like every steer, is never
 * silent: a landed reveal posts the "Agent: opened …" toast.
 */
async function resolveRevealAction(action: Extract<CompanionUiAction, { kind: 'reveal' }>): Promise<CompanionUiReplyResult> {
  const outcome = await revealResource(action.ref, { caller: 'mcp' });
  if (!outcome.ok) return failure(outcome.say);
  announce(`Agent: opened ${outcome.label}.`, `An agent opened ${outcome.label}.`);
  return ok({
    did: 'revealed',
    ref: action.ref,
    label: outcome.label,
    focusedWindow: outcome.did === 'focused-window',
  });
}

// --- ui.state ----------------------------------------------------------------

const PANEL_ROLES: readonly PanelWindowRole[] = [
  'terminal',
  'repos',
  'fab',
  'companion',
  'browser',
  'apps-spotify',
  'apps-google-calendar',
  'apps-youtube',
  'game',
];

async function buildStateReply(): Promise<Extract<CompanionUiReplyResult, { ok: true }>['value']> {
  const ui = useUiStore.getState();
  const panelDetached: Record<PanelWindowRole, boolean> = {
    terminal: ui.terminalDetached,
    repos: ui.reposDetached,
    fab: ui.fabDetached,
    companion: ui.companionDetached,
    browser: ui.browserDetached,
    // The apps-rail roles track detached-ness as an array (`detachedWebApps`,
    // Theme D), mirroring `detachedPages` — see its own doc.
    'apps-spotify': ui.detachedWebApps.includes('spotify'),
    'apps-google-calendar': ui.detachedWebApps.includes('google-calendar'),
    'apps-youtube': ui.detachedWebApps.includes('youtube'),
    // A popped-out game (Phase 107 Theme B) — tracked by the Games tab's run store.
    game: getCompanionHost().gamePopped(),
  };
  const detached: WindowRole[] = [
    ...ui.detachedPages,
    ...PANEL_ROLES.filter((role) => panelDetached[role]),
  ];

  return {
    did: 'state',
    activeView: ui.activeView,
    settingsPage: ui.activeView === 'settings' ? ui.settingsPage : null,
    detached,
    repoPath: await selectedRepoPath(),
    locked: ui.screensaverLocked,
    lastRevealed: lastRevealed(),
  };
}

async function selectedRepoPath(): Promise<string | null> {
  const api = bridge();
  const selected = useUiStore.getState().selectedRepoId;
  if (!selected || !api) return null;
  const repos = await api.repos.list();
  const repo = repos.find((entry) => entry.id === selected);
  if (!repo) return null;
  const main = repo.worktrees.find((worktree) => worktree.isMain);
  return main?.path ?? repo.path;
}

// --- ui.navigate ---------------------------------------------------------------

function resolveNavigateAction(
  action: Extract<CompanionUiAction, { kind: 'navigate' }>,
): CompanionUiReplyResult {
  const ui = useUiStore.getState();
  const state: NavigationState = {
    windowRole: 'main',
    detachedPages: ui.detachedPages,
    panelDetached: {
      terminal: ui.terminalDetached,
      repos: ui.reposDetached,
      fab: ui.fabDetached,
      companion: ui.companionDetached,
      browser: ui.browserDetached,
      // See `navigate.ts`'s identical note.
      'apps-spotify': ui.detachedWebApps.includes('spotify'),
      'apps-google-calendar': ui.detachedWebApps.includes('google-calendar'),
      'apps-youtube': ui.detachedWebApps.includes('youtube'),
      // A popped-out game (Phase 107 Theme B) — tracked by the Games tab's run store.
      game: getCompanionHost().gamePopped(),
    },
    locked: ui.screensaverLocked,
    repoId: ui.selectedRepoId,
  };

  const plan = resolveNavigation(
    {
      kind: 'navigate',
      view: action.view,
      ...(action.page === undefined ? {} : { page: action.page }),
      ...(action.issue === undefined ? {} : { issue: action.issue }),
    },
    state,
  );

  switch (plan.kind) {
    case 'refused':
      return failure(
        plan.reason === 'locked'
          ? 'The screen is locked — unlock it first.'
          : plan.reason === 'unknown-issue-repo'
            ? 'No repository is open to find that issue in.'
            : "That isn't a place I can go.",
      );

    // `resolveNavigation` only returns `relay` for a non-main window — this
    // hook never runs in one (the guardrail above), so this is unreachable
    // in practice; answered rather than left to throw regardless.
    case 'relay':
      return failure('This window cannot navigate.');

    // `ui.navigate`'s own input has no `url` field — `resolveNavigation`
    // never produces this plan from an action built here.
    case 'url':
      return failure('A URL is not a navigable view.');

    case 'focus-window': {
      bridge()?.window.focusRole({ role: plan.role });
      announce(`Agent: focused ${plan.title}.`, `An agent brought the ${plan.title} forward.`);
      return ok({ did: 'focused-window', view: action.view });
    }

    case 'view': {
      useUiStore.getState().setActiveView(plan.view);

      // Same guardrail Theme B's spoken path takes: an unsaved editor buffer
      // defers the whole action behind the save/discard dialog, and this
      // path touches nothing further either — the companion never answers a
      // dialog, and neither does an agent steering through it.
      if (getCompanionHost().hasUnsavedFileNav()) {
        return failure("There's an unsaved file — resolve that dialog first.");
      }

      if (plan.page !== undefined) useUiStore.getState().setSettingsPage(plan.page);
      if (plan.issue !== undefined && state.repoId !== null) {
        getCompanionHost().openIssue({ repoId: state.repoId, number: plan.issue });
      }

      // Announced unconditionally — unlike the companion's own spoken
      // "you're already on the {view}" (Theme B), a steer is never silent
      // even when the view did not change: the tool call still happened,
      // and the agent (and the toast) both need to know it landed rather
      // than being refused.
      const label = plan.page !== undefined ? settingsPageLabel(plan.page) : getCompanionHost().catalog.viewLabels[plan.view];
      announce(`Agent: opened ${label}.`, `An agent opened the ${label}.`);
      return ok({ did: 'navigated', view: action.view });
    }
  }
}

// --- ui.command ------------------------------------------------------------

const COMMAND_LABEL: Record<CommandId, string> = Object.fromEntries(
  COMMANDS.map((command) => [command.id, command.label]),
) as Record<CommandId, string>;

/** `ui.command`'s own refusal for anything that is not `direct` tier — the exact sentence `handoff.ts`'s `run` arm speaks for the identical reason. */
const NEEDS_THE_USER_MESSAGE = 'needs the user — ask them to run it from the palette';

function resolveCommandAction(action: Extract<CompanionUiAction, { kind: 'command' }>): CompanionUiReplyResult {
  const id = action.id as CommandId;
  if (getCompanionHost().catalog.commandAccess[id] !== 'direct') return failure(NEEDS_THE_USER_MESSAGE);

  const result = runCommand(id);
  if (!result.ok) return failure(result.message);

  const label = COMMAND_LABEL[id] ?? id;
  announce(`Agent: ran ${label}.`, `An agent ran ${label}.`);
  return ok({ did: 'ran', label });
}

// --- companion_settings_* and companion_voices_list (Phase 109 Theme D) ----------

type SettingReply = Extract<CompanionUiReplyResult, { ok: true }>['value'];

function buildSettingsStateReply(): SettingReply {
  const ui = useUiStore.getState();
  const values = Object.fromEntries(
    COMPANION_SETTING_KEYS.map((key) => [key, readCompanionSetting(ui, key)]),
  ) as Record<CompanionSettingKey, unknown>;
  return { did: 'settingsState', values, locked: ui.screensaverLocked };
}

async function buildVoicesReply(): Promise<SettingReply> {
  const voices = await loadCompanionVoices();
  const { companionVoices } = useUiStore.getState();
  return {
    did: 'voices',
    system: voices.map((voice) => ({
      voiceURI: voice.voiceURI,
      name: voice.name,
      lang: voice.lang,
      default: voice.default,
    })),
    selected: {
      local: isCompanionLocalVoiceId(companionVoices.local) ? companionVoices.local : null,
      system: companionVoices.system,
    },
  };
}

function settingAnswer(
  status: CompanionSettingsSetOutput['status'],
  result: CompanionSettingApplied | CompanionSettingRefused,
): Extract<SettingReply, { did: 'setting' }> {
  if (!result.ok) {
    return { did: 'setting', status: 'refused', key: result.key, reason: result.reason, message: result.message };
  }
  return { did: 'setting', status, key: result.key, previous: result.previous, next: result.next };
}

/** Left out of the direct-tier deadline: the time the reply itself takes to reach main. */
const MCP_REPLY_MARGIN_MS = 500;

/**
 * `companion_settings_set` — B's setter with `source: 'mcp'`, which enforces
 * the tier itself. A `direct` change applies at once. A `confirm` one comes
 * back refused for want of a yes; it is previewed as if confirmed first, so a
 * change the guards or the value schema would refuse anyway is refused without
 * asking anyone, and then the user is asked (Decision 3). Only an approval
 * inside the deadline writes it.
 */
async function resolveSettingAction(action: Extract<CompanionUiAction, { kind: 'setting' }>): Promise<SettingReply> {
  return resolveCompanionSettingReply(action);
}

async function resolveCompanionSettingReply(
  action: Extract<CompanionUiAction, { kind: 'setting' }>,
): Promise<Extract<SettingReply, { did: 'setting' }>> {
  const change = { key: action.key, value: action.value };
  // Phase 114 Theme C: show the control before it flips, but only where `ui.navigate` could (main sends
  // `reveal` from `allowUi`; absent reads as off). Never a gate: a refusal, an unchanged value or a
  // failed reveal falls straight through to the same apply. An unconfirmed confirm-tier change is
  // refused by the preview, so it is not shown before the user has been asked.
  const quietly = action.reveal !== true;
  // Main stops waiting `COMPANION_MCP_DIRECT_REPLY_MS` after it sent the request, and tells the agent the
  // call failed. Waiting for a turn and a reveal must not push the write past that, or it would land
  // after the agent was told it did not: so the deadline is read before the reveal and again before the write.
  const replyBy = Date.now() + COMPANION_MCP_DIRECT_REPLY_MS - MCP_REPLY_MARGIN_MS;
  const first = await inSettingOrder(async () => {
    if (Date.now() > replyBy) return null;
    await revealSettingChange(change, 'mcp', quietly);
    return Date.now() > replyBy ? null : applyCompanionSetting(change, 'mcp');
  });
  if (first === null) return { did: 'setting', status: 'timeout', key: action.key };
  if (first.ok) {
    // Not awaited: the agent's reply must not wait for a sentence to be spoken.
    void announceCompanionSettingChange(first, 'mcp');
    return settingAnswer('applied', first);
  }
  if (first.reason !== 'confirm') return settingAnswer('refused', first);

  const preview = previewCompanionSetting({ ...change, confirmed: true }, 'mcp');
  if (!preview.ok) return settingAnswer('refused', preview);
  // Already set that way: nothing to ask about, and nothing is written.
  if (JSON.stringify(preview.previous) === JSON.stringify(preview.next)) return settingAnswer('applied', preview);

  const deadline = Date.now() + COMPANION_MCP_CONFIRM_MS;
  const answer = await askToConfirmMcpSetting({
    key: preview.key,
    previous: preview.previous,
    next: preview.next,
    deadline,
  });
  if (answer !== 'approved') return { did: 'setting', status: answer, key: action.key };

  // Checked again, not trusted from the preview: the screen may have locked,
  // or the value moved, while the question was open. The yes is shown now, and the reveal can take
  // a few seconds, so the deadline is read again after it: nothing applies past it.
  const applied = await inSettingOrder(async () => {
    await revealSettingChange({ ...change, confirmed: true }, 'mcp', quietly);
    return Date.now() > deadline ? null : applyCompanionSetting({ ...change, confirmed: true }, 'mcp');
  });
  if (applied === null) return { did: 'setting', status: 'timeout', key: action.key };
  if (!applied.ok) return settingAnswer('refused', applied);
  void announceCompanionSettingChange(applied, 'mcp');
  return settingAnswer('approved', applied);
}

// --- companion_profile_* (Phase 109 Theme G) -------------------------------------

type ProfileOp = 'profileSave' | 'profileSwitch' | 'profileDelete';

function buildProfileListReply(): SettingReply {
  const ui = useUiStore.getState();
  return {
    did: 'profileList',
    ...describeCompanionProfiles(ui.companionProfiles, ui.companionActiveProfile, ui, ui.screensaverLocked),
  };
}

/** A profile as it stands now — active and modified read after the write. */
function profileSummary(profile: CompanionProfile): CompanionProfileOpOutput['profile'] {
  const ui = useUiStore.getState();
  return summarizeCompanionProfile(profile, ui.companionActiveProfile, ui);
}

function profileRefused(did: ProfileOp, name: string, refusal: CompanionProfileRefused): SettingReply {
  // `confirm` never reaches an agent — the app asks instead — and `guard`
  // covers what the setter refused inside a switch.
  const reason = refusal.reason === 'confirm' ? 'invalid' : refusal.reason;
  return { did, status: 'refused', name, reason, message: refusal.message };
}

/**
 * `companion_profile_save` — a new name saves at once; a taken one asks the
 * user first (Theme G), like a confirm-tier `companion_settings_set`, and
 * only an approval inside the deadline saves over it.
 */
async function resolveProfileSave(name: string): Promise<SettingReply> {
  const preview = previewSaveCompanionProfile(name);
  if (!preview.ok) return profileRefused('profileSave', name, preview);

  let status: 'applied' | 'approved' = 'applied';
  if (preview.existing !== null) {
    const answer = await askToConfirmMcpProfile({
      op: 'overwrite',
      name: preview.existing.name,
      deadline: Date.now() + COMPANION_MCP_CONFIRM_MS,
    });
    if (answer !== 'approved') return { did: 'profileSave', status: answer, name: preview.existing.name };
    status = 'approved';
  }

  // Checked again, not trusted from the preview: the screen may have locked
  // while the question was open.
  const saved = saveCompanionProfile(name, { overwrite: status === 'approved' });
  if (!saved.ok) return profileRefused('profileSave', name, saved);
  if (saved.op !== 'save') return profileRefused('profileSave', name, { ok: false, reason: 'invalid', message: 'Not saved.' });
  announce(
    `Your agent saved the companion profile ${saved.profile.name}.`,
    `Your agent saved how I am now as the ${saved.profile.name} profile.`,
  );
  return {
    did: 'profileSave',
    status,
    name: saved.profile.name,
    overwritten: saved.overwritten,
    profile: profileSummary(saved.profile),
  };
}

/** `companion_profile_switch` — direct, one undoable change, read back in the new voice. */
function resolveProfileSwitch(name: string): SettingReply {
  const result = switchCompanionProfile(name, 'mcp');
  if (!result.ok) return profileRefused('profileSwitch', name, result);
  if (result.op !== 'switch') return profileRefused('profileSwitch', name, { ok: false, reason: 'invalid', message: 'Not switched.' });
  // Not awaited: the agent's reply must not wait for a sentence to be spoken.
  void announceCompanionProfileSwitch(result, 'mcp');
  return { did: 'profileSwitch', status: 'applied', name: result.profile.name, profile: profileSummary(result.profile) };
}

/** `companion_profile_delete` — always asks; only an approval inside the deadline deletes. */
async function resolveProfileDelete(name: string): Promise<SettingReply> {
  const preview = previewDeleteCompanionProfile(name);
  if (!preview.ok) return profileRefused('profileDelete', name, preview);
  const found = preview.profile;
  const summary = profileSummary(found);

  const answer = await askToConfirmMcpProfile({
    op: 'delete',
    name: found.name,
    deadline: Date.now() + COMPANION_MCP_CONFIRM_MS,
  });
  if (answer !== 'approved') return { did: 'profileDelete', status: answer, name: found.name };

  const deleted = deleteCompanionProfile(found.id);
  if (!deleted.ok) return profileRefused('profileDelete', name, deleted);
  announce(`Your agent deleted the companion profile ${found.name}.`, `Your agent deleted the ${found.name} profile.`);
  return { did: 'profileDelete', status: 'approved', name: found.name, profile: summary };
}

// --- companion_agent_set (Phase 111 Theme E) --------------------------------------

async function resolveAgentSetAction(action: Extract<CompanionUiAction, { kind: 'agentSet' }>): Promise<SettingReply> {
  const answer = await resolveAgentSet(action);
  if (answer.status === 'applied' && answer.next) {
    const model = answer.next.modelId ? ` (${answer.next.modelId})` : '';
    announce(
      `Agent: switched primary agent to ${answer.next.agentId}${model}.`,
      `Your agent switched the primary agent to ${answer.next.agentId}${model}.`,
    );
  }
  return { did: 'agentSet', ...answer };
}

// --- making a steer visible --------------------------------------------------

/** A steer is never silent (Theme F's own rule): always a toast, and a companion turn only when there is a companion to read it. */
function announce(toastMessage: string, companionText: string): void {
  useToastStore.getState().addToast({ message: toastMessage, status: 'info' });
  if (useUiStore.getState().companionEnabled) {
    useCompanionStore.getState().addTurn({ role: 'companion', text: companionText, spoken: false });
  }
}
