// Applies a `SceneLighting` to the editor's lights and sky dome (Phase 144 Theme C). Plain three, so a node test can
// build a scene and read the graph back; `null` is the neutral editing light (the "Unlit" view).
import { BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, ShaderMaterial, SphereGeometry, Vector3, type PointLight } from 'three';

import type { SceneLighting } from './level-sky';
import type { WorldItem } from './level-world';

export const NEUTRAL = { hemiSky: '#dfe7f5', hemiGround: '#3a3326', hemiIntensity: 0.9, sunColour: '#ffffff', sunIntensity: 1.4, background: '#1d1f24' } as const;
/** The neutral sun's offset from the focus, in metres. */
export const NEUTRAL_SUN: readonly [number, number, number] = [40, 80, 30];

const VERT = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position.z = gl_Position.w * 0.9999;
  }`;
const FRAG = `
  uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSunColor; uniform vec3 uSunDir;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float up = d.y;
    vec3 col = up >= 0.0 ? mix(uHorizon, uZenith, pow(clamp(up, 0.0, 1.0), 0.55)) : mix(uHorizon, uGround, pow(clamp(-up, 0.0, 1.0), 0.4));
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(s, 600.0) * 3.0 + pow(s, 24.0) * 0.35 + pow(s, 4.0) * 0.08);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** The gradient dome: zenith to horizon to ground, with the sun's glow. Follows the camera; hidden when unlit. */
export function createSkyDome(radius = 400): Mesh<SphereGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    uniforms: { uZenith: { value: new Color() }, uHorizon: { value: new Color() }, uGround: { value: new Color() }, uSunColor: { value: new Color() }, uSunDir: { value: new Vector3(0, 1, 0) } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new Mesh(new SphereGeometry(radius, 32, 16), material);
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  dome.name = 'sky';
  dome.visible = false;
  dome.raycast = () => undefined;
  return dome;
}

export type LightingTargets = {
  hemi: HemisphereLight;
  sun: DirectionalLight;
  dome: Mesh<SphereGeometry, ShaderMaterial>;
  fog: Fog | null;
  background: Color;
};

/** Lights the scene from `lighting`, or restores the neutral lights when it is null. */
export function applyLighting(t: LightingTargets, lighting: SceneLighting | null): void {
  if (!lighting) {
    t.hemi.color.set(NEUTRAL.hemiSky);
    t.hemi.groundColor.set(NEUTRAL.hemiGround);
    t.hemi.intensity = NEUTRAL.hemiIntensity;
    t.sun.color.set(NEUTRAL.sunColour);
    t.sun.intensity = NEUTRAL.sunIntensity;
    t.dome.visible = false;
    t.background.set(NEUTRAL.background);
    t.fog?.color.set(NEUTRAL.background);
    return;
  }
  const p = lighting.preset;
  t.hemi.color.setHex(p.hemiSky);
  t.hemi.groundColor.setHex(p.hemiGround);
  t.hemi.intensity = p.hemiIntensity;
  t.sun.color.setHex(p.sun);
  t.sun.intensity = lighting.sunIntensity;
  const u = t.dome.material.uniforms;
  u.uZenith!.value.setHex(p.zenith);
  u.uHorizon!.value.setHex(p.horizon);
  u.uGround!.value.setHex(p.ground);
  u.uSunColor!.value.setHex(p.sun);
  u.uSunDir!.value.set(...lighting.sunDir);
  t.dome.visible = true;
  t.background.setHex(p.fog);
  t.fog?.color.setHex(p.fog);
}

/** Where the sun sits for a focus: along its direction when lit, the fixed neutral offset otherwise. */
export function sunOffset(lighting: SceneLighting | null, distance = 100): [number, number, number] {
  return lighting ? [lighting.sunDir[0] * distance, lighting.sunDir[1] * distance, lighting.sunDir[2] * distance] : [...NEUTRAL_SUN];
}

const cssColour = (c: string): string => (/^#[0-9a-f]{8}$/i.test(c) ? `#${c.slice(3)}` : c);

/** Lights the pooled point lights from the nearest level lights, at most `max` (the preset's `maxLights`); the rest are hidden. */
export function applyLevelLights(pool: readonly PointLight[], items: readonly WorldItem[], nearest: readonly number[], max: number): void {
  pool.forEach((light, i) => {
    const item = i < max ? items[nearest[i] ?? -1] : undefined;
    if (!item?.light) {
      light.visible = false;
      return;
    }
    light.visible = true;
    light.position.set(item.position[0], item.position[1] + item.size[1], item.position[2]);
    light.color.set(cssColour(item.light.color));
    light.intensity = item.light.intensity * 20;
    light.distance = item.light.range;
  });
}
