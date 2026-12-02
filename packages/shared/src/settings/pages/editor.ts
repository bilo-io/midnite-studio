import { defineSetting, type SettingSpec } from '../setting-spec';

/**
 * The five orphaned `editor*` preferences (Phase 64; `KNOWN_ORPHANS`). No
 * settings page has a control for them, so each is `noControl` with no page:
 * voice can set them (Decision 10) but there is nothing to reveal. Labels and
 * help are written here because no page has any to lift.
 */
export const EDITOR_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'editorFontFamily',
    label: 'Editor font family',
    aliases: ['editor font'],
    help: "A CSS font-family list for the file editor; blank uses the editor's built-in stack.",
    page: null,
    noControl: true,
    value: { kind: 'text', max: 500 },
    default: '',
    example: null,
  }),
  defineSetting({
    key: 'editorFontSize',
    label: 'Editor font size',
    aliases: ['editor font size', 'editor text size', 'font size'],
    help: 'The file editor’s font size in pixels.',
    page: null,
    noControl: true,
    value: { kind: 'number', min: 8, max: 32, step: 1, spokenUnit: 'px' },
    default: 13,
    example: 'set the editor font size to 14',
  }),
  defineSetting({
    key: 'editorMinimap',
    label: 'Minimap',
    aliases: ['minimap', 'editor minimap'],
    help: 'Show the code minimap down the file editor’s right edge.',
    page: null,
    noControl: true,
    value: { kind: 'bool' },
    default: false,
    example: 'turn the minimap off',
  }),
  defineSetting({
    key: 'editorTabSize',
    label: 'Tab size',
    aliases: ['tab size', 'indent size'],
    help: 'How many spaces a tab is in the file editor.',
    page: null,
    noControl: true,
    value: { kind: 'number', min: 1, max: 8, step: 1, spokenUnit: 'count' },
    default: 2,
    example: 'set the tab size to 4',
  }),
  defineSetting({
    key: 'editorWordWrap',
    label: 'Word wrap',
    aliases: ['word wrap', 'line wrap'],
    help: 'Wrap long lines in the file editor instead of scrolling sideways.',
    page: null,
    noControl: true,
    value: { kind: 'bool' },
    default: false,
    example: 'turn word wrap on',
  }),
];
