/**
 * Where the 3D camera looks, as a polygon on the ground (Phase 145 Theme E): the four corners of the view rays cut
 * at the ground plane. A ray that never reaches the ground (it points above the horizon) is cut at `reach` metres
 * instead, so the footprint stays a finite, convex-ish quadrilateral. Pure: pose in, metres out.
 */
import { cameraPosition, type CameraPose, type Vec3 } from './camera-transition';

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The ground points `[x, z]` of the view's corners, in order: top left, top right, bottom right, bottom left. `aspect` is width over height. */
export function cameraFootprint(pose: CameraPose, aspect: number, groundY: number, reach: number): Array<[number, number]> {
  const eye = cameraPosition(pose);
  const forward = norm([pose.target[0] - eye[0], pose.target[1] - eye[1], pose.target[2] - eye[2]]);
  // Looking straight down has no horizon to pick "right" from: fall back to the yaw's own axis.
  const right: Vec3 = Math.abs(forward[1]) > 0.9999 ? [Math.cos(pose.yaw), 0, -Math.sin(pose.yaw)] : norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const ty = Math.tan((pose.fov * Math.PI) / 360), tx = ty * aspect;
  const corner = (sx: number, sy: number): [number, number] => {
    const d = norm([forward[0] + right[0] * tx * sx + up[0] * ty * sy, forward[1] + right[1] * tx * sx + up[1] * ty * sy, forward[2] + right[2] * tx * sx + up[2] * ty * sy]);
    const horizontal = Math.hypot(d[0], d[2]);
    const t = d[1] < -1e-6 ? (groundY - eye[1]) / d[1] : Infinity;
    // Distance along the ray in the horizontal plane at the hit, capped at `reach`.
    const run = Number.isFinite(t) ? Math.min(t * horizontal, reach) : reach;
    const scale = horizontal > 1e-9 ? run / horizontal : 0;
    return [eye[0] + d[0] * scale, eye[2] + d[2] * scale];
  };
  return [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)];
}
