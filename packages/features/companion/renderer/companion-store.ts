import {
  COMPANION_TRANSCRIPT_CAP,
  transition,
  type CommandId,
  type CompanionEvent,
  type CompanionPhraseKind,
  type CompanionSettingKey,
  type CompanionState,
  type CompanionTurn,
  type ResourceRef,
} from '@midnite/studio-shared';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { adoptRenamedPersistKey } from '@midnite/studio-frame';

/**
 * The companion's runtime state (Phase 79 Theme A).
 *
 * Deliberately **not** in `ui-store.ts`. The five *settings* do live there
 * beside every other preference (and are covered by Phase 63's orphan-key
 * partition); what lives here is the volatile half — a state machine value, a
 * capped transcript, the picker's no-repeat memory, and which agent session a
 * hand-off is waiting on. Only the transcript persists.
 *
 * `state` is advanced exclusively through `send`, which delegates to `shared`'s
 * total `transition` table. There is no setter that assigns a state directly,
 * and that is the point: an illegal event is a no-op rather than a throw, so
 * no caller needs a try/catch and no late timer can put the machine somewhere
 * the table does not allow.
 */

/** Which agent session a live hand-off is waiting on, and what it was asked. */
export type CompanionHandoff = {
  /** The terminal session id the companion started — Theme E resolves it through the skill hand-off. */
  sessionId: string;
  /** The command string typed into that session, for the "the last one is still running" reply. */
  command: string;
};

/**
 * A `confirm`-tier command waiting on a yes (Phase 81 Theme C).
 *
 * `id`/`label` are the vocabulary row's own — `label` is what gets spoken and
 * shown, `id` is what actually runs once confirmed. `at` is what the 60-second
 * expiry (`PENDING_ACTION_MEMORY_MS` in `handoff.ts`) is measured against.
 */
export type PendingAction =
  | PendingCommandAction
  | PendingExternalAction
  | PendingSettingAction
  | PendingOpenSettingsAction
  | PendingChoiceAction
  | PendingStatusReportAction;

/** A palette command waiting on a yes. `kind` is optional so the Phase 81 shape still reads as one. */
export type PendingCommandAction = {
  kind?: 'command';
  id: CommandId;
  label: string;
  at: number;
  onConfirm?: undefined;
};

/**
 * A yes for something other than a palette command (Phase 109 Theme D): an
 * agent's confirm-tier `companion_settings_set`, waiting on the user through
 * the same "yes" / Return / Run chip. `handoff.ts`'s `resolvePending` calls
 * `onConfirm` *before* clearing the slot, so the asker can tell a yes from a
 * dismissal, and speaks whatever sentence it returns (`null`: nothing).
 * Theme G's voice asks through it too — "Delete the Narrator profile?", "Save
 * over the Narrator profile?" — with an `onConfirm` that does it and says so.
 */
export type PendingExternalAction = {
  kind?: undefined;
  id?: undefined;
  label: string;
  at: number;
  onConfirm: () => string | null;
};

/**
 * A `confirm`-tier settings change the companion's own voice asked for
 * (Phase 109 Theme C) — "Answer to "Nova" from now on?". `label` is the
 * question, shown on the pending bar and spoken; a yes applies `value` to
 * `key` with `confirmed: true`. An agent's change asks through
 * {@link PendingExternalAction} instead, since the MCP call applies it.
 */
export type PendingSettingAction = {
  kind: 'setting';
  id?: undefined;
  /** A companion key, or since Phase 114 Theme D any registry key — the yes routes by which. */
  key: CompanionSettingKey | (string & {});
  value: unknown;
  label: string;
  at: number;
  onConfirm?: undefined;
  /**
   * Personality or About me text from Theme H's interview or tweak, already
   * read back — the yes applies it with `tuned: true`, the only voice path
   * past the `tunedText` guard.
   */
  tuned?: true;
  /** Phase 114 Theme C: asked "quietly", so the yes writes it without revealing the control first. */
  quietly?: true;
};

/** The offer after a `never`-tier request: "That one's in Settings, Companion — want me to open it?" */
export type PendingOpenSettingsAction = {
  kind: 'openSettings';
  id?: undefined;
  label: string;
  at: number;
  /** Phase 114 Theme D: where the yes goes — a page, section and control. Absent: Settings ▸ Companion. */
  target?: ResourceRef;
  onConfirm?: undefined;
};

/**
 * Several things matched what the user asked to open (Phase 112 Theme H) —
 * numbered chips, one pending choice at a time. "two", "the second", a chip
 * click, or a yes (the first) resolves it; a newer request replaces it and it
 * expires with the rest of the slot (`PENDING_ACTION_MEMORY_MS`). `options` is
 * the list the user was told about, so "two" means what the chips say.
 */
export type PendingChoiceAction = {
  kind: 'choice';
  id?: undefined;
  label: string;
  at: number;
  onConfirm?: undefined;
  /** `ref` is what a pick opens; a setting with no page to open has none and is handled by `onPick`. */
  options: readonly { ref?: ResourceRef | undefined; title: string; detail?: string | undefined }[];
  /**
   * Phase 114 Theme D: what a pick does instead of opening `ref` — "two settings match" carries on
   * with the change or the read that was asked for, on the chosen key. Absent: open the ref.
   */
  onPick?: (index: number) => Promise<void>;
};

/**
 * The greeting's "Would you like a status report?" — a yes runs the overview
 * the opening used to recite unasked (`concierge.ts`'s `orient`); a no, or any
 * other request, drops it.
 */
export type PendingStatusReportAction = {
  kind: 'statusReport';
  id?: undefined;
  label: string;
  at: number;
  onConfirm?: undefined;
};

export type CompanionStoreState = {
  state: CompanionState;
  /** Newest LAST, exactly as a chat thread renders. Capped at {@link COMPANION_TRANSCRIPT_CAP}. */
  transcript: CompanionTurn[];
  /**
   * The picker's memory, newest FIRST and per bank — `pickPhrase` slices a
   * prefix off it, so the order is load-bearing rather than incidental.
   *
   * Not persisted: a fresh launch repeating one greeting is invisible, and a
   * persisted window would be a rehydrated set of strings from a build whose
   * phrase banks may have changed under it.
   */
  recentPhrases: Partial<Record<CompanionPhraseKind, string[]>>;
  activeHandoff: CompanionHandoff | null;
  /**
   * A `confirm`-tier command waiting on a yes, or `null`.
   *
   * Not persisted (see `partialize` below) for the same reason `activeHandoff`
   * is not: a pending push surviving a reload and running the moment the app
   * comes back up would be the one outcome the whole tier system exists to
   * prevent.
   */
  pendingAction: PendingAction | null;
  /**
   * Zen mode — the full-stage companion view (giant centred orb, last turn on
   * each side, floating composer, hover-to-grow HUD corners). Volatile: a
   * reload lands back in the docked column, never in a full-screen takeover.
   */
  zenMode: boolean;
  setZenMode: (zen: boolean) => void;
  toggleZenMode: () => void;

  /** Advance the machine. Returns the state it settled in, which may be the one it was already in. */
  send: (event: CompanionEvent) => CompanionState;
  /** Append a turn, trimming the oldest past the cap. Returns the turn as stored. */
  addTurn: (
    turn: Omit<CompanionTurn, 'id' | 'at'> & Partial<Pick<CompanionTurn, 'id' | 'at'>>,
  ) => CompanionTurn;
  /** Mark a turn as having actually been read aloud (Theme F). */
  markSpoken: (id: string) => void;
  /** Record a pick so the next one in that bank avoids it. */
  notePhrase: (kind: CompanionPhraseKind, phrase: string) => void;
  /** Start tracking a hand-off. Does not itself advance the machine — Theme E sends `handoff` too. */
  setActiveHandoff: (handoff: CompanionHandoff | null) => void;
  /** Set, replace or clear the one pending `confirm`-tier command (Phase 81 Theme C). */
  setPendingAction: (action: PendingAction | null) => void;
  clearTranscript: () => void;
};

/** The slice that reaches `localStorage` — named so `partialize` and any future `migrate` cannot drift. */
export type PersistedCompanion = Pick<CompanionStoreState, 'transcript'>;

/**
 * How many picks per bank the window remembers.
 *
 * `noRepeatWindow` never looks past three, so keeping four is one spare — and
 * an unbounded list would grow for the life of a session for no benefit.
 */
const RECENT_PHRASES_CAP = 4;

/**
 * Pre-rename state, adopted before the store hydrates — see
 * `persist-rename.ts` for why this cannot be a zustand `migrate`.
 */
adoptRenamedPersistKey('midnite-studio.companion', 'midnite-studio.companion');

/** Ids only have to be unique within one transcript; `crypto.randomUUID` is available in both Electron and jsdom. */
const turnId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `turn-${Math.random().toString(36).slice(2)}-${Date.now()}`;

export const useCompanionStore = create<CompanionStoreState>()(
  persist(
    (set, get) => ({
      /*
        `off`, not `idle`, is the initial state — `companionEnabled` defaults to
        false, and the machine has to agree with the switch before anything
        renders. Theme C's panel sends `enable` when the setting turns on.
      */
      state: 'off',
      transcript: [],
      recentPhrases: {},
      activeHandoff: null,
      pendingAction: null,
      zenMode: false,

      setZenMode: (zenMode) => set({ zenMode }),
      toggleZenMode: () => set((current) => ({ zenMode: !current.zenMode })),

      send: (event) => {
        const next = transition(get().state, event);
        // Assign only on a real change: zustand notifies every subscriber on
        // `set`, and the no-op events are the frequent ones (a `pty:activity`
        // ping arriving while the companion is idle, say).
        if (next !== get().state) set({ state: next });
        return next;
      },

      addTurn: (turn) => {
        const stored: CompanionTurn = {
          id: turn.id ?? turnId(),
          at: turn.at ?? Date.now(),
          role: turn.role,
          text: turn.text,
          spoken: turn.spoken,
        };
        set((current) => ({
          transcript: [...current.transcript, stored].slice(-COMPANION_TRANSCRIPT_CAP),
        }));
        return stored;
      },

      markSpoken: (id) =>
        set((current) => {
          const index = current.transcript.findIndex((turn) => turn.id === id);
          if (index === -1 || current.transcript[index]?.spoken === true) return current;
          const transcript = [...current.transcript];
          transcript[index] = { ...(transcript[index] as CompanionTurn), spoken: true };
          return { transcript };
        }),

      notePhrase: (kind, phrase) =>
        set((current) => ({
          recentPhrases: {
            ...current.recentPhrases,
            [kind]: [phrase, ...(current.recentPhrases[kind] ?? [])].slice(0, RECENT_PHRASES_CAP),
          },
        })),

      setActiveHandoff: (activeHandoff) => set({ activeHandoff }),

      setPendingAction: (pendingAction) => set({ pendingAction }),

      clearTranscript: () => set({ transcript: [] }),
    }),
    {
      name: 'midnite-studio.companion',
      version: 1,
      /*
        The transcript and nothing else. `state` is a live machine value that a
        reload has no business restoring (a persisted `handoff` would wait
        forever on a pty that died with the window); `activeHandoff` names a
        session id that may not exist next launch; `recentPhrases` is a picker
        detail worth nothing across launches.

        No `migrate`, matching `dashboard-store.ts`: version 1 is the first
        shape this key has ever had, and a `migrate` with no version to migrate
        from is a hook that can only be wrong later.
      */
      partialize: (state): PersistedCompanion => ({
        transcript: state.transcript.slice(-COMPANION_TRANSCRIPT_CAP),
      }),
    },
  ),
);
