// @vitest-environment node
import {
  companionSettingsVocabulary,
  SETTING_SPECS,
  settingVocabularyRows,
  type CompanionVocabulary,
} from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { budgetedSettingLines, buildAskPrompt, ROUTE_SETTINGS_TOTAL_BUDGET } from './ask';

/**
 * Phase 114 Theme D — the route prompt lists the registry's settable keys within a byte budget,
 * the page on screen first (Decision 11).
 */

const base: CompanionVocabulary = {
  views: [{ id: 'graph', label: 'Commit Graph', keywords: 'graph history commits' }],
  settingsPages: [{ id: 'terminal', label: 'Terminal' }],
  commands: [],
  skills: [],
  repos: [],
};

const route = (vocabulary: CompanionVocabulary) => buildAskPrompt({ kind: 'route', text: 'x', repoPath: null, vocabulary });

describe('settings in the route prompt (Theme D)', () => {
  const rows = settingVocabularyRows(SETTING_SPECS);

  it('stays within its budget over the whole registry', () => {
    const lines = budgetedSettingLines(rows);
    const bytes = lines.join('\n').length;
    // The pinned companion rows may run past the full-row budget; nothing runs past the total by more than one row.
    expect(bytes).toBeLessThanOrEqual(ROUTE_SETTINGS_TOTAL_BUDGET + 200);
    const companionOnly = route({ ...base, settings: companionSettingsVocabulary() }).length;
    const registry = route({ ...base, settings: rows }).length;
    expect(registry - companionOnly).toBeLessThan(ROUTE_SETTINGS_TOTAL_BUDGET + 1_000);
  });

  it('puts the page on screen first, in full', () => {
    const lines = budgetedSettingLines(rows, 'terminal');
    const first = lines[0] ?? '';
    expect(first.startsWith('terminal')).toBe(true);
    expect(first).toContain('[direct]');
    const fontSize = lines.find((line) => line.startsWith('terminalFontSize —'));
    expect(fontSize).toContain('9 to 20');
  });

  it('names toggle and the reads only when registry rows are sent', () => {
    expect(route({ ...base, settings: rows, settingsPageOnScreen: 'terminal' })).toContain('"kind":"settingRead"');
    expect(route({ ...base, settings: companionSettingsVocabulary() })).not.toContain('settingRead');
  });

  it('never lists a never-tier key', () => {
    const prompt = route({ ...base, settings: rows });
    for (const spec of SETTING_SPECS.filter((entry) => entry.tier === 'never')) {
      expect(prompt).not.toContain(`${spec.key} —`);
    }
  });
});
