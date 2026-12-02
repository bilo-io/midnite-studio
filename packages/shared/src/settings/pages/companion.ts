import {
  COMPANION_SETTING_KEYS,
  COMPANION_SETTING_SPECS,
  type CompanionSettingKey,
  type CompanionSettingValues,
} from '../../companion';
import type { PageOnlySetting, SettingSpec, SettingSpecCore } from '../setting-spec';

/**
 * Settings ▸ Companion. Phase 109's `COMPANION_SETTING_SPECS` is re-exported
 * unchanged and stays the companion's own contract; this file only adds what
 * the app-wide registry needs on top of each row — where it sits on the page,
 * the page's help text, the store default — and marks it `companion` storage.
 */
export { COMPANION_SETTING_SPECS };

type CompanionPlacement<K extends CompanionSettingKey> = {
  section: string;
  help: string;
  default: CompanionSettingValues[K];
};

const COMPANION_PLACEMENT: { readonly [K in CompanionSettingKey]: CompanionPlacement<K> } = {
  companionEnabled: {
    section: 'companion',
    help: 'Adds a chat panel and a quick-access row, and lets the app speak. Off by default — an app that talks unprompted has to be asked for.',
    default: false,
  },
  companionSttEngine: {
    section: 'microphone',
    help: "The browser's built-in recogniser usually fails with a network error inside Electron — it depends on a Google service and a key this app doesn't ship. Leave this on the offline/cloud engine unless you're specifically testing the browser one.",
    default: 'server',
  },
  companionSttProvider: {
    section: 'microphone',
    help: 'Which engine transcribes you. Offline needs no key; OpenAI Whisper is an opt-in cloud alternative — audio leaves this machine only while the mic button is held.',
    default: null,
  },
  companionHandsFree: {
    section: 'hands-free-run',
    help: 'Off: a prepared command is typed but left for you to send. On: the companion sends it itself, after saying which command out loud.',
    default: false,
  },
  companionSpeakAloud: {
    section: 'voice',
    help: 'On by default. Turn off to keep the thread and routing silent — a shared office, a call.',
    default: true,
  },
  companionNames: {
    section: 'personality',
    help: 'Wakes the companion, typed or spoken. At least one name is always required.',
    default: ['Companion'],
  },
  companionMicMode: {
    section: 'microphone',
    help: "Hold to talk can't leave the mic open by accident. Tap to toggle suits a long dictation.",
    default: 'push',
  },
  voiceConversation: {
    section: 'microphone',
    help: "The button beside every composer's mic switches between Manual and the mode chosen here. Choosing a mode doesn't open the mic — click the mic (or that button) in a composer to start listening. Every phrase is transcribed to find the ones to send, so with an OpenAI key, every phrase is a paid request.",
    default: false,
  },
  voiceConversationTrigger: {
    section: 'microphone',
    help: 'Always on sends each phrase as soon as you pause; Wake word sends only phrases starting with its name.',
    default: 'always',
  },
  companionPersonality: {
    section: 'personality',
    help: 'Free-form notes on how the companion should behave — its tone, its quirks. Optional; left blank, its prompts read exactly as they do today.',
    default: '',
  },
  companionAboutUser: {
    section: 'personality',
    help: "Free-form notes about you, so the companion has context on who it's talking to. Optional; left blank, its prompts read exactly as they do today.",
    default: '',
  },
  'companionVoices.local': {
    section: 'voice',
    help: "Which of Kokoro's bundled voices to use once it's ready.",
    default: null,
  },
  'companionVoices.system': {
    section: 'voice',
    help: "One of your operating system's voices — used automatically if the local voice can't load.",
    default: null,
  },
  companionVolume: {
    section: 'voice',
    help: "Volume for the companion's whistle and elevator music — not the speaking voice, which uses system volume.",
    default: 0.7,
  },
  companionHonorifics: {
    section: 'personality',
    help: 'Dropped into greetings and sign-offs. Empty by default — punctuation collapses cleanly with none set.',
    default: [],
  },
  companionMusicOffer: {
    section: 'personality',
    help: 'After 20s waiting on an agent, offers something to listen to. Never plays without a yes.',
    default: true,
  },
  companionActiveProfile: {
    section: 'profiles',
    help: 'A profile is a voice, a personality and what it calls you, saved under one name. Its names stay the same whichever profile is on, so switching never changes what wakes it.',
    default: null,
  },
};

/** Phase 109's rows, each with its page placement — the companion page's share of `SETTING_SPECS`. */
export const COMPANION_PAGE_SETTING_SPECS: readonly SettingSpec[] = COMPANION_SETTING_KEYS.map(
  (key): SettingSpec => ({
    ...(COMPANION_SETTING_SPECS[key] as SettingSpecCore),
    ...COMPANION_PLACEMENT[key],
    page: 'companion',
    storage: 'companion',
  }),
);

export const COMPANION_PAGE_ONLY: readonly PageOnlySetting[] = [
  {
    key: 'companionProfiles',
    page: 'companion',
    section: 'profiles',
    tier: 'direct',
    reason: 'Saved profiles are content (Save current as…, Rename, Delete), not a value; which one is active is `companionActiveProfile`.',
  },
];
