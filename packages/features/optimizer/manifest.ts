import { CHANNELS, defineFeatureManifest, defineSetting, EVENT_CHANNELS } from '@midnite/studio-shared';

/**
 * The optimizer feature — Cleaner's one feature, and the pilot for every
 * feature package after it (Phase 113 Theme C; Theme H composes it into
 * `apps/cleaner`).
 *
 * This file is the template's centre: pure data both halves read. The
 * renderer half (`renderer/index.ts`) supplies a component for every view and
 * settings page named here; the main half (`main/index.ts`) registers every
 * channel in `ipc`. `manifest.test.ts` holds all three to the same list, and
 * to the shared registrations (`FEATURE_VIEWS.optimizer`,
 * `FEATURE_SETTINGS_PAGES.optimizer`) the wire contract is built from.
 *
 * Imports `@midnite/studio-shared` and nothing else — the main-process
 * composer reads this file too.
 */
export const optimizerManifest = defineFeatureManifest({
  feature: 'optimizer',
  owner: 'cleaner',
  views: [
    {
      id: 'optimizer',
      // Global (Phase 59): it inspects the machine, not one checkout, so it
      // renders with no repository selected.
      global: true,
      rail: {
        group: 'workspace',
        label: 'Optimizer',
        description: 'Scan memory, GPU and storage use and reclaim space',
      },
    },
  ],
  // `trashSafety` first: Studio's settings order interleaves it well ahead of
  // `optimizer` (`STUDIO_SETTINGS_PAGE_ORDER`), and a feature lists its pages
  // in the order its composer takes them.
  settingsPages: ['trashSafety', 'optimizer'],
  ipc: [
    CHANNELS.optimizerScan,
    CHANNELS.optimizerClean,
    CHANNELS.optimizerGpu,
    CHANNELS.optimizerProcesses,
    CHANNELS.optimizerSystemCatalogue,
    CHANNELS.optimizerSystemScan,
    CHANNELS.optimizerSystemClean,
    CHANNELS.optimizerSystemReclaim,
    CHANNELS.optimizerBrokerSweepPlan,
    CHANNELS.optimizerBrokerSweep,
    CHANNELS.optimizerFreeRamPlan,
    CHANNELS.optimizerFreeRam,
    CHANNELS.optimizerKill,
    // `optimizerTrashSummary`/`optimizerTrashEmpty` are deliberately absent:
    // they stay registered by desktop's `trash-handlers.ts` over
    // `trash-service.ts`, whose separation of trust from this feature's
    // handlers is its own documented decision. They move with Theme H.
  ],
  events: [
    EVENT_CHANNELS.optimizerScanProgress,
    EVENT_CHANNELS.optimizerSystemScanProgress,
    EVENT_CHANNELS.optimizerClearRendererCache,
  ],
  mcpTools: [],
  /*
    Phase 114 Theme A: the specs for its two pages' settings. The keys still
    live in Studio's shared `ui-store` (read through `useOptimizerSettings`);
    only their description moves here. Every row that lets something be
    deleted, or records the consent to do it, is `never` (Strict tiers).
  */
  settingSpecs: [
    defineSetting({
      key: 'allowTrashEmpty',
      label: 'Allow emptying the Trash',
      aliases: ['empty trash'],
      help: "Adds an Empty Trash card to the Optimizer's Storage tab. Emptying is permanent — it asks Finder to do it, and there is no undo. Nothing else in Midnyte Studio ever deletes without moving to the Trash first.",
      page: 'trashSafety',
      section: 'empty-trash',
      value: { kind: 'bool' },
      default: false,
      tier: 'never',
    }),
    defineSetting({
      key: 'trashEmptyConsentGiven',
      label: 'Empty Trash consent',
      help: 'Recorded the first time you confirm the Empty Trash warning, so turning the switch off and on again does not ask twice.',
      page: 'trashSafety',
      section: 'empty-trash',
      noControl: true,
      value: { kind: 'bool' },
      default: false,
      tier: 'never',
    }),
    defineSetting({
      key: 'optimizerEnabled',
      label: 'Enable Workspace Optimizer',
      aliases: ['optimizer', 'workspace optimizer'],
      help: 'Adds an Optimizer view with Smart Scan, Storage, Memory and GPU tabs, pointed at the repos/worktrees this app manages plus one folder you pick per scan — never an unscoped disk crawl.',
      page: 'optimizer',
      section: 'workspace-optimizer',
      value: { kind: 'bool' },
      default: false,
      tier: 'confirm',
      example: 'turn on the workspace optimizer',
    }),
    defineSetting({
      key: 'disabledEcosystems',
      label: 'Ecosystems to scan',
      aliases: ['scan ecosystems'],
      help: 'Smart Scan looks for every one of these by default. Unchecking one skips its detectors entirely — a new ecosystem this app learns later scans by default for everyone already using this switch, the same way hidden footer metrics work.',
      page: 'optimizer',
      section: 'workspace-optimizer',
      value: { kind: 'list', min: 0 },
      default: [],
      tier: 'confirm',
    }),
    defineSetting({
      key: 'allowSystemCacheClean',
      label: 'Allow cleaning system caches',
      aliases: ['clean system caches'],
      help: 'Scans and cleans a fixed, hand-reviewed list of dev-tool caches outside any repo Midnyte manages — Cargo, Gradle, Homebrew, and others below — never an unscoped sweep of your home directory.',
      page: 'optimizer',
      section: 'system-caches',
      value: { kind: 'bool' },
      default: false,
      tier: 'never',
    }),
    defineSetting({
      key: 'systemCacheConsentGiven',
      label: 'System cache consent',
      help: 'Recorded the first time you confirm the system caches warning, so re-checking the box does not ask twice.',
      page: 'optimizer',
      section: 'system-caches',
      noControl: true,
      value: { kind: 'bool' },
      default: false,
      tier: 'never',
    }),
  ],
});

export type OptimizerManifest = typeof optimizerManifest;
