// Phase 144 Theme C agreement: the TS port equals `kit/core/sky.js` (C1, C2). vitest/jsdom: pure numbers.
import { describe, expect, it } from 'vitest';

// @ts-expect-error the kit is plain JS
import * as kit from '../../../../../../templates/media-game/kit/core/sky.js';
import { lightingFor, mixPresets, skyAtTime, sunDirection, SKY_PRESETS } from './level-sky';

const CHANNELS = (c: number): number[] => [(c >> 16) & 255, (c >> 8) & 255, c & 255];

describe('level-sky agrees with the kit', () => {
  it('C1 skyAtTime at 0, 6, 12, 18 and 21.5 h', () => {
    for (const h of [0, 6, 12, 18, 21.5]) {
      const a = skyAtTime(h), b = kit.skyAtTime(h);
      expect(a.elevation).toBeCloseTo(b.elevation, 9);
      expect(a.azimuth).toBeCloseTo(b.azimuth, 9);
      for (const k of Object.keys(b.preset)) {
        const x = (a.preset as Record<string, number>)[k]!, y = b.preset[k] as number;
        if (['zenith', 'horizon', 'ground', 'sun', 'fog', 'hemiSky', 'hemiGround'].includes(k)) CHANNELS(x).forEach((v, i) => expect(Math.abs(v - CHANNELS(y)[i]!)).toBeLessThanOrEqual(1e-9));
        else expect(x).toBeCloseTo(y, 9);
      }
    }
  });
  it('the preset table matches', () => expect(SKY_PRESETS).toEqual(kit.SKY_PRESETS));
  it('mixPresets matches', () => expect(mixPresets(SKY_PRESETS.day!, SKY_PRESETS.night!, 0.37)).toEqual(kit.mixPresets(kit.SKY_PRESETS.day, kit.SKY_PRESETS.night, 0.37)));
  it('C2 sunDirection for 100 random angles', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 100; i++) {
      const az = rnd() * Math.PI * 2, el = rnd() * Math.PI - Math.PI / 2;
      const a = sunDirection(az, el), b = kit.sunDirection(az, el);
      a.forEach((v, j) => expect(v).toBeCloseTo(b[j], 9));
    }
  });
  it('lightingFor: time of day wins over sky; sun props move only the sun', () => {
    const base = { sky: 'night' as const, timeOfDay: 12, sunAzimuth: null, sunElevation: null };
    expect(lightingFor(base).preset).toEqual(skyAtTime(12).preset);
    const sun = lightingFor({ ...base, sunAzimuth: 90, sunElevation: 45 });
    expect(sun.preset).toEqual(skyAtTime(12).preset);
    expect(sun.sunDir[0]).toBeCloseTo(Math.cos(Math.PI / 4), 9);
    expect(lightingFor({ sky: null, timeOfDay: null, sunAzimuth: null, sunElevation: null }).preset).toEqual(SKY_PRESETS.day);
  });
});
