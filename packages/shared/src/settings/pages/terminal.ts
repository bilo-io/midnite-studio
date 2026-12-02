import { defineSetting, settingEnum, type SettingSpec } from '../setting-spec';

/**
 * Settings ▸ Terminal. Ranges mirror `features/terminal/renderer/terminal-font.ts`
 * and the page's own inputs; the millisecond key's range is stored milliseconds.
 */
export const TERMINAL_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'terminalSidebarSide',
    label: 'Session list',
    aliases: ['terminal session list', 'session sidebar'],
    help: 'Which edge of the terminal pane the session sidebar docks to.',
    page: 'terminal',
    section: 'general',
    value: settingEnum({ left: 'Left', right: 'Right' }),
    default: 'right',
    example: 'dock the terminal session list on the left',
  }),
  defineSetting({
    key: 'terminalKeepRecentSessions',
    label: 'Keep recent sessions mounted',
    aliases: ['recent sessions', 'mounted sessions'],
    help: "Besides the one you're looking at, this many recently-viewed sessions keep a live terminal. Everything else disposes once hidden past the timeout below, and rebuilds from the running shell's own history the moment you switch back — nothing is lost.",
    page: 'terminal',
    section: 'memory',
    value: { kind: 'number', min: 0, max: 20, step: 1, spokenUnit: 'count' },
    default: 3,
    example: 'keep five recent terminal sessions mounted',
  }),
  defineSetting({
    key: 'terminalDisposeAfterMs',
    label: 'Dispose hidden sessions after',
    aliases: ['dispose hidden sessions', 'terminal dispose timeout'],
    help: 'Minutes a session may sit outside view before its terminal is torn down. 0 never disposes one.',
    page: 'terminal',
    section: 'memory',
    value: { kind: 'number', min: 0, max: 7_200_000, step: 60_000, spokenUnit: 'ms' },
    default: 120_000,
    example: 'dispose hidden terminal sessions after ten minutes',
  }),
  defineSetting({
    key: 'terminalFontFamily',
    label: 'Font family',
    aliases: ['terminal font', 'terminal font family'],
    help: "A CSS font-family list, like xterm's own. Blank uses the built-in Nerd Font stack — overriding it opts out of powerline/box-drawing glyph coverage.",
    page: 'terminal',
    section: 'appearance',
    value: { kind: 'text', max: 500 },
    default: '',
    example: null,
  }),
  defineSetting({
    key: 'terminalFontSize',
    label: 'Font size',
    aliases: ['terminal font size', 'terminal text size'],
    help: 'Applies to every open terminal immediately.',
    page: 'terminal',
    section: 'appearance',
    value: { kind: 'number', min: 9, max: 20, step: 1, spokenUnit: 'px' },
    default: 12,
    example: 'set the terminal font size to 14',
  }),
  defineSetting({
    key: 'terminalLineHeight',
    label: 'Line height',
    aliases: ['terminal line height', 'terminal line spacing'],
    help: "A multiple of the font's own line height — above 1 adds breathing room between rows.",
    page: 'terminal',
    section: 'appearance',
    value: { kind: 'number', min: 1, max: 1.6, step: 0.05, spokenUnit: 'multiple' },
    default: 1,
    example: 'set the terminal line height to 1.2',
  }),
];
