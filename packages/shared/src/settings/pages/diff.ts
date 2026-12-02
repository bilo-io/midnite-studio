import { defineSetting, settingEnum, type SettingSpec } from '../setting-spec';

/** Settings ▸ Diff. */
export const DIFF_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'diffLayout',
    label: 'Layout',
    aliases: ['diff layout', 'split diff', 'unified diff', 'side by side'],
    help: 'The toolbar\'s toggle only appears for files that can be split — binary and deleted files have no side-by-side form.',
    page: 'diff',
    section: 'diff-view',
    value: settingEnum({ unified: 'Unified', split: 'Split' }),
    default: 'unified',
    example: 'use the split diff layout',
  }),
  defineSetting({
    key: 'diffShowOldGutter',
    label: 'Old-image gutter',
    aliases: ['old gutter', 'old line numbers', 'pre-image gutter'],
    help: 'Only applies in unified layout.',
    page: 'diff',
    section: 'diff-view',
    value: { kind: 'bool' },
    default: false,
    example: 'turn the old-image gutter on',
  }),
  defineSetting({
    key: 'commitFileView',
    label: 'Commit files',
    aliases: ['commit file list', 'commit files view'],
    help: "How the commit inspector lists a commit's files.",
    page: 'diff',
    section: 'file-lists',
    value: settingEnum({ tree: 'Tree', list: 'List' }),
    default: 'tree',
    example: 'show commit files as a list',
  }),
  defineSetting({
    key: 'changesFileView',
    label: 'Uncommitted changes',
    aliases: ['changes file list', 'changes view'],
    help: "How the Changes panel lists a checkout's files. Its own preference — the two panes answer different questions and have different defaults.",
    page: 'diff',
    section: 'file-lists',
    value: settingEnum({ tree: 'Tree', list: 'List' }),
    default: 'list',
    example: 'show uncommitted changes as a tree',
  }),
];
