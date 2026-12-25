/**
 * Raw Three.js (`three@^0.187.0`) WebGL Hologram Globe renderer.
 *
 * Renders the planet in 7 lightweight layers with 1 merged draw call for all
 * 177 country fills, custom GLSL Fresnel + scanline shaders, dynamic theme
 * uniform updates, `webglcontextlost` recovery, and full GPU disposal.
 */

import type { Iso2Code } from '@midnite/studio-shared';
import * as THREE from 'three';

import {
  GLOBE_CAMERA_FOV_DEG,
  GLOBE_CAMERA_Z,
  latLonToVec3,
  subdivideBorderRing,
  subdivideSphereTriangles,
  triangulatePolygon2D,
} from '../core/geo-math';
import type { GlobePalette } from '../core/palette';
import type { DecodedCountryGeometry } from '../core/topo-decode';
import type { GlobeFrameState, GlobeRenderBackend, ResolvedCountryStyle } from './types';

type VertexRange = { start: number; count: number };

const OCEAN_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = position;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform float uBaseAlpha;
  uniform vec3 uFresnelInner;
  uniform vec3 uFresnelOuter;
  uniform float uFresnelPower;
  uniform float uScanlineAlpha;
  uniform float uTime;

  varying vec3 vNormalView;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, uFresnelPower);

    vec3 rimColor = mix(uFresnelInner, uFresnelOuter, fresnel);
    float scan = 0.5 + 0.5 * sin(vLocalPos.y * 95.0 - uTime * 1.4);
    float scanStrength = scan * uScanlineAlpha * (0.35 + 0.65 * fresnel);

    vec3 color = mix(uBaseColor, rimColor, clamp(fresnel * 0.85, 0.0, 1.0)) + rimColor * scanStrength;
    float alpha = clamp(uBaseAlpha + fresnel * 0.2, 0.0, 0.98);
    gl_FragColor = vec4(color, alpha);
  }
`;

const ATMOSPHERE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ATMOSPHERE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uAlpha;

  varying vec3 vNormalView;
  varying vec3 vViewPos;

  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    // BackSide normals point inward; invert to compute outer silhouette falloff.
    float rim = clamp(0.65 - dot(-N, V), 0.0, 1.0);
    float glow = pow(rim, 2.2) * uAlpha;
    gl_FragColor = vec4(uColor, glow);
  }
`;

const LAND_VERTEX_SHADER = /* glsl */ `
  attribute vec4 aColor;
  varying vec4 vColor;
  varying float vFacing;

  void main() {
    vColor = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vec3 N = normalize(normalMatrix * normalize(position));
    vec3 V = normalize(-mvPos.xyz);
    vFacing = clamp(dot(N, V), 0.0, 1.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const LAND_FRAGMENT_SHADER = /* glsl */ `
  varying vec4 vColor;
  varying float vFacing;

  void main() {
    float boost = 0.78 + 0.26 * vFacing;
    gl_FragColor = vec4(vColor.rgb * boost, vColor.a);
  }
`;

const BORDER_VERTEX_SHADER = /* glsl */ `
  attribute vec4 aColor;
  varying vec4 vColor;

  void main() {
    vColor = aColor;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BORDER_FRAGMENT_SHADER = /* glsl */ `
  varying vec4 vColor;

  void main() {
    gl_FragColor = vColor;
  }
`;

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function buildGraticuleGeometry(radius: number): {
  geometry: THREE.BufferGeometry;
  majorMask: Uint8Array;
} {
  const positions: number[] = [];
  const majorFlags: number[] = [];

  // Parallels every 15 deg from -75 to +75
  for (let lat = -75; lat <= 75; lat += 15) {
    const isMajor = lat === 0 ? 1 : 0;
    for (let lon = -180; lon < 180; lon += 6) {
      const a = latLonToVec3(lat, lon, radius);
      const b = latLonToVec3(lat, lon + 6, radius);
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      majorFlags.push(isMajor, isMajor);
    }
  }

  // Meridians every 15 deg from -180 to +165
  for (let lon = -180; lon < 180; lon += 15) {
    const isMajor = lon === 0 ? 1 : 0;
    for (let lat = -84; lat < 84; lat += 6) {
      const a = latLonToVec3(lat, lon, radius);
      const b = latLonToVec3(lat + 6, lon, radius);
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      majorFlags.push(isMajor, isMajor);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 4), 4));
  return { geometry, majorMask: Uint8Array.from(majorFlags) };
}

function buildMergedLandAndBorders(geometries: readonly DecodedCountryGeometry[]) {
  const fillPositions: number[] = [];
  const fillRanges = new Map<Iso2Code, VertexRange>();

  const borderPositions: number[] = [];
  const borderRanges = new Map<Iso2Code, VertexRange>();

  for (const country of geometries) {
    const fillStart = fillPositions.length / 3;
    const borderStart = borderPositions.length / 3;

    for (const poly of country.polygons) {
      const tris2d = triangulatePolygon2D(poly);
      const sphereTris = tris2d.map(
        ([a, b, c]) =>
          [
            latLonToVec3(a[1], a[0], 1),
            latLonToVec3(b[1], b[0], 1),
            latLonToVec3(c[1], c[0], 1),
          ] as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]],
      );
      const subVerts = subdivideSphereTriangles(sphereTris, 1.003, 6, 4);
      for (const v of subVerts) {
        fillPositions.push(v[0], v[1], v[2]);
      }

      const outerSegs = subdivideBorderRing(poly.outer, 1.005, 6);
      for (const v of outerSegs) {
        borderPositions.push(v[0], v[1], v[2]);
      }
      for (const hole of poly.holes) {
        const holeSegs = subdivideBorderRing(hole, 1.005, 6);
        for (const v of holeSegs) {
          borderPositions.push(v[0], v[1], v[2]);
        }
      }
    }

    const fillCount = fillPositions.length / 3 - fillStart;
    if (fillCount > 0) fillRanges.set(country.iso2, { start: fillStart, count: fillCount });
    const borderCount = borderPositions.length / 3 - borderStart;
    if (borderCount > 0) borderRanges.set(country.iso2, { start: borderStart, count: borderCount });
  }

  const landGeometry = new THREE.BufferGeometry();
  landGeometry.setAttribute('position', new THREE.Float32BufferAttribute(fillPositions, 3));
  const landColors = new Float32Array((fillPositions.length / 3) * 4);
  landGeometry.setAttribute('aColor', new THREE.BufferAttribute(landColors, 4));

  const borderGeometry = new THREE.BufferGeometry();
  borderGeometry.setAttribute('position', new THREE.Float32BufferAttribute(borderPositions, 3));
  const borderColors = new Float32Array((borderPositions.length / 3) * 4);
  borderGeometry.setAttribute('aColor', new THREE.BufferAttribute(borderColors, 4));

  return {
    landGeometry,
    landColors,
    fillRanges,
    borderGeometry,
    borderColors,
    borderRanges,
  };
}

export function createGlobeWebGLRenderer(
  canvas: HTMLCanvasElement,
  geometries: readonly DecodedCountryGeometry[],
  centroidByIso2: ReadonlyMap<Iso2Code, readonly [lat: number, lon: number]>,
  initialPalette: GlobePalette,
  onContextLost?: () => void,
  onContextRestored?: () => void,
): GlobeRenderBackend | null {
  if (
    typeof WebGLRenderingContext === 'undefined' &&
    typeof WebGL2RenderingContext === 'undefined'
  ) {
    return null;
  }
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(GLOBE_CAMERA_FOV_DEG, 1, 0.1, 20);
  camera.position.set(0, 0, GLOBE_CAMERA_Z);

  const globeGroup = new THREE.Group();
  scene.add(globeGroup);

  // 1. Ocean sphere with Fresnel + scanline shader
  const oceanGeo = new THREE.SphereGeometry(1.0, 56, 40);
  const oceanMat = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERTEX_SHADER,
    fragmentShader: OCEAN_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uBaseColor: { value: new THREE.Color(initialPalette.oceanBase) },
      uBaseAlpha: { value: initialPalette.oceanAlpha },
      uFresnelInner: { value: new THREE.Color(initialPalette.fresnelInner) },
      uFresnelOuter: { value: new THREE.Color(initialPalette.fresnelOuter) },
      uFresnelPower: { value: initialPalette.fresnelPower },
      uScanlineAlpha: { value: initialPalette.scanlineAlpha },
      uTime: { value: 0 },
    },
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  globeGroup.add(oceanMesh);

  // 2. Outer atmosphere halo (BackSide)
  const atmoGeo = new THREE.SphereGeometry(1.075, 48, 32);
  const atmoMat = new THREE.ShaderMaterial({
    vertexShader: ATMOSPHERE_VERTEX_SHADER,
    fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: initialPalette.isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uColor: { value: new THREE.Color(initialPalette.atmosphereColor) },
      uAlpha: { value: initialPalette.atmosphereAlpha },
    },
  });
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  scene.add(atmoMesh);

  // 3. Geodesic graticule
  const graticule = buildGraticuleGeometry(1.002);
  const graticuleMat = new THREE.ShaderMaterial({
    vertexShader: BORDER_VERTEX_SHADER,
    fragmentShader: BORDER_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
  const graticuleLines = new THREE.LineSegments(graticule.geometry, graticuleMat);
  globeGroup.add(graticuleLines);

  // 4 & 5. Merged country fills & borders
  const merged = buildMergedLandAndBorders(geometries);
  const landMat = new THREE.ShaderMaterial({
    vertexShader: LAND_VERTEX_SHADER,
    fragmentShader: LAND_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const landMesh = new THREE.Mesh(merged.landGeometry, landMat);
  globeGroup.add(landMesh);

  const borderMat = new THREE.ShaderMaterial({
    vertexShader: BORDER_VERTEX_SHADER,
    fragmentShader: BORDER_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
  const borderLines = new THREE.LineSegments(merged.borderGeometry, borderMat);
  globeGroup.add(borderLines);

  // 6. Elevated highlight border layer (preallocated reusable buffer -> zero GPU leak on hover)
  let highlightCapacity = 4096;
  let highlightGeo = new THREE.BufferGeometry();
  let highlightPosBuf = new Float32Array(highlightCapacity * 3);
  let highlightColBuf = new Float32Array(highlightCapacity * 4);
  let highlightPosAttr = new THREE.BufferAttribute(highlightPosBuf, 3);
  highlightPosAttr.setUsage(THREE.DynamicDrawUsage);
  let highlightColAttr = new THREE.BufferAttribute(highlightColBuf, 4);
  highlightColAttr.setUsage(THREE.DynamicDrawUsage);
  highlightGeo.setAttribute('position', highlightPosAttr);
  highlightGeo.setAttribute('aColor', highlightColAttr);
  highlightGeo.setDrawRange(0, 0);
  const highlightLines = new THREE.LineSegments(highlightGeo, borderMat);
  globeGroup.add(highlightLines);

  // 7. Hotspot pulse rings (diffed by ISO2 so hovering never churns materials or resets phases)
  const pulseGroup = new THREE.Group();
  globeGroup.add(pulseGroup);
  const pulseRingBaseGeo = new THREE.RingGeometry(0.018, 0.028, 28);
  const pulseMap = new Map<
    Iso2Code,
    { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number; colorHex: string }
  >();
  let nextPulsePhase = 0;

  const geometryByIso2 = new Map(geometries.map((g) => [g.iso2, g]));

  let palette = initialPalette;
  let width = 300;
  let height = 300;
  let contextLost = false;
  let lastStyles: ReadonlyMap<Iso2Code, ResolvedCountryStyle> = new Map();

  const applyGraticuleColors = () => {
    const [r, g, b] = hexToRgb(palette.graticuleColor);
    const attr = graticule.geometry.getAttribute('aColor') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < graticule.majorMask.length; i++) {
      const a = graticule.majorMask[i] ? palette.graticuleMajorAlpha : palette.graticuleAlpha;
      const off = i * 4;
      arr[off] = r;
      arr[off + 1] = g;
      arr[off + 2] = b;
      arr[off + 3] = a;
    }
    attr.needsUpdate = true;
  };

  const clearPulses = () => {
    for (const item of pulseMap.values()) {
      pulseGroup.remove(item.mesh);
      item.mat.dispose();
    }
    pulseMap.clear();
  };

  const updateHighlightBuffer = (hiPos: number[], hiCol: number[]) => {
    const vertCount = hiPos.length / 3;
    if (vertCount > highlightCapacity) {
      highlightCapacity = Math.max(vertCount * 2, highlightCapacity * 2);
      const nextGeo = new THREE.BufferGeometry();
      highlightPosBuf = new Float32Array(highlightCapacity * 3);
      highlightColBuf = new Float32Array(highlightCapacity * 4);
      highlightPosAttr = new THREE.BufferAttribute(highlightPosBuf, 3);
      highlightPosAttr.setUsage(THREE.DynamicDrawUsage);
      highlightColAttr = new THREE.BufferAttribute(highlightColBuf, 4);
      highlightColAttr.setUsage(THREE.DynamicDrawUsage);
      nextGeo.setAttribute('position', highlightPosAttr);
      nextGeo.setAttribute('aColor', highlightColAttr);
      highlightLines.geometry = nextGeo;
      highlightGeo.dispose();
      highlightGeo = nextGeo;
    }
    highlightPosBuf.set(hiPos);
    highlightColBuf.set(hiCol);
    highlightPosAttr.needsUpdate = true;
    highlightColAttr.needsUpdate = true;
    highlightGeo.setDrawRange(0, vertCount);
  };

  const applyCountryStyles = (styles: ReadonlyMap<Iso2Code, ResolvedCountryStyle>) => {
    lastStyles = styles;
    const defaultLandRgb = hexToRgb(palette.landBase);
    const defaultBorderRgb = hexToRgb(palette.borderBase);

    for (const [iso2, range] of merged.fillRanges) {
      const st = styles.get(iso2);
      const [r, g, b] = st ? hexToRgb(st.fillHex) : defaultLandRgb;
      const a = st ? st.fillAlpha : palette.landAlpha;
      for (let i = range.start; i < range.start + range.count; i++) {
        const off = i * 4;
        merged.landColors[off] = r;
        merged.landColors[off + 1] = g;
        merged.landColors[off + 2] = b;
        merged.landColors[off + 3] = a;
      }
    }
    (merged.landGeometry.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;

    for (const [iso2, range] of merged.borderRanges) {
      const st = styles.get(iso2);
      const [r, g, b] = st ? hexToRgb(st.borderHex) : defaultBorderRgb;
      const a = st ? st.borderAlpha : palette.borderAlpha;
      for (let i = range.start; i < range.start + range.count; i++) {
        const off = i * 4;
        merged.borderColors[off] = r;
        merged.borderColors[off + 1] = g;
        merged.borderColors[off + 2] = b;
        merged.borderColors[off + 3] = a;
      }
    }
    (merged.borderGeometry.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;

    // Update elevated border highlight in-place and diff pulse rings by ISO2
    const hiPos: number[] = [];
    const hiCol: number[] = [];
    const desiredPulses = new Map<Iso2Code, string>();

    for (const [iso2, st] of styles) {
      if (st.hovered || st.selected) {
        const geo = geometryByIso2.get(iso2);
        if (geo) {
          const [r, g, b] = hexToRgb(st.hovered ? palette.borderHover : palette.borderSelected);
          for (const poly of geo.polygons) {
            const segs = subdivideBorderRing(poly.outer, 1.008, 6);
            for (const v of segs) {
              hiPos.push(v[0], v[1], v[2]);
              hiCol.push(r, g, b, 1.0);
            }
          }
        }
      }
      if (st.pulse) {
        desiredPulses.set(iso2, st.fillHex);
      }
    }

    updateHighlightBuffer(hiPos, hiCol);

    // Remove pulses that are no longer active
    for (const [iso2, item] of pulseMap) {
      if (!desiredPulses.has(iso2)) {
        pulseGroup.remove(item.mesh);
        item.mat.dispose();
        pulseMap.delete(iso2);
      }
    }

    // Add newly pulsing countries or update existing colors without recreating materials
    const zAxis = new THREE.Vector3(0, 0, 1);
    for (const [iso2, fillHex] of desiredPulses) {
      const existing = pulseMap.get(iso2);
      if (existing) {
        if (existing.colorHex !== fillHex) {
          existing.mat.color.set(fillHex);
          existing.colorHex = fillHex;
        }
        continue;
      }
      const anchor = centroidByIso2.get(iso2);
      if (!anchor) continue;
      const [vx, vy, vz] = latLonToVec3(anchor[0], anchor[1], 1.009);
      const normal = new THREE.Vector3(vx, vy, vz).normalize();
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(fillHex),
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(pulseRingBaseGeo, mat);
      mesh.position.set(vx, vy, vz);
      mesh.quaternion.setFromUnitVectors(zAxis, normal);
      pulseGroup.add(mesh);
      pulseMap.set(iso2, { mesh, mat, phase: nextPulsePhase, colorHex: fillHex });
      nextPulsePhase += 0.65;
    }
  };

  applyGraticuleColors();
  applyCountryStyles(lastStyles);

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    onContextLost?.();
  };
  const handleContextRestored = () => {
    contextLost = false;
    onContextRestored?.();
  };
  canvas.addEventListener('webglcontextlost', handleContextLost);
  canvas.addEventListener('webglcontextrestored', handleContextRestored);

  return {
    kind: 'webgl',
    resize(nextWidth, nextHeight, dpr) {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      renderer.setPixelRatio(Math.min(dpr, 2));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    setTheme(nextPalette) {
      palette = nextPalette;
      oceanMat.uniforms['uBaseColor']!.value.set(palette.oceanBase);
      oceanMat.uniforms['uBaseAlpha']!.value = palette.oceanAlpha;
      oceanMat.uniforms['uFresnelInner']!.value.set(palette.fresnelInner);
      oceanMat.uniforms['uFresnelOuter']!.value.set(palette.fresnelOuter);
      oceanMat.uniforms['uFresnelPower']!.value = palette.fresnelPower;
      oceanMat.uniforms['uScanlineAlpha']!.value = palette.scanlineAlpha;
      atmoMat.uniforms['uColor']!.value.set(palette.atmosphereColor);
      atmoMat.uniforms['uAlpha']!.value = palette.atmosphereAlpha;
      atmoMat.blending = palette.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
      atmoMat.needsUpdate = true;
      applyGraticuleColors();
      applyCountryStyles(lastStyles);
    },
    setCountryStyles(styles) {
      applyCountryStyles(styles);
    },
    render(frame: GlobeFrameState) {
      if (contextLost) return;
      const aspect = width / height;
      camera.zoom = frame.zoom * Math.min(1, aspect);
      camera.updateProjectionMatrix();

      globeGroup.quaternion.set(
        frame.quaternion[0],
        frame.quaternion[1],
        frame.quaternion[2],
        frame.quaternion[3],
      );
      oceanMat.uniforms['uTime']!.value = frame.reducedMotion ? 0 : frame.timeSec;

      for (const item of pulseMap.values()) {
        if (frame.reducedMotion) {
          item.mesh.scale.setScalar(1.0);
          item.mat.opacity = 0.55;
        } else {
          const cycle = (frame.timeSec * 0.75 + item.phase) % 1;
          item.mesh.scale.setScalar(0.8 + cycle * 1.9);
          item.mat.opacity = (1 - cycle) * 0.75;
        }
      }

      renderer.render(scene, camera);
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      clearPulses();
      pulseRingBaseGeo.dispose();
      oceanGeo.dispose();
      oceanMat.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      graticule.geometry.dispose();
      graticuleMat.dispose();
      merged.landGeometry.dispose();
      landMat.dispose();
      merged.borderGeometry.dispose();
      borderMat.dispose();
      highlightGeo.dispose();
      renderer.dispose();
    },
  };
}
