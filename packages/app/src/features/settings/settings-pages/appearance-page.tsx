import { useEffect, useMemo, useRef, useState } from 'react';

import { SettingsAccordion } from '../settings-section';
import { useTheme, type ThemePreference } from '@bilo-io/ui/theme';
import { LuCalendar, LuClock, LuImage, LuPalette, LuSparkles } from 'react-icons/lu';

import { ACCENT_OPTIONS, BACKGROUND_PATTERN_OPTIONS } from '@bilo-io/shell';

import { SettingsSwitchRow } from '../../../components/form/settings-switch-row';
import {
  useAppearanceStore,
  type AccentId,
  type BgIntensity,
  type Density,
  type Motion,
  type ShimmerDirection,
  type UiFont,
  type VisualEffects,
} from '../../../store/appearance-store';
import {
  StatusBarSettingsSection,
  useTitlebarStatusStore,
  type StatusBarSettingsItem,
} from '@midnite/studio-frame';
import { importVsCodeTheme } from '../../themes/importers/vscode-theme-importer';
import { usePaletteStore } from '../../themes/palette-store';
import { BUILTIN_PALETTES } from '../../themes/presets';
import { useThemeImportCommandStore } from '../../themes/theme-import-command-store';
import type { StudioPalette } from '../../themes/theme-types';
import { THINKING_STYLES, THINKING_STYLE_LABELS, type ThinkingStyle } from '../../../components/ai-thread/thinking-style';
import { Choice, Field } from './controls';
import { useUiStore } from '../../../store/ui-store';

/**
 * The shell's appearance runtime — seven appliers and a 500-line stylesheet
 * the app shipped since Phase 0. Every control writes a store field; one
 * effect in `useAppearanceSync` pushes the lot at `<html>`. Moved one-to-one
 * from the single-column settings view when Phase 16 split it into pages,
 * then regrouped into accordions so eight independent controls read as three
 * topics instead of one undifferentiated column.
 */
const STUDIO_STATUS_BAR_RIGHT_ITEMS: readonly StatusBarSettingsItem[] = [
  { id: 'monitor', label: 'System monitor', description: 'CPU, memory, and machine vitals readout (on by default).' },
  { id: 'finance', label: 'Finance', description: 'Live finance ticker in the footer.' },
  { id: 'test-verdict', label: 'Test verdict', description: 'Latest test run status for the active repository.' },
  { id: 'checks-verdict', label: 'Checks verdict', description: 'Forge check status for the active branch.' },
  { id: 'liveness', label: 'Live sync', description: 'Live update connection indicator.' },
  { id: 'app-update', label: 'Update', description: 'App update availability pill.' },
];

export function AppearancePage() {
  const s = useAppearanceStore();
  const aiThinkingStyle = useUiStore((st) => st.aiThinkingStyle);
  const setAiThinkingStyle = useUiStore((st) => st.setAiThinkingStyle);

  return (
    <div className="flex flex-col gap-3">
      <SettingsAccordion title="Theme" icon={<LuPalette className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-4 p-3">
          <Field
            label="Accent"
            hint="Retints primary surfaces, focus rings and the active nav item."
          >
            <div className="flex flex-wrap gap-1.5">
              {ACCENT_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => s.setAccent(option.id as AccentId)}
                  aria-pressed={s.accent === option.id}
                  aria-label={option.label}
                  title={option.label}
                  className={`h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 ${
                    s.accent === option.id ? 'border-foreground' : 'border-transparent'
                  }`}
                  style={{
                    // `default` has no hue of its own — show the current primary
                    // rather than a black hole in the middle of the swatch row.
                    background:
                      option.id === 'default'
                        ? 'hsl(var(--primary))'
                        : `hsl(${option.h} ${option.s}% 55%)`,
                  }}
                />
              ))}
            </div>
          </Field>

          <Choice<Motion>
            label="Motion"
            hint="Reduced disables every animation. System follows your OS setting."
            value={s.motion}
            onChange={s.setMotion}
            options={[
              ['system', 'System'],
              ['full', 'Full'],
              ['reduced', 'Reduced'],
            ]}
          />

          <Choice<ThinkingStyle>
            settingKey="aiThinkingStyle"
            label="AI loading indicator"
            hint="How the Thinking… line looks in the Companion, Docs and Media chat threads."
            value={aiThinkingStyle}
            onChange={setAiThinkingStyle}
            options={THINKING_STYLES.map((id) => [id, THINKING_STYLE_LABELS[id].label, THINKING_STYLE_LABELS[id].hint])}
          />

          <Choice<Density>
            label="Density"
            hint="Compact drops the root font size, tightening every row in the app."
            value={s.density}
            onChange={s.setDensity}
            options={[
              ['comfortable', 'Comfortable'],
              ['compact', 'Compact'],
            ]}
          />

          <Choice<UiFont>
            label="Interface font"
            hint="System fonts only, so switching is instant with no download."
            value={s.uiFont}
            onChange={s.setUiFont}
            options={[
              ['system', 'System'],
              ['grotesk', 'Grotesk'],
              ['humanist', 'Humanist'],
              ['serif', 'Serif'],
              ['mono', 'Mono'],
            ]}
          />
        </div>
      </SettingsAccordion>

      <PaletteAccordion />

      <SettingsAccordion title="Background" icon={<LuImage className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-4 p-3">
          <Field label="Backdrop" hint="The pattern behind the app's content.">
            <select
              value={s.background}
              onChange={(event) => s.setBackground(event.target.value)}
              className="h-7 w-full rounded border border-input bg-background px-2 text-xs outline-none focus-visible:border-primary"
            >
              {BACKGROUND_PATTERN_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <Choice<BgIntensity>
            label="Backdrop intensity"
            hint="How far forward the animated gradient comes."
            value={s.bgIntensity}
            onChange={s.setBgIntensity}
            options={[
              ['subtle', 'Subtle'],
              ['balanced', 'Balanced'],
              ['bold', 'Bold'],
            ]}
          />
        </div>
      </SettingsAccordion>

      <SettingsAccordion title="Effects" icon={<LuSparkles className="h-4 w-4" />} defaultOpen>
        <div className="flex flex-col gap-4 p-3">
          <Field label="Visual effects" hint="Each is independent of the motion setting.">
            <div className="flex flex-col">
              {(
                [
                  ['pageReveal', 'Page reveal'],
                  ['typewriter', 'Typewriter'],
                  ['glass', 'Frosted glass'],
                ] as [keyof VisualEffects, string][]
              ).map(([key, label]) => (
                <SettingsSwitchRow
                  key={key}
                  id={key}
                  label={label}
                  on={s.effects[key]}
                  onToggle={(_id, next) => s.setEffect(key, next)}
                />
              ))}
            </div>
          </Field>

          <Choice<ShimmerDirection>
            label="Shimmer direction"
            hint="Which end of a status row the shimmer leads from."
            value={s.shimmer}
            onChange={s.setShimmer}
            options={[
              ['ltr', 'Left to right'],
              ['rtl', 'Right to left'],
            ]}
          />
        </div>
      </SettingsAccordion>

      <TitlebarTimeSettingsAccordion />
      <TitlebarDateSettingsAccordion />
      <StatusBarSettingsSection items={STUDIO_STATUS_BAR_RIGHT_ITEMS} defaultOpen />
    </div>
  );
}

/** `hsl(240 10% 3.9%)` — a bare triplet needs its wrapper to become a usable
 * CSS colour; `undefined` (an omitted token) renders as `transparent` rather
 * than throwing. */
function hslSwatch(triplet: string | undefined): string {
  return triplet ? `hsl(${triplet})` : 'transparent';
}

function PaletteCard({
  palette,
  selected,
  onSelect,
}: {
  palette: StudioPalette;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      title={palette.label}
      onClick={onSelect}
      className={`flex flex-col gap-2 rounded-md border p-2 text-left transition-colors ${
        selected ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent'
      }`}
    >
      <div className="flex items-center gap-1">
        <span
          className="h-4 w-4 rounded-sm border border-border/50"
          style={{ background: hslSwatch(palette.chrome['--background']) }}
        />
        <span
          className="h-4 w-4 rounded-sm border border-border/50"
          style={{ background: hslSwatch(palette.chrome['--foreground']) }}
        />
        <span
          className="h-4 w-4 rounded-sm border border-border/50"
          style={{ background: hslSwatch(palette.chrome['--primary']) }}
        />
        <span className="mx-1 h-4 w-px bg-border" />
        {/* Four representative ANSI swatches, not all sixteen — the card is
            meant to be scanned at a glance, and every built-in preset (plus
            an imported one, per Theme E) is guaranteed to define these four. */}
        <span className="h-3 w-3 rounded-full" style={{ background: palette.terminal.red }} />
        <span className="h-3 w-3 rounded-full" style={{ background: palette.terminal.green }} />
        <span className="h-3 w-3 rounded-full" style={{ background: palette.terminal.blue }} />
        <span className="h-3 w-3 rounded-full" style={{ background: palette.terminal.yellow }} />
      </div>
      <span className="truncate text-xs font-medium">{palette.label}</span>
    </button>
  );
}

const MATCH_APP = 'match';

/**
 * The "Palette" accordion (Theme F) — directly beneath "Theme", above
 * "Background" (Decision 9: extends the page that already exists rather than
 * adding a second one). Surfaces light/dark here too, since nothing on this
 * page could set it before this theme (`useTheme` was not imported into it).
 */
function PaletteAccordion() {
  const { preference, setPreference } = useTheme();

  const activePaletteId = usePaletteStore((s) => s.activePaletteId);
  const terminalPaletteOverride = usePaletteStore((s) => s.terminalPaletteOverride);
  const editorPaletteOverride = usePaletteStore((s) => s.editorPaletteOverride);
  const userPalettes = usePaletteStore((s) => s.userPalettes);
  const setActivePalette = usePaletteStore((s) => s.setActivePalette);
  const setTerminalOverride = usePaletteStore((s) => s.setTerminalOverride);
  const setEditorOverride = usePaletteStore((s) => s.setEditorOverride);
  const addUserPalette = usePaletteStore((s) => s.addUserPalette);

  const allPalettes = useMemo<StudioPalette[]>(
    () => [...BUILTIN_PALETTES, ...userPalettes],
    [userPalettes],
  );

  // Grouped by each palette's own `appearance` (not a fixed built-in/imported
  // split) so an imported user palette sorts into the right group too.
  const lightPalettes = useMemo(
    () => allPalettes.filter((p) => p.appearance === 'light'),
    [allPalettes],
  );
  const darkPalettes = useMemo(
    () => allPalettes.filter((p) => p.appearance === 'dark'),
    [allPalettes],
  );

  // Picking a palette pins the app's light/dark preference to that palette's
  // own appearance — overriding `system`/`time` is deliberate (Decision:
  // there is no such thing as a "system-following" palette once one is
  // explicitly chosen).
  const selectPalette = (palette: StudioPalette) => {
    setActivePalette(palette.id);
    setPreference(palette.appearance);
  };

  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Registers a handle so the `theme.import` command can open this exact file
  // picker when the page is already mounted — the same
  // register-on-mount/unregister-on-unmount shape `WorkflowEditor` uses for
  // `workflow.run`.
  useEffect(() => {
    const handle = { run: () => fileInputRef.current?.click() };
    useThemeImportCommandStore.getState().register(handle);
    return () => useThemeImportCommandStore.getState().unregister(handle);
  }, []);

  const handleFile = (file: File) => {
    setImporting(true);
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      setImporting(false);
      const text = typeof reader.result === 'string' ? reader.result : '';
      const result = importVsCodeTheme(text);
      if (result.ok) {
        addUserPalette(result.palette);
        selectPalette(result.palette);
      } else {
        setImportError(result.reason);
      }
    };
    reader.onerror = () => {
      setImporting(false);
      setImportError('Failed to read the file');
    };
    reader.readAsText(file);
  };

  const overrideOptions: [string, string][] = [
    [MATCH_APP, 'Match app'],
    ...allPalettes.map((p): [string, string] => [p.id, p.label]),
  ];

  return (
    <SettingsAccordion title="Palette" icon={<LuPalette className="h-4 w-4" />} defaultOpen>
      <div className="flex flex-col gap-4 p-3">
        <Choice<ThemePreference>
          label="Appearance"
          hint="Light, dark, follow the system setting, or switch by time of day (light 08:00–18:00)."
          value={preference}
          onChange={setPreference}
          options={[
            ['light', 'Light'],
            ['dark', 'Dark'],
            ['system', 'System'],
            ['time', 'Time of day'],
          ]}
        />

        <Field
          label="Palette"
          hint="Retints app chrome, the terminal, the file editor and read-only code previews together. Picking one also switches Appearance below to match."
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <p className="text-[11px] font-medium text-muted-foreground">Light</p>
              <div
                role="radiogroup"
                aria-label="Light palettes"
                className="grid grid-cols-2 gap-2 sm:grid-cols-3"
              >
                {lightPalettes.map((palette) => (
                  <PaletteCard
                    key={palette.id}
                    palette={palette}
                    selected={palette.id === activePaletteId}
                    onSelect={() => selectPalette(palette)}
                  />
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="text-[11px] font-medium text-muted-foreground">Dark</p>
              <div
                role="radiogroup"
                aria-label="Dark palettes"
                className="grid grid-cols-2 gap-2 sm:grid-cols-3"
              >
                {darkPalettes.map((palette) => (
                  <PaletteCard
                    key={palette.id}
                    palette={palette}
                    selected={palette.id === activePaletteId}
                    onSelect={() => selectPalette(palette)}
                  />
                ))}
              </div>
            </div>
          </div>
        </Field>

        <Choice<string>
          label="Terminal override"
          hint="Use a different palette for the terminal only, regardless of the palette above."
          value={terminalPaletteOverride ?? MATCH_APP}
          onChange={(next) => setTerminalOverride(next === MATCH_APP ? null : next)}
          options={overrideOptions}
        />

        <Choice<string>
          label="Editor override"
          hint="Use a different palette for the file editor only, regardless of the palette above."
          value={editorPaletteOverride ?? MATCH_APP}
          onChange={(next) => setEditorOverride(next === MATCH_APP ? null : next)}
          options={overrideOptions}
        />

        <Field
          label="Import VS Code Theme"
          hint="Reads a VS Code theme .json file and adds it as a new palette. The file never leaves this device."
        >
          <div className="flex flex-col gap-2">
            <div>
              <button
                type="button"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
                className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {importing ? 'Importing…' : 'Import VS Code Theme (.json)'}
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-label="Import VS Code Theme file"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) handleFile(file);
              }}
            />
            {importError ? <div className="text-xs text-destructive">{importError}</div> : null}
          </div>
        </Field>
      </div>
    </SettingsAccordion>
  );
}

function TitlebarTimeSettingsAccordion() {
  const showTime = useTitlebarStatusStore((s) => s.showTime);
  const setShowTime = useTitlebarStatusStore((s) => s.setShowTime);
  const clockMode = useTitlebarStatusStore((s) => s.clockMode);
  const setClockMode = useTitlebarStatusStore((s) => s.setClockMode);
  const showSeconds = useTitlebarStatusStore((s) => s.showSeconds);
  const setShowSeconds = useTitlebarStatusStore((s) => s.setShowSeconds);
  const worldClocksMode = useTitlebarStatusStore((s) => s.worldClocksMode);
  const setWorldClocksMode = useTitlebarStatusStore((s) => s.setWorldClocksMode);

  return (
    <SettingsAccordion title="Titlebar Time" icon={<LuClock className="h-4 w-4" />} defaultOpen>
      <div className="flex flex-col gap-4 p-3">
        <SettingsSwitchRow
          id="show-time"
          label="Time"
          description="Choose whether the time appears in the top center status bar."
          on={showTime}
          onToggle={(_id, next) => setShowTime(next)}
        />

        <Choice<string>
          label="Clock display mode"
          hint="Digital clock face or analogue clock in popup."
          value={clockMode}
          onChange={(v) => setClockMode(v as 'digital' | 'analogue')}
          options={[
            ['digital', 'Digital'],
            ['analogue', 'Analogue'],
          ]}
        />

        <Choice<string>
          label="World clocks style"
          hint="Clock style used for world timezone cards."
          value={worldClocksMode}
          onChange={(v) => setWorldClocksMode(v as 'digital' | 'analogue')}
          options={[
            ['digital', 'Digital'],
            ['analogue', 'Analogue'],
          ]}
        />

        <SettingsSwitchRow
          id="show-seconds"
          label="Show seconds (:ss)"
          description="Show live seconds in digital clock."
          on={showSeconds}
          onToggle={(_id, next) => setShowSeconds(next)}
        />
      </div>
    </SettingsAccordion>
  );
}

function TitlebarDateSettingsAccordion() {
  const showDate = useTitlebarStatusStore((s) => s.showDate);
  const showWeather = useTitlebarStatusStore((s) => s.showWeather);
  const setShowDate = useTitlebarStatusStore((s) => s.setShowDate);
  const setShowWeather = useTitlebarStatusStore((s) => s.setShowWeather);

  const weatherUnits = useTitlebarStatusStore((s) => s.weatherUnits);
  const setWeatherUnits = useTitlebarStatusStore((s) => s.setWeatherUnits);

  return (
    <SettingsAccordion title="Titlebar Date" icon={<LuCalendar className="h-4 w-4" />} defaultOpen>
      <div className="flex flex-col gap-4 p-3">
        <Field
          label="Titlebar Center Pill Items"
          hint="Choose which date/weather elements appear in the top center status bar."
        >
          <div className="flex flex-col">
            <SettingsSwitchRow
              id="show-date"
              label="Date"
              on={showDate}
              onToggle={(_id, next) => setShowDate(next)}
            />
            <SettingsSwitchRow
              id="show-weather"
              label="Weather & temperature"
              on={showWeather}
              onToggle={(_id, next) => setShowWeather(next)}
            />
          </div>
        </Field>

        <Choice<string>
          label="Temperature units"
          hint="Display temperature in Celsius or Fahrenheit."
          value={weatherUnits}
          onChange={(v) => setWeatherUnits(v as 'c' | 'f')}
          options={[
            ['c', 'Celsius (°C)'],
            ['f', 'Fahrenheit (°F)'],
          ]}
        />
      </div>
    </SettingsAccordion>
  );
}
