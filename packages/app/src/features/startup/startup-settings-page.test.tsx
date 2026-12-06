// vitest/jsdom: Settings ▸ Startup stacks every one of the module's own settings pages, once each.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@midnite/studio-module-startup/renderer', () => ({
  STARTUP_SETTINGS: ['Company', 'Catalog', 'Agents', 'AI'].map((label) => ({
    id: `app:startup-${label.toLowerCase()}`,
    label,
    Page: () => <p>{`${label} page`}</p>,
  })),
}));

import { StartupSettingsPage } from './startup-settings-page';

afterEach(cleanup);

describe('Settings ▸ Startup', () => {
  it("renders each of the module's settings pages in its own named section", () => {
    render(<StartupSettingsPage />);
    for (const label of ['Company', 'Catalog', 'Agents', 'AI']) {
      expect(screen.getByRole('region', { name: label }).textContent).toBe(`${label} page`);
    }
  });
});
