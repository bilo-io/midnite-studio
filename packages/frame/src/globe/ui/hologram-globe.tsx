/**
 * Reusable Layer-1 3D Hologram Arcball Globe component (`@midnite/studio-frame/globe`).
 *
 * Features:
 * - True Shoemake virtual-sphere quaternion arcball (zero gimbal lock) + inertia
 * - WebGL Three.js Fresnel/scanline hologram planet with automatic 2D Canvas fallback
 * - Exact spherical raycast country picking over vendored Natural Earth 1:110m borders
 * - Independent per-country highlight styles, front-hemisphere annotations, portaled tooltips
 * - Search + 4-dimension multi-select filtering (countries, continents, hemispheres, blocs)
 * - Reduced-motion & window-blur gated demand-driven rAF loop
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  LuMinus,
  LuOrbit,
  LuPause,
  LuPin,
  LuPlus,
  LuRotateCcw,
} from 'react-icons/lu';
import type { GlobeAnnotation, Iso2Code } from '@midnite/studio-shared';

import { isReducedMotion } from '../../lib/reduced-motion';
import { useWindowFocused } from '../../lib/use-window-focus';
import {
  layoutGlobeAnnotations,
  type ProjectedAnnotation,
} from '../core/annotation-layout';
import {
  clampZoom,
  easeOutCubic,
  lookAtLatLon,
  multiplyQuat,
  normalizeQuat,
  nudgeArcball,
  quatFromAxisAngle,
  rotateArcball,
  slerpQuat,
  stepInertia,
  type Quat,
  type Vec3,
} from '../core/arcball';
import {
  COUNTRY_BY_ISO2,
  COUNTRY_CATALOG,
  type CountryMeta,
} from '../core/country-catalog';
import {
  EMPTY_GLOBE_FILTERS,
  evaluateGlobeFilters,
  type GlobeFilterState,
} from '../core/filter-engine';
import {
  globeScreenRadiusPx,
  raycastGlobeLatLon,
} from '../core/geo-math';
import {
  heatColorForIntensity,
  isDocumentDarkTheme,
  resolveGlobePalette,
  type GlobePalette,
} from '../core/palette';
import { pickCountryAtLatLon } from '../core/topo-decode';
import { getCountryCentroidMap, getWorldGeometries } from '../core/world-data';
import { createGlobeCanvas2DRenderer } from '../renderers/globe-canvas2d';
import { createGlobeWebGLRenderer } from '../renderers/globe-webgl';
import type {
  CountryHighlightStyle,
  GlobeRenderBackend,
  ResolvedCountryStyle,
} from '../renderers/types';
import { GlobeAnnotations } from './globe-annotations';
import { GlobeFilterHud } from './globe-filter-hud';
import { GlobeTooltip } from './globe-tooltip';

export type HologramGlobeProps = {
  filters?: GlobeFilterState;
  onFiltersChange?: (next: GlobeFilterState) => void;
  countryStyles?: Readonly<Partial<Record<Iso2Code, CountryHighlightStyle>>>;
  annotations?: readonly GlobeAnnotation[];
  activeCountry?: Iso2Code | null;
  onSelectCountry?: (country: CountryMeta | null) => void;
  onHoverCountry?: (country: CountryMeta | null) => void;
  renderTooltipExtra?: (country: CountryMeta) => ReactNode;
  scrollZoom?: 'always' | 'focused-or-pinch' | 'pinch-only';
  autoRotate?: boolean;
  density?: 'compact' | 'expanded';
  showFilterHud?: boolean;
  legend?: ReactNode;
  className?: string;
};

/** Default orientation shows Europe / Africa / Americas nicely centered. */
const DEFAULT_GLOBE_QUAT: Quat = lookAtLatLon(22, 12);
const AUTO_ROTATE_RAD_PER_SEC = 0.085;
const FLY_DURATION_MS = 550;

export function HologramGlobe({
  filters: controlledFilters,
  onFiltersChange,
  countryStyles,
  annotations = [],
  activeCountry = null,
  onSelectCountry,
  onHoverCountry,
  renderTooltipExtra,
  scrollZoom = 'focused-or-pinch',
  autoRotate: initialAutoRotate = true,
  density = 'compact',
  showFilterHud = true,
  legend,
  className = '',
}: HologramGlobeProps) {
  const [uncontrolledFilters, setUncontrolledFilters] = useState<GlobeFilterState>(EMPTY_GLOBE_FILTERS);
  const filters = controlledFilters ?? uncontrolledFilters;
  const setFilters = useCallback(
    (next: GlobeFilterState) => {
      if (controlledFilters === undefined) setUncontrolledFilters(next);
      onFiltersChange?.(next);
    },
    [controlledFilters, onFiltersChange],
  );

  const filterResult = useMemo(
    () => evaluateGlobeFilters(COUNTRY_CATALOG, filters),
    [filters],
  );

  const geometries = useMemo(() => getWorldGeometries(), []);
  const centroidMap = useMemo(() => getCountryCentroidMap(), []);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const backendRef = useRef<GlobeRenderBackend | null>(null);

  const [isDark, setIsDark] = useState<boolean>(() => isDocumentDarkTheme());
  const palette: GlobePalette = useMemo(() => resolveGlobePalette(isDark), [isDark]);

  const [size, setSize] = useState<{ width: number; height: number }>({ width: 320, height: 280 });
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const windowFocused = useWindowFocused();
  const [autoSpin, setAutoSpin] = useState(initialAutoRotate);
  const [showPins, setShowPins] = useState(true);
  const [hoveredCountry, setHoveredCountry] = useState<CountryMeta | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [projectedPins, setProjectedPins] = useState<ProjectedAnnotation[]>([]);
  const [scrollHint, setScrollHint] = useState(false);
  const [rendererKind, setRendererKind] = useState<'webgl' | 'canvas2d'>('canvas2d');
  const [webglDisabled, setWebglDisabled] = useState(false);

  // Mutable animation state kept off React render loop for 60fps smoothness
  const quatRef = useRef<Quat>(DEFAULT_GLOBE_QUAT);
  const zoomRef = useRef<number>(1);
  const draggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number; time: number }>({ x: 0, y: 0, time: 0 });
  const prevPointerRef = useRef<{ x: number; y: number; time: number }>({ x: 0, y: 0, time: 0 });
  const inertiaRef = useRef<{ axis: Vec3; speed: number; active: boolean }>({
    axis: [0, 1, 0],
    speed: 0,
    active: false,
  });
  const flyRef = useRef<{
    startQ: Quat;
    targetQ: Quat;
    startZoom: number;
    targetZoom: number;
    startTime: number;
    active: boolean;
  }>({
    startQ: DEFAULT_GLOBE_QUAT,
    targetQ: DEFAULT_GLOBE_QUAT,
    startZoom: 1,
    targetZoom: 1,
    startTime: 0,
    active: false,
  });
  const dirtyRef = useRef(true);
  const rafIdRef = useRef(0);
  const lastFrameNowRef = useRef(0);
  const lastPinSyncRef = useRef(0);
  const scheduleFrameRef = useRef<() => void>(() => undefined);
  const scrollHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  const activeCountryRef = useRef(activeCountry);
  activeCountryRef.current = activeCountry;
  const hoveredIsoRef = useRef<Iso2Code | null>(null);
  hoveredIsoRef.current = hoveredCountry?.iso2 ?? null;
  const showPinsRef = useRef(showPins);
  showPinsRef.current = showPins;
  const densityRef = useRef(density);
  densityRef.current = density;

  // Observe dark/light theme changes on <html>
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(() => {
      setIsDark(isDocumentDarkTheme());
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  // Resolve per-country styles whenever data, filters, hover, selection, or theme change
  const resolvedStyles = useMemo(() => {
    const map = new Map<Iso2Code, ResolvedCountryStyle>();
    const hoveredIso = hoveredCountry?.iso2 ?? null;
    for (const country of COUNTRY_CATALOG) {
      const iso2 = country.iso2;
      const custom = countryStyles?.[iso2];
      const isMatched = filterResult.matched.has(iso2);
      const dimmed = filterResult.filterActive && !isMatched;
      const hovered = hoveredIso === iso2;
      const selected = activeCountry === iso2;

      let fillHex = dimmed ? palette.landDimmed : palette.landBase;
      let fillAlpha = dimmed ? palette.landDimmedAlpha : palette.landAlpha;
      let borderHex = palette.borderBase;
      let borderAlpha = dimmed ? palette.borderAlpha * 0.45 : palette.borderAlpha;

      if (!dimmed && custom) {
        if (custom.fill) {
          fillHex = custom.fill;
          fillAlpha = custom.fillOpacity ?? 0.72;
        } else if (custom.intensity !== undefined && custom.intensity > 0) {
          fillHex = heatColorForIntensity(custom.intensity, palette);
          fillAlpha = custom.fillOpacity ?? (0.55 + custom.intensity * 0.3);
        }
        if (custom.borderColor) {
          borderHex = custom.borderColor;
          borderAlpha = 0.85;
        }
      } else if (!dimmed && filterResult.filterActive) {
        fillAlpha = Math.min(0.82, fillAlpha + 0.14);
        borderAlpha = Math.min(0.9, borderAlpha + 0.25);
      }

      map.set(iso2, {
        fillHex,
        fillAlpha,
        borderHex,
        borderAlpha,
        pulse: Boolean(!dimmed && custom?.pulse),
        hovered,
        selected,
      });
    }
    return map;
  }, [countryStyles, filterResult, hoveredCountry, activeCountry, palette]);

  const resolvedStylesRef = useRef(resolvedStyles);
  resolvedStylesRef.current = resolvedStyles;

  const hasPulse = useMemo(() => {
    for (const st of resolvedStyles.values()) {
      if (st.pulse) return true;
    }
    return false;
  }, [resolvedStyles]);

  const syncAnnotations = useCallback(() => {
    if (!showPinsRef.current || annotationsRef.current.length === 0) {
      setProjectedPins((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const { width, height } = sizeRef.current;
    const next = layoutGlobeAnnotations({
      annotations: annotationsRef.current,
      centroidByIso2: centroidMap,
      quaternion: quatRef.current,
      width,
      height,
      zoom: zoomRef.current,
      activeCountry: activeCountryRef.current,
      hoveredCountry: hoveredIsoRef.current,
      maxPins: densityRef.current === 'expanded' ? 20 : 8,
    });
    setProjectedPins(next);
  }, [centroidMap]);

  // Mount WebGL renderer (or fresh 2D Canvas fallback after webglcontextlost via keyed <canvas>)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const mountCanvas2D = () => {
      backendRef.current?.dispose();
      const fallback = createGlobeCanvas2DRenderer(
        canvas,
        geometries,
        centroidMap,
        paletteRef.current,
      );
      fallback.resize(sizeRef.current.width, sizeRef.current.height, window.devicePixelRatio || 1);
      fallback.setCountryStyles(resolvedStylesRef.current);
      backendRef.current = fallback;
      setRendererKind('canvas2d');
      dirtyRef.current = true;
      scheduleFrameRef.current();
    };

    if (webglDisabled) {
      mountCanvas2D();
    } else {
      const webgl = createGlobeWebGLRenderer(
        canvas,
        geometries,
        centroidMap,
        paletteRef.current,
        () => setWebglDisabled(true),
        () => {
          dirtyRef.current = true;
          scheduleFrameRef.current();
        },
      );
      if (webgl) {
        webgl.resize(sizeRef.current.width, sizeRef.current.height, window.devicePixelRatio || 1);
        webgl.setCountryStyles(resolvedStylesRef.current);
        backendRef.current = webgl;
        setRendererKind('webgl');
        dirtyRef.current = true;
        scheduleFrameRef.current();
      } else {
        mountCanvas2D();
      }
    }

    return () => {
      backendRef.current?.dispose();
      backendRef.current = null;
    };
  }, [geometries, centroidMap, webglDisabled]);

  // Push palette & country style updates to renderer
  useEffect(() => {
    backendRef.current?.setTheme(palette);
    dirtyRef.current = true;
    scheduleFrameRef.current();
  }, [palette]);

  useEffect(() => {
    backendRef.current?.setCountryStyles(resolvedStyles);
    dirtyRef.current = true;
    syncAnnotations();
    scheduleFrameRef.current();
  }, [resolvedStyles, annotations, showPins, density, syncAnnotations]);

  // ResizeObserver for crisp DPR scaling
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const updateSize = (w: number, h: number) => {
      const nextW = Math.max(120, Math.round(w));
      const nextH = Math.max(120, Math.round(h));
      setSize((prev) => (prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }));
      backendRef.current?.resize(nextW, nextH, window.devicePixelRatio || 1);
      dirtyRef.current = true;
      scheduleFrameRef.current();
    };
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) updateSize(rect.width, rect.height);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateSize(entry.contentRect.width, entry.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const flyToCountry = useCallback((iso2: Iso2Code) => {
    const anchor = centroidMap.get(iso2);
    if (!anchor) return;
    const targetQ = lookAtLatLon(anchor[0], anchor[1]);
    const targetZoom = Math.max(zoomRef.current, 1.55);
    inertiaRef.current.active = false;
    if (isReducedMotion()) {
      quatRef.current = targetQ;
      zoomRef.current = clampZoom(targetZoom);
      flyRef.current.active = false;
      dirtyRef.current = true;
      syncAnnotations();
      scheduleFrameRef.current();
      return;
    }
    flyRef.current = {
      startQ: quatRef.current,
      targetQ,
      startZoom: zoomRef.current,
      targetZoom: clampZoom(targetZoom),
      startTime: performance.now(),
      active: true,
    };
    dirtyRef.current = true;
    scheduleFrameRef.current();
  }, [centroidMap, syncAnnotations]);

  // Fly to activeCountry whenever it changes externally
  useEffect(() => {
    if (activeCountry) flyToCountry(activeCountry);
  }, [activeCountry, flyToCountry]);

  // True demand-driven animation loop: 0 Hz wakeups when idle, blurred, or reduced-motion.
  useEffect(() => {
    const tick = (now: number) => {
      rafIdRef.current = 0;
      const dtSec = lastFrameNowRef.current > 0
        ? Math.min(0.05, Math.max(0, (now - lastFrameNowRef.current) / 1000))
        : 0;
      lastFrameNowRef.current = now;
      const reduced = isReducedMotion();
      const blurred =
        !windowFocused ||
        (typeof document !== 'undefined' &&
          document.documentElement.dataset['windowFocused'] === 'false');

      let moved = false;

      if (flyRef.current.active) {
        const elapsed = now - flyRef.current.startTime;
        const rawT = reduced ? 1 : Math.min(1, elapsed / FLY_DURATION_MS);
        const eased = easeOutCubic(rawT);
        quatRef.current = slerpQuat(flyRef.current.startQ, flyRef.current.targetQ, eased);
        zoomRef.current =
          flyRef.current.startZoom + (flyRef.current.targetZoom - flyRef.current.startZoom) * eased;
        if (rawT >= 1) flyRef.current.active = false;
        moved = true;
      } else if (inertiaRef.current.active && !draggingRef.current && !reduced) {
        const res = stepInertia(
          quatRef.current,
          inertiaRef.current.axis,
          inertiaRef.current.speed,
          dtSec,
        );
        quatRef.current = res.next;
        inertiaRef.current.speed = res.angularSpeed;
        inertiaRef.current.active = res.active;
        moved = true;
      } else if (autoSpin && !draggingRef.current && !reduced && !blurred) {
        const dq = quatFromAxisAngle([0, 1, 0], AUTO_ROTATE_RAD_PER_SEC * dtSec);
        quatRef.current = normalizeQuat(multiplyQuat(dq, quatRef.current));
        moved = true;
      }

      const continuous =
        !reduced &&
        !blurred &&
        (autoSpin || hasPulse || flyRef.current.active || inertiaRef.current.active);

      if (dirtyRef.current || moved || continuous) {
        backendRef.current?.render({
          quaternion: quatRef.current,
          zoom: zoomRef.current,
          timeSec: now * 0.001,
          reducedMotion: reduced,
        });
        dirtyRef.current = false;
        if (moved && now - lastPinSyncRef.current > 45) {
          lastPinSyncRef.current = now;
          syncAnnotations();
        }
      }

      if (continuous && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        lastFrameNowRef.current = 0;
      }
    };

    const scheduleFrame = () => {
      const reduced = isReducedMotion();
      const blurred =
        !windowFocused ||
        (typeof document !== 'undefined' &&
          document.documentElement.dataset['windowFocused'] === 'false');
      if (blurred && !dirtyRef.current) return;
      if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        backendRef.current?.render({
          quaternion: quatRef.current,
          zoom: zoomRef.current,
          timeSec: performance.now() * 0.001,
          reducedMotion: reduced,
        });
        dirtyRef.current = false;
        return;
      }
      if (rafIdRef.current === 0) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };

    scheduleFrameRef.current = scheduleFrame;

    // Paint synchronously once on mount/dependency change, then only schedule rAF if continuous.
    const reduced = isReducedMotion();
    const blurred =
      !windowFocused ||
      (typeof document !== 'undefined' &&
        document.documentElement.dataset['windowFocused'] === 'false');
    backendRef.current?.render({
      quaternion: quatRef.current,
      zoom: zoomRef.current,
      timeSec: performance.now() * 0.001,
      reducedMotion: reduced,
    });
    dirtyRef.current = false;
    syncAnnotations();

    const continuous =
      !reduced &&
      !blurred &&
      (autoSpin || hasPulse || flyRef.current.active || inertiaRef.current.active);
    if (continuous) {
      scheduleFrame();
    }

    return () => {
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      lastFrameNowRef.current = 0;
    };
  }, [autoSpin, hasPulse, windowFocused, syncAnnotations]);

  useEffect(
    () => () => {
      if (scrollHintTimerRef.current) clearTimeout(scrollHintTimerRef.current);
    },
    [],
  );

  const pickAtCanvasOffset = useCallback(
    (offsetX: number, offsetY: number): CountryMeta | null => {
      const { width, height } = sizeRef.current;
      const latLon = raycastGlobeLatLon(
        offsetX,
        offsetY,
        width,
        height,
        zoomRef.current,
        quatRef.current,
      );
      if (!latLon) return null;
      const iso2 = pickCountryAtLatLon(latLon[0], latLon[1], geometries);
      return iso2 ? (COUNTRY_BY_ISO2.get(iso2) ?? null) : null;
    },
    [geometries],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    draggingRef.current = true;
    dragMovedRef.current = false;
    flyRef.current.active = false;
    inertiaRef.current.active = false;
    dragStartRef.current = { x, y, time: performance.now() };
    prevPointerRef.current = { x, y, time: performance.now() };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    if (draggingRef.current) {
      event.stopPropagation();
      const totalTravel = Math.hypot(x - dragStartRef.current.x, y - dragStartRef.current.y);
      if (totalTravel >= 4) dragMovedRef.current = true;
      const { width, height } = sizeRef.current;
      const radiusPx = globeScreenRadiusPx(width, height, zoomRef.current);
      const res = rotateArcball(
        quatRef.current,
        [prevPointerRef.current.x, prevPointerRef.current.y],
        [x, y],
        [width * 0.5, height * 0.5],
        radiusPx,
        zoomRef.current,
      );
      quatRef.current = res.next;
      dirtyRef.current = true;
      scheduleFrameRef.current();

      const now = performance.now();
      const dt = Math.max(0.004, (now - prevPointerRef.current.time) / 1000);
      if (res.angle > 1e-5) {
        const instSpeed = Math.min(6, res.angle / dt);
        inertiaRef.current = {
          axis: res.axis,
          speed: inertiaRef.current.speed * 0.45 + instSpeed * 0.55,
          active: false,
        };
      }
      prevPointerRef.current = { x, y, time: now };
      setHoveredCountry(null);
      setHoverPos(null);
      syncAnnotations();
      return;
    }

    const picked = pickAtCanvasOffset(x, y);
    setHoveredCountry((prev) => {
      if (prev?.iso2 !== picked?.iso2) {
        onHoverCountry?.(picked);
      }
      return picked;
    });
    setHoverPos(picked ? { x: event.clientX, y: event.clientY } : null);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current) return;
    event.stopPropagation();
    draggingRef.current = false;
    event.currentTarget.releasePointerCapture?.(event.pointerId);

    const elapsed = performance.now() - dragStartRef.current.time;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    if (!dragMovedRef.current && elapsed < 320) {
      inertiaRef.current.active = false;
      const picked = pickAtCanvasOffset(x, y);
      onSelectCountry?.(picked);
      if (picked) flyToCountry(picked.iso2);
    } else if (!isReducedMotion() && inertiaRef.current.speed > 0.08) {
      inertiaRef.current.active = true;
    }
    dirtyRef.current = true;
    scheduleFrameRef.current();
  };

  const handlePointerLeave = () => {
    if (!draggingRef.current) {
      setHoveredCountry(null);
      setHoverPos(null);
      onHoverCountry?.(null);
    }
  };

  const handleDoubleClick = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const picked = pickAtCanvasOffset(event.clientX - rect.left, event.clientY - rect.top);
    if (!picked) {
      resetView();
    }
  };

  const resetView = useCallback(() => {
    inertiaRef.current.active = false;
    if (isReducedMotion()) {
      quatRef.current = DEFAULT_GLOBE_QUAT;
      zoomRef.current = 1;
      flyRef.current.active = false;
      dirtyRef.current = true;
      syncAnnotations();
      scheduleFrameRef.current();
      return;
    }
    flyRef.current = {
      startQ: quatRef.current,
      targetQ: DEFAULT_GLOBE_QUAT,
      startZoom: zoomRef.current,
      targetZoom: 1,
      startTime: performance.now(),
      active: true,
    };
    dirtyRef.current = true;
    scheduleFrameRef.current();
  }, [syncAnnotations]);

  const adjustZoom = useCallback(
    (factor: number) => {
      zoomRef.current = clampZoom(zoomRef.current * factor);
      dirtyRef.current = true;
      syncAnnotations();
      scheduleFrameRef.current();
    },
    [syncAnnotations],
  );

  const handleWheel = (event: ReactWheelEvent<HTMLCanvasElement>) => {
    const isPinch = event.ctrlKey;
    const isFocused = document.activeElement === event.currentTarget;
    const canZoom =
      scrollZoom === 'always' ||
      density === 'expanded' ||
      isPinch ||
      (scrollZoom === 'focused-or-pinch' && isFocused);

    if (!canZoom) {
      setScrollHint(true);
      if (scrollHintTimerRef.current) clearTimeout(scrollHintTimerRef.current);
      scrollHintTimerRef.current = setTimeout(() => setScrollHint(false), 1400);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const delta = -event.deltaY * (isPinch ? 0.01 : 0.0022);
    adjustZoom(Math.exp(delta));
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const step = event.shiftKey ? 5 : 15;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      quatRef.current = nudgeArcball(quatRef.current, -step, 0);
      dirtyRef.current = true;
      syncAnnotations();
      scheduleFrameRef.current();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      quatRef.current = nudgeArcball(quatRef.current, step, 0);
      dirtyRef.current = true;
      syncAnnotations();
      scheduleFrameRef.current();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      quatRef.current = nudgeArcball(quatRef.current, 0, -step);
      dirtyRef.current = true;
      syncAnnotations();
      scheduleFrameRef.current();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      quatRef.current = nudgeArcball(quatRef.current, 0, step);
      dirtyRef.current = true;
      syncAnnotations();
      scheduleFrameRef.current();
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      adjustZoom(1.18);
    } else if (event.key === '-') {
      event.preventDefault();
      adjustZoom(1 / 1.18);
    } else if (event.key === '0' || event.key === 'Home') {
      event.preventDefault();
      resetView();
    }
  };

  return (
    <div
      ref={containerRef}
      data-globe-interactive
      data-globe-renderer={rendererKind}
      className={`relative h-full w-full select-none overflow-hidden ${className}`}
    >
      <canvas
        key={webglDisabled ? 'canvas2d' : 'webgl'}
        ref={canvasRef}
        tabIndex={0}
        role="application"
        aria-label="Interactive 3D hologram globe"
        aria-roledescription="3D globe"
        data-testid="hologram-globe-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        className="block h-full w-full cursor-grab touch-none outline-none active:cursor-grabbing focus-visible:ring-1 focus-visible:ring-primary/60"
      />

      {showPins ? (
        <GlobeAnnotations
          items={projectedPins}
          onSelectCountry={(iso2) => {
            const meta = COUNTRY_BY_ISO2.get(iso2) ?? null;
            onSelectCountry?.(meta);
            flyToCountry(iso2);
          }}
        />
      ) : null}

      {showFilterHud ? (
        <GlobeFilterHud
          filters={filters}
          filterResult={filterResult}
          onChange={setFilters}
          onFocusCountry={(country) => {
            onSelectCountry?.(country);
            flyToCountry(country.iso2);
          }}
          compact={density === 'compact'}
        />
      ) : null}

      {/* Floating right-bottom navigation controls */}
      <div
        data-globe-interactive
        className="pointer-events-auto absolute bottom-2 right-2 flex flex-col gap-1 rounded-lg border border-border/70 bg-background/75 p-1 shadow-sm backdrop-blur-md"
      >
        <HudIconButton label="Zoom in" onClick={() => adjustZoom(1.2)}>
          <LuPlus className="h-3.5 w-3.5" />
        </HudIconButton>
        <HudIconButton label="Zoom out" onClick={() => adjustZoom(1 / 1.2)}>
          <LuMinus className="h-3.5 w-3.5" />
        </HudIconButton>
        <HudIconButton label="Reset globe view" onClick={resetView}>
          <LuRotateCcw className="h-3.5 w-3.5" />
        </HudIconButton>
        <HudIconButton
          label={autoSpin ? 'Pause auto-rotation' : 'Resume auto-rotation'}
          active={autoSpin}
          onClick={() => setAutoSpin((prev) => !prev)}
        >
          {autoSpin ? <LuPause className="h-3.5 w-3.5" /> : <LuOrbit className="h-3.5 w-3.5" />}
        </HudIconButton>
        <HudIconButton
          label={showPins ? 'Hide annotations' : 'Show annotations'}
          active={showPins}
          onClick={() => setShowPins((prev) => !prev)}
        >
          <LuPin className="h-3.5 w-3.5" />
        </HudIconButton>
      </div>

      {/* Bottom-left legend slot */}
      {legend ? (
        <div
          data-globe-interactive
          className="pointer-events-auto absolute bottom-2 left-2 max-w-[68%]"
        >
          {legend}
        </div>
      ) : null}

      {/* Non-trapping scroll hint */}
      {scrollHint ? (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-border bg-popover/90 px-2.5 py-1 text-[10px] font-medium text-popover-foreground shadow-md backdrop-blur-md">
          Click globe or pinch to zoom
        </div>
      ) : null}

      {/* Portaled hover tooltip */}
      {hoveredCountry && hoverPos ? (
        <GlobeTooltip
          country={hoveredCountry}
          clientX={hoverPos.x}
          clientY={hoverPos.y}
          annotations={annotations}
          extra={renderTooltipExtra?.(hoveredCountry)}
        />
      ) : null}
    </div>
  );
}

function HudIconButton({
  label,
  active = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={`flex h-6 w-6 items-center justify-center rounded transition-colors duration-150 ${
        active
          ? 'bg-primary/20 text-primary'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground'
      }`}
    >
      {children}
    </button>
  );
}
