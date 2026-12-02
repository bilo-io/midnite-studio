import { defineSetting, settingEnum, type SettingSpec } from '../setting-spec';

/** Settings ▸ Media. */
export const MEDIA_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'mediaExportDir',
    label: 'Export folder',
    aliases: ['media export folder'],
    help: 'Where the export save dialog starts.',
    page: 'media',
    section: 'general',
    // Chosen with a folder picker; a path is not something to dictate.
    value: { kind: 'text', max: 4096, nullable: true },
    default: null,
    example: null,
  }),
  defineSetting({
    key: 'mapUnits',
    label: 'Measurement units',
    aliases: ['map units', 'measurement units'],
    help: 'How the map measure tools print distance and area.',
    page: 'media',
    section: 'maps',
    value: settingEnum({ metric: 'Metric (m, km)', imperial: 'Imperial (ft, mi)' }),
    default: 'metric',
    example: 'use imperial map units',
  }),
];
