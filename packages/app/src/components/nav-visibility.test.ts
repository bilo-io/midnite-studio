import { describe, expect, it } from 'vitest';

import {
  COMMAND_NAV_VIEW,
  isNavViewVisible,
  isOptimizerGatedOff,
  navCommandDisabledReason,
  RAIL_VIEW_IDS,
} from './nav-visibility';

describe('RAIL_VIEW_IDS', () => {
  it('opens with Core (Dashboard), then Workspace from Explorer, and lists Mind as Notes, Capture, Knowledge', () => {
    expect(RAIL_VIEW_IDS.slice(0, 2)).toEqual(['dashboard', 'files']);
    const notes = RAIL_VIEW_IDS.indexOf('notes');
    expect(RAIL_VIEW_IDS.slice(notes, notes + 3)).toEqual(['notes', 'capture', 'knowledge']);
  });
});

describe('isNavViewVisible', () => {
  it('defaults every rail view to visible', () => {
    expect(isNavViewVisible({}, 'graph')).toBe(true);
  });

  it('treats landing and settings as always visible', () => {
    expect(isNavViewVisible({ landing: false, settings: false }, 'landing')).toBe(true);
    expect(isNavViewVisible({ landing: false, settings: false }, 'settings')).toBe(true);
  });

  it('hides a view when its entry is false', () => {
    expect(isNavViewVisible({ graph: false }, 'graph')).toBe(false);
  });
});

describe('navCommandDisabledReason', () => {
  it('returns a reason for gated navigation commands when the view is hidden', () => {
    for (const commandId of Object.keys(COMMAND_NAV_VIEW)) {
      const view = COMMAND_NAV_VIEW[commandId as keyof typeof COMMAND_NAV_VIEW]!;
      expect(navCommandDisabledReason({ [view]: false }, commandId as keyof typeof COMMAND_NAV_VIEW)).toMatch(
        /Hidden in Settings/,
      );
    }
  });

  it('returns undefined when the destination is visible', () => {
    expect(navCommandDisabledReason({}, 'view.graph')).toBeUndefined();
  });
});

// Twins of the deleted e2e `optimizer.spec.ts` feature-gate tests (Phase 82 Theme C wave 7).
describe('isOptimizerGatedOff', () => {
  it('gates only the optimizer view, and only while the setting is off', () => {
    expect(isOptimizerGatedOff('optimizer', false)).toBe(true);
    expect(isOptimizerGatedOff('optimizer', true)).toBe(false);
    expect(isOptimizerGatedOff('graph', false)).toBe(false);
  });

  it('drops the Optimizer rail row with the setting off and keeps it once switched on', () => {
    const rail = (enabled: boolean) =>
      RAIL_VIEW_IDS.filter((view) => !isOptimizerGatedOff(view, enabled));
    expect(rail(false)).not.toContain('optimizer');
    expect(rail(true)).toContain('optimizer');
  });
});
