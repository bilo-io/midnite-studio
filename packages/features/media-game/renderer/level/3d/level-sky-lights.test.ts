// Phase 144 Theme C3 / E2: three's scene graph is built in node (no WebGL), so lights are read straight back.
import { Color, DirectionalLight, Fog, HemisphereLight, Scene } from 'three';
import { describe, expect, it } from 'vitest';

import { lightingFor } from './level-sky';
import { applyLevelLights, applyLighting, createSkyDome, NEUTRAL, sunOffset } from './level-sky-lights';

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

describe('level lights (Phase 144 Theme D)', () => {
  it('D2 with 20 lights and maxLights 8, 8 real lights are visible in the scene graph', async () => {
    const { PointLight } = await import('three');
    const { cull } = await import('./level-cull');
    const { SpatialGrid } = await import('./spatial-grid');
    const { presetFor } = await import('./optimisation');
    const items = Array.from({ length: 20 }, (_, i) => ({
      index: i, sel: { layerId: 1, objectId: i + 1 }, kind: 'point' as const, type: 'light', position: [i, 0, 0] as [number, number, number], yaw: 0, pitch: 0, roll: 0, scale: 1,
      size: [1, 1, 1] as [number, number, number], model: null, grounded: true, bounds: { minX: i - 1, minZ: -1, maxX: i + 1, maxZ: 1 },
      light: { intensity: 1, range: 5, color: '#ffffff' },
    }));
    const preset = { ...presetFor(1), maxLights: 8 };
    const scene = new Scene();
    const pool = Array.from({ length: 16 }, () => new PointLight('#ffffff', 0, 10, 2));
    scene.add(...pool);
    const result = cull({ items: items as never, grid: new SpatialGrid(items as never), preset, focus: [0, 0, 0], camera: [0, 5, 5], offset: 0, fovDeg: 50, viewportHeight: 800, inFrustum: () => true } as never);
    applyLevelLights(pool, items as never, result.lights, preset.maxLights);
    expect(pool.filter((l) => l.visible)).toHaveLength(8);
  });
});
