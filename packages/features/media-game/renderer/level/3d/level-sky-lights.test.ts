// Phase 144 Theme C3 / E2: three's scene graph is built in node (no WebGL), so lights are read straight back.
import { Color, DirectionalLight, Fog, HemisphereLight, Scene } from 'three';
import { describe, expect, it } from 'vitest';

import { lightingFor } from './level-sky';
import { applyLighting, createSkyDome, NEUTRAL, sunOffset } from './level-sky-lights';

const rig = () => {
  const scene = new Scene();
  const hemi = new HemisphereLight('#dfe7f5', '#3a3326', 0.9);
  const sun = new DirectionalLight('#ffffff', 1.4);
  const dome = createSkyDome();
  const fog = new Fog('#1d1f24', 10, 20);
  scene.add(hemi, sun, dome);
  return { scene, targets: { hemi, sun, dome, fog, background: new Color('#1d1f24') } };
};

describe('applyLighting', () => {
  it('lights from the environment, then Unlit restores the neutral lights (C3)', () => {
    const { scene, targets } = rig();
    applyLighting(targets, lightingFor({ sky: 'night', timeOfDay: null, sunAzimuth: null, sunElevation: null }));
    expect(targets.dome.visible).toBe(true);
    expect(targets.hemi.intensity).toBe(0.55);
    expect(targets.sun.color.getHex()).toBe(0x9db4ff);
    applyLighting(targets, null);
    expect(targets.dome.visible).toBe(false);
    expect(targets.hemi.intensity).toBe(NEUTRAL.hemiIntensity);
    expect(targets.hemi.color.getHexString()).toBe('dfe7f5');
    expect(targets.sun.intensity).toBe(NEUTRAL.sunIntensity);
    expect(targets.sun.color.getHexString()).toBe('ffffff');
    expect(targets.fog.color.getHexString()).toBe('1d1f24');
    expect(scene.getObjectByName('sky')).toBe(targets.dome);
  });
  it('the sun sits along its direction when lit, at the neutral offset otherwise', () => {
    const l = lightingFor({ sky: 'day', timeOfDay: null, sunAzimuth: 0, sunElevation: 90 });
    expect(sunOffset(l)[1]).toBeCloseTo(100, 6);
    expect(sunOffset(null)).toEqual([40, 80, 30]);
  });
});

describe('shadows (Phase 144 Theme E)', () => {
  it('E2 a sun that casts shadows casts them only when the toggle and the preset allow', async () => {
    const { shadowsOn, presetFor } = await import('./optimisation');
    expect(shadowsOn(presetFor(1), true)).toBe(true);
    expect(shadowsOn(presetFor(1), false)).toBe(false);
    expect(shadowsOn(presetFor(4), true)).toBe(false);
  });
});
