import { describe, expect, it } from 'vitest';
import { streetRoute, type CityPlan } from '../layouts';

// Two cross streets (z = 0 and z = 10) joined by streets at x = 0 (whole height) and x = 6 (whole height).
const streets: CityPlan['streets'] = {
  h: [
    { z: 0, x0: 0, x1: 10 },
    { z: 10, x0: 0, x1: 10 },
  ],
  v: [
    { x: 0, z0: 0, z1: 10 },
    { x: 6, z0: 0, z1: 10 },
    { x: 10, z0: 0, z1: 10 },
  ],
};

const onStreet = ([x, z]: [number, number]) =>
  streets.h.some((h) => Math.abs(h.z - z) < 1e-6 && x >= h.x0 - 1e-6 && x <= h.x1 + 1e-6) ||
  streets.v.some((v) => Math.abs(v.x - x) < 1e-6 && z >= v.z0 - 1e-6 && z <= v.z1 + 1e-6);

describe('streetRoute', () => {
  it('drives along one street when both ends are on it', () => {
    expect(streetRoute(streets, [2, 1], [8, 1])).toEqual([
      [2, 0],
      [8, 0],
    ]);
  });

  it('turns onto the linking street nearest both ends, every corner on a street, every leg straight', () => {
    const route = streetRoute(streets, [5, 2], [7, 9])!;
    expect(route).toEqual([
      [5, 0],
      [6, 0],
      [6, 10],
      [7, 10],
    ]);
    route.forEach((p) => expect(onStreet(p)).toBe(true));
    for (let i = 1; i < route.length; i++) expect(route[i][0] === route[i - 1][0] || route[i][1] === route[i - 1][1]).toBe(true);
  });

  it('gives up without a street grid', () => {
    expect(streetRoute({ h: [], v: [] }, [0, 0], [1, 1])).toBeNull();
  });
});
