import { STARTUP_SETTINGS } from '@midnite/studio-module-startup/renderer';

/**
 * Settings ▸ Startup in Studio: the module's own settings pages (Company, Catalog, Agents, AI), which Midnite
 * Startup lists as four rows of its Settings, stacked on one page — Studio's Settings has one page per area of
 * work. Each page brings its own query client and chrome, exactly as it does in Midnite Startup.
 */
export function StartupSettingsPage() {
  return (
    <div className="flex flex-col gap-8">
      {STARTUP_SETTINGS.map(({ id, label, Page }) => (
        <section key={id} aria-label={label} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{label}</h2>
          <Page />
        </section>
      ))}
    </div>
  );
}

export default StartupSettingsPage;
