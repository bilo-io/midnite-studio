import { describe, expect, it } from 'vitest';

import {
  IDENTITY_QUAT,
  clampZoom,
  lookAtLatLon,
  projectToVirtualSphere,
  rotateArcball,
  rotateVec3ByQuat,
  slerpQuat,
  stepInertia,
} from './arcball';
import { latLonToVec3 } from './geo-math';

describe('arcball quaternion mechanics', () => {
  it('projects points inside the sphere onto the front hemisphere and clamps outside points to the rim', () => {
    const center = projectToVirtualSphere(100, 100, 100, 100, 80);
    expect(center).toEqual([0, 0, 1]);

    const inside = projectToVirtualSphere(140, 100, 100, 100, 80);
    expect(inside[0]).toBeCloseTo(0.5, 5);
    expect(inside[1]).toBeCloseTo(0, 5);
    expect(inside[2]).toBeCloseTo(Math.sqrt(0.75), 5);

    const rim = projectToVirtualSphere(260, 100, 100, 100, 80);
    expect(rim[0]).toBeCloseTo(1, 5);
    expect(rim[1]).toBeCloseTo(0, 5);
    expect(rim[2]).toBe(0);
  });

  it('rotates smoothly across the North Pole with zero gimbal lock', () => {
    let q = lookAtLatLon(80, 0);
    // Drag straight down continuously to cross past +90 deg latitude onto the far side.
    for (let step = 0; step < 12; step++) {
      const res = rotateArcball(q, [100, 100], [100, 125], [100, 100], 100, 1);
      q = res.next;
      const len = Math.hypot(q[0], q[1], q[2], q[3]);
      expect(len).toBeCloseTo(1, 5);
      expect(Number.isFinite(q[0])).toBe(true);
    }
    // North Pole vector should now have rotated past +Z toward the front/bottom hemisphere.
    const pole = rotateVec3ByQuat([0, 1, 0], q);
    expect(pole[1]).toBeLessThan(0.5);
  });

  it('lookAtLatLon places the target coordinate squarely on +Z with North pointing up', () => {
    const qGermany = lookAtLatLon(51.2, 10.4);
    const pt = rotateVec3ByQuat(latLonToVec3(51.2, 10.4), qGermany);
    expect(pt[0]).toBeCloseTo(0, 4);
    expect(pt[1]).toBeCloseTo(0, 4);
    expect(pt[2]).toBeCloseTo(1, 4);

    // A point slightly north of Germany stays strictly above Y = 0 (North-up).
    const north = rotateVec3ByQuat(latLonToVec3(55, 10.4), qGermany);
    expect(north[1]).toBeGreaterThan(0);
  });

  it('slerps along the shortest path and converges exactly at t=1', () => {
    const a = lookAtLatLon(10, 0);
    const b = lookAtLatLon(45, 90);
    const mid = slerpQuat(a, b, 0.5);
    expect(Math.hypot(mid[0], mid[1], mid[2], mid[3])).toBeCloseTo(1, 5);

    const end = slerpQuat(a, b, 1);
    const dot = Math.abs(end[0] * b[0] + end[1] * b[1] + end[2] * b[2] + end[3] * b[3]);
    expect(dot).toBeCloseTo(1, 5);
  });

  it('decays angular inertia exponentially and stops cleanly below threshold', () => {
    let q = IDENTITY_QUAT;
    let speed = 2.0;
    let active = true;
    for (let i = 0; i < 120 && active; i++) {
      const step = stepInertia(q, [0, 1, 0], speed, 1 / 30);
      q = step.next;
      speed = step.angularSpeed;
      active = step.active;
    }
    expect(active).toBe(false);
    expect(speed).toBe(0);
  });

  it('clamps zoom safely within [0.85, 4.5]', () => {
    expect(clampZoom(0.1)).toBe(0.85);
    expect(clampZoom(12)).toBe(4.5);
    expect(clampZoom(Number.NaN)).toBe(1);
  });
});
