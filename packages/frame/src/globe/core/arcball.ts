/**
 * Pure Shoemake virtual-sphere quaternion arcball math.
 *
 * Uses a single unit quaternion (x, y, z, w) for 3D orientation so the globe
 * rotates smoothly across +/-90 deg poles along any great circle with zero
 * gimbal lock. Zero DOM or Three.js runtime dependencies.
 */

export type Vec3 = readonly [x: number, y: number, z: number];
export type Quat = readonly [x: number, y: number, z: number, w: number];

export const IDENTITY_QUAT: Quat = [0, 0, 0, 1];
export const MIN_GLOBE_ZOOM = 0.85;
export const MAX_GLOBE_ZOOM = 4.5;
export const INERTIA_DAMPING_RATE = 4.5;
export const INERTIA_STOP_RAD_PER_SEC = 0.001;

const DEG2RAD = Math.PI / 180;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_GLOBE_ZOOM, Math.max(MIN_GLOBE_ZOOM, zoom));
}

export function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-12) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function dotVec3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-12) return IDENTITY_QUAT;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function conjugateQuat(q: Quat): Quat {
  return [-q[0], -q[1], -q[2], q[3]];
}

/** Hamilton product `a * b` (applies `b`, then `a`). */
export function multiplyQuat(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** Rotates vector `v` by unit quaternion `q` (`q * v * q^-1`). */
export function rotateVec3ByQuat(v: Vec3, q: Quat): Vec3 {
  const [vx, vy, vz] = v;
  const [qx, qy, qz, qw] = q;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

export function quatFromAxisAngle(axis: Vec3, angleRad: number): Quat {
  if (Math.abs(angleRad) < 1e-12) return IDENTITY_QUAT;
  const n = normalizeVec3(axis);
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  return normalizeQuat([n[0] * s, n[1] * s, n[2] * s, Math.cos(half)]);
}

/** Shortest-arc quaternion rotating unit vector `from` onto unit vector `to`. */
export function quatFromUnitVectors(from: Vec3, to: Vec3): Quat {
  const a = normalizeVec3(from);
  const b = normalizeVec3(to);
  const d = dotVec3(a, b);
  if (d >= 1 - 1e-10) return IDENTITY_QUAT;
  if (d <= -1 + 1e-10) {
    // 180-degree rotation around any axis orthogonal to `a`.
    const fallback: Vec3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const ortho = normalizeVec3(crossVec3(a, fallback));
    return [ortho[0], ortho[1], ortho[2], 0];
  }
  const c = crossVec3(a, b);
  return normalizeQuat([c[0], c[1], c[2], 1 + d]);
}

/**
 * Shoemake virtual sphere projection:
 * - Inside sphere (`r^2 <= 1`): exact front hemisphere point `(nx, ny, sqrt(1 - r^2))`.
 * - Outside sphere (`r^2 > 1`): smooth rim clamp `(nx / r, ny / r, 0)` for tangential roll.
 */
export function projectToVirtualSphere(
  px: number,
  py: number,
  cx: number,
  cy: number,
  radiusPx: number,
): Vec3 {
  const safeRadius = Math.max(radiusPx, 1);
  const nx = (px - cx) / safeRadius;
  const ny = (cy - py) / safeRadius;
  const r2 = nx * nx + ny * ny;
  if (r2 <= 1) {
    return [nx, ny, Math.sqrt(Math.max(0, 1 - r2))];
  }
  const r = Math.sqrt(r2);
  return [nx / r, ny / r, 0];
}

export type ArcballDragResult = {
  next: Quat;
  axis: Vec3;
  angle: number;
};

/**
 * Computes incremental Shoemake arcball rotation between two pointer positions,
 * damped by `1 / sqrt(zoom)` so zoomed-in country inspection feels exact.
 */
export function rotateArcball(
  q: Quat,
  prevPx: readonly [number, number],
  currPx: readonly [number, number],
  center: readonly [number, number],
  radiusPx: number,
  zoom = 1,
): ArcballDragResult {
  const v0 = projectToVirtualSphere(prevPx[0], prevPx[1], center[0], center[1], radiusPx);
  const v1 = projectToVirtualSphere(currPx[0], currPx[1], center[0], center[1], radiusPx);
  const d = Math.min(1, Math.max(-1, dotVec3(v0, v1)));
  const rawAngle = Math.acos(d);
  if (rawAngle < 1e-7) {
    return { next: q, axis: [0, 1, 0], angle: 0 };
  }
  const c = crossVec3(v0, v1);
  const cLen = Math.hypot(c[0], c[1], c[2]);
  if (cLen < 1e-9) {
    return { next: q, axis: [0, 1, 0], angle: 0 };
  }
  const axis: Vec3 = [c[0] / cLen, c[1] / cLen, c[2] / cLen];
  const scale = 1 / Math.sqrt(Math.max(zoom, 0.5));
  const angle = rawAngle * scale;
  const dq = quatFromAxisAngle(axis, angle);
  return {
    next: normalizeQuat(multiplyQuat(dq, q)),
    axis,
    angle,
  };
}

/**
 * North-up quaternion placing `(latDeg, lonDeg)` at the front center (`+Z`) of the globe.
 */
export function lookAtLatLon(latDeg: number, lonDeg: number): Quat {
  const clampedLat = Math.min(89.9, Math.max(-89.9, latDeg));
  const qY = quatFromAxisAngle([0, 1, 0], -lonDeg * DEG2RAD);
  const qX = quatFromAxisAngle([1, 0, 0], clampedLat * DEG2RAD);
  return normalizeQuat(multiplyQuat(qX, qY));
}

/** Shortest-path spherical linear interpolation between two unit quaternions. */
export function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  const clamped = Math.min(1, Math.max(0, t));
  let bx = b[0];
  let by = b[1];
  let bz = b[2];
  let bw = b[3];
  let dot = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (dot > 0.9995) {
    return normalizeQuat([
      a[0] + (bx - a[0]) * clamped,
      a[1] + (by - a[1]) * clamped,
      a[2] + (bz - a[2]) * clamped,
      a[3] + (bw - a[3]) * clamped,
    ]);
  }
  const theta0 = Math.acos(Math.min(1, Math.max(-1, dot)));
  const sinTheta0 = Math.sin(theta0);
  const theta = theta0 * clamped;
  const s0 = Math.sin(theta0 - theta) / sinTheta0;
  const s1 = Math.sin(theta) / sinTheta0;
  return normalizeQuat([
    a[0] * s0 + bx * s1,
    a[1] * s0 + by * s1,
    a[2] * s0 + bz * s1,
    a[3] * s0 + bw * s1,
  ]);
}

export function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - (1 - c) ** 3;
}

export type InertiaStepResult = {
  next: Quat;
  angularSpeed: number;
  active: boolean;
};

/**
 * Advances inertial spin by `dtSec` with exponential velocity decay.
 * Stops cleanly once speed drops below `INERTIA_STOP_RAD_PER_SEC`.
 */
export function stepInertia(
  q: Quat,
  axis: Vec3,
  angularSpeed: number,
  dtSec: number,
): InertiaStepResult {
  if (dtSec <= 0 || Math.abs(angularSpeed) < INERTIA_STOP_RAD_PER_SEC) {
    return { next: q, angularSpeed: 0, active: false };
  }
  const dq = quatFromAxisAngle(axis, angularSpeed * dtSec);
  const nextSpeed = angularSpeed * Math.exp(-INERTIA_DAMPING_RATE * dtSec);
  const active = Math.abs(nextSpeed) >= INERTIA_STOP_RAD_PER_SEC;
  return {
    next: normalizeQuat(multiplyQuat(dq, q)),
    angularSpeed: active ? nextSpeed : 0,
    active,
  };
}

/** Keyboard rotation nudge in screen-space yaw (around +Y) and pitch (around +X). */
export function nudgeArcball(q: Quat, yawDeg: number, pitchDeg: number): Quat {
  const qYaw = quatFromAxisAngle([0, 1, 0], yawDeg * DEG2RAD);
  const qPitch = quatFromAxisAngle([1, 0, 0], pitchDeg * DEG2RAD);
  return normalizeQuat(multiplyQuat(multiplyQuat(qPitch, qYaw), q));
}
