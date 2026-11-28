// A TypeScript port of the kit's `kit/core/sky.js` (Phase 144 Theme C): the editor's 3D view lights itself the way the
// game will. `level-sky.test.ts` holds it to the kit's numbers, so the two cannot drift.
import type { LevelEnvironment } from '@midnite/studio-shared';

export type SkyPreset = {
  zenith: number; horizon: number; ground: number; sun: number; fog: number;
  hemiSky: number; hemiGround: number; hemiIntensity: number; sunIntensity: number;
  exposure: number; stars: number;
};

export const SKY_PRESETS: Record<string, SkyPreset> = {
  day: { zenith: 0x2f6fc9, horizon: 0xbfd9f2, ground: 0x6b6458, sun: 0xfff1d6, fog: 0xbfd9f2, hemiSky: 0xcfe3ff, hemiGround: 0x4a4a42, hemiIntensity: 1.2, sunIntensity: 2.6, exposure: 1, stars: 0 },
  dawn: { zenith: 0x3a4f8f, horizon: 0xf3a77b, ground: 0x4a3f3f, sun: 0xffc08a, fog: 0xe8b496, hemiSky: 0xffd5b8, hemiGround: 0x3b3340, hemiIntensity: 0.9, sunIntensity: 1.9, exposure: 1, stars: 0.15 },
  dusk: { zenith: 0x1f2a5c, horizon: 0xe0764f, ground: 0x30283a, sun: 0xff9a5c, fog: 0xa8607a, hemiSky: 0xd9a0a0, hemiGround: 0x2a2535, hemiIntensity: 0.8, sunIntensity: 1.6, exposure: 1, stars: 0.35 },
  night: { zenith: 0x05081a, horizon: 0x18233f, ground: 0x0b0e18, sun: 0x9db4ff, fog: 0x0f1626, hemiSky: 0x4a5a8a, hemiGround: 0x10131c, hemiIntensity: 0.55, sunIntensity: 0.6, exposure: 1, stars: 1 },
  overcast: { zenith: 0x8d97a3, horizon: 0xc9ced4, ground: 0x59595a, sun: 0xe9edf2, fog: 0xc0c5cb, hemiSky: 0xd8dde3, hemiGround: 0x555555, hemiIntensity: 1.3, sunIntensity: 1.0, exposure: 1, stars: 0 },
};

const COLOUR_KEYS = new Set(['zenith', 'horizon', 'ground', 'sun', 'fog', 'hemiSky', 'hemiGround']);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function mixColor(a: number, b: number, t: number): number {
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return (r << 16) | (g << 8) | bl;
}

export function mixPresets(a: SkyPreset, b: SkyPreset, t: number): SkyPreset {
  const out: Record<string, number> = {};
  for (const k of Object.keys(a) as Array<keyof SkyPreset>) out[k] = COLOUR_KEYS.has(k) ? mixColor(a[k], b[k], t) : lerp(a[k], b[k], t);
  return out as SkyPreset;
}

/** Unit vector from the world toward the sun; azimuth 0 is -Z, clockwise from above; both in radians. */
export function sunDirection(azimuth: number, elevation: number): [number, number, number] {
  const c = Math.cos(elevation);
  return [Math.sin(azimuth) * c, Math.sin(elevation), -Math.cos(azimuth) * c];
}

const TIME_KEYS: Array<[number, string]> = [[0, 'night'], [5, 'night'], [6.5, 'dawn'], [9, 'day'], [15, 'day'], [17.5, 'dusk'], [19.5, 'night'], [24, 'night']];

export function skyAtTime(hours: number): { preset: SkyPreset; elevation: number; azimuth: number } {
  const h = ((hours % 24) + 24) % 24;
  let i = 0;
  while (i < TIME_KEYS.length - 2 && h >= TIME_KEYS[i + 1]![0]) i += 1;
  const [h0, n0] = TIME_KEYS[i]!;
  const [h1, n1] = TIME_KEYS[i + 1]!;
  const t = h1 === h0 ? 0 : (h - h0) / (h1 - h0);
  const smooth = t * t * (3 - 2 * t);
  const preset = mixPresets(SKY_PRESETS[n0]!, SKY_PRESETS[n1]!, smooth);
  const day = (h - 6) / 12;
  return { preset, elevation: Math.sin(day * Math.PI) * 1.15 - 0.05, azimuth: Math.PI * (0.6 + day * 0.9) };
}

/** What the scene needs to light itself: the kit's `createEnvironment().apply()` as a pure function. */
export type SceneLighting = {
  preset: SkyPreset;
  /** Unit vector toward the sun. */
  sunDir: [number, number, number];
  /** The sun's intensity after the kit's low-sun dimming. */
  sunIntensity: number;
};

const RAD = Math.PI / 180;
/** The kit's own defaults when a game sets nothing (`createEnvironment`). */
const DEFAULT_AZIMUTH = 0.9;
const DEFAULT_ELEVATION = 0.8;

type EnvSky = Pick<LevelEnvironment, 'sky' | 'timeOfDay' | 'sunAzimuth' | 'sunElevation'>;

/** Time of day wins over `sky`; `sunAzimuth` / `sunElevation` (degrees) move the sun alone, as `applyLevel` does. */
export function lightingFor(env: EnvSky): SceneLighting {
  let preset = SKY_PRESETS[env.sky ?? 'day'] ?? SKY_PRESETS.day!;
  let el = DEFAULT_ELEVATION;
  let az = DEFAULT_AZIMUTH;
  if (typeof env.timeOfDay === 'number') {
    const t = skyAtTime(env.timeOfDay);
    preset = t.preset;
    el = t.elevation;
    az = t.azimuth;
  }
  if (typeof env.sunAzimuth === 'number' || typeof env.sunElevation === 'number') {
    az = typeof env.sunAzimuth === 'number' ? env.sunAzimuth * RAD : DEFAULT_AZIMUTH;
    el = typeof env.sunElevation === 'number' ? env.sunElevation * RAD : DEFAULT_ELEVATION;
  }
  return { preset, sunDir: sunDirection(az, Math.max(el, 0.02)), sunIntensity: preset.sunIntensity * Math.min(1, Math.max(0.15, el * 3 + 0.4)) };
}
