import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { LandDef } from '../../cosmetics/catalog';
import type { CityPlan, Rect } from '../layouts';
import { pulses } from '../pulseBus';
import { mulberry32, noRaycast, reducedMotion } from './random';

/**
 * The country around Code City, so the city sits in a world instead of floating in space: flat ground at its
 * edge, a patchwork of fields, rolling hills with villages and forests, mountains fading into the haze, and
 * roads leading out with streetlights and a few cars. The villages' windows brighten with the beat.
 *
 * None of it is data: it is scenery, generated from a fixed seed so it looks the same every visit. It is a
 * handful of draw calls (one terrain mesh, instanced houses, roofs, windows, trees, lamps and cars).
 */

// ---------- terrain height ----------

function hash(x: number, z: number) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function valueNoise(x: number, z: number) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, z: number, octaves = 4) {
  let sum = 0, amp = 0.5, f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * f, z * f);
    f *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Ground height at (x, z) for a city of radius R: flat around the city, hills further out, mountains far away. */
function landHeight(x: number, z: number, R: number) {
  const d = Math.hypot(x, z);
  const hills = smooth(R * 1.3, R * 3.2, d) * (fbm(x / (R * 0.9), z / (R * 0.9)) - 0.3) * R * 0.32;
  const ridge = 1 - Math.abs(fbm(x / (R * 2.2) + 7, z / (R * 2.2) - 3, 5) * 2 - 1);
  const mountains = smooth(R * 5, R * 8, d) * (0.3 + ridge * ridge) * R * 0.55;
  return -0.25 + Math.max(0, hills) + mountains;
}

// ---------- the component ----------

const GROUND_Y = -0.25;

function terrain(R: number, size: number, segments: number, land: LandDef, height: Height) {
  const g = new THREE.PlaneGeometry(size * 2, size * 2, segments, segments).rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const ground = new THREE.Color(land.ground), hill = new THREE.Color(land.hill), mountain = new THREE.Color(land.mountain);
  const fields = land.fields.map((c) => new THREE.Color(c));
  const c = new THREE.Color();
  const cell = R * 0.45;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const d = Math.hypot(x, z);
    // The river runs in a valley: the ground dips to just below the water along its banks.
    const y = height(x, z);
    pos.setY(i, y);
    // Fields: a patchwork of plots (one colour per cell, cells skewed so they don't look like a grid).
    const fx = Math.floor((x + z * 0.35) / cell), fz = Math.floor((z - x * 0.2) / cell);
    c.copy(fields[Math.floor(hash(fx, fz) * fields.length) % fields.length]);
    c.lerp(ground, 1 - smooth(R * 0.85, R * 1.2, d));
    c.lerp(hill, smooth(R * 0.05, R * 0.4, y) * 0.8);
    c.lerp(mountain, smooth(R * 4.5, R * 7, d));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

type Exit = { x: number; z: number; dx: number; dz: number };

/** Village centres on the hills around the city, spaced apart, more of them nearer the city. */
function villageCentres(R: number, n: number) {
  const rng = mulberry32(5);
  const out: { x: number; z: number; r: number }[] = [];
  let tries = 0;
  while (out.length < n && tries++ < n * 60) {
    const a = rng() * Math.PI * 2;
    const d = R * 1.7 + Math.pow(rng(), 1.3) * R * 3.4;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (out.some((v) => Math.hypot(v.x - x, v.z - z) < R * 0.95)) continue;
    out.push({ x, z, r: R * (0.18 + rng() * 0.2) });
  }
  return out;
}

/** A smooth path through the given points (Catmull-Rom), sampled evenly and laid on the ground. */
type Height = (x: number, z: number) => number;

function along(points: THREE.Vector3[], samples: number, height: Height, lift: number) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return curve.getSpacedPoints(samples).map((p) => new THREE.Vector3(p.x, height(p.x, p.z) + lift, p.z));
}

/** The ground with the river's valley carved in (what everything stands on). */
function carvedHeight(R: number, rivers: THREE.Vector3[][]): Height {
  return (x, z) => {
    const y = landHeight(x, z, R);
    if (!rivers.length) return y;
    const k = smooth(1.6, 4.5 + Math.max(0, y) * 0.8, distanceTo(rivers, x, z));
    return RIVER_Y - 0.08 + (y - (RIVER_Y - 0.08)) * k;
  };
}

/**
 * Country roads that carry on from the city's streets. The middle street on each side becomes a highway to the
 * horizon, through a village on the way; the others lead to the nearest village in their direction. A few lanes
 * link neighbouring villages. Every road starts at a street and ends at a village or in the distance.
 */
function countryRoads(R: number, exits: Exit[], villages: { x: number; z: number }[], height: Height) {
  const paths: { pts: THREE.Vector3[]; main: boolean }[] = [];
  const sides = new Map<string, Exit[]>();
  for (const e of exits) {
    const key = `${e.dx},${e.dz}`;
    sides.set(key, [...(sides.get(key) ?? []), e]);
  }
  const used = new Set<number>();
  for (const list of sides.values()) {
    const sorted = [...list].sort((a, b) => a.x + a.z - (b.x + b.z));
    const mid = sorted[Math.floor(sorted.length / 2)];
    for (const e of sorted) {
      const start = new THREE.Vector3(e.x, 0, e.z);
      const out = new THREE.Vector3(e.x + e.dx * R * 0.25, 0, e.z + e.dz * R * 0.25);
      const heading = Math.atan2(e.dz, e.dx);
      // The nearest village roughly ahead (within 65°).
      let best = -1, bestD = Infinity;
      villages.forEach((v, i) => {
        const a = Math.atan2(v.z - e.z, v.x - e.x);
        let da = Math.abs(a - heading);
        if (da > Math.PI) da = Math.PI * 2 - da;
        const d = Math.hypot(v.x - e.x, v.z - e.z);
        if (da < 1.15 && d + (used.has(i) && e !== mid ? R : 0) < bestD) {
          best = i;
          bestD = d + (used.has(i) && e !== mid ? R : 0);
        }
      });
      const pts = [start, out];
      if (best >= 0) {
        used.add(best);
        const v = villages[best];
        pts.push(new THREE.Vector3((out.x + v.x) / 2 + (v.z - out.z) * 0.12, 0, (out.z + v.z) / 2 - (v.x - out.x) * 0.12));
        pts.push(new THREE.Vector3(v.x, 0, v.z));
      }
      if (e === mid) {
        // On to the horizon, bending gently.
        const last = pts[pts.length - 1];
        const a = Math.atan2(last.z, last.x) + 0.15;
        pts.push(new THREE.Vector3(Math.cos(a) * R * 5.2, 0, Math.sin(a) * R * 5.2));
        pts.push(new THREE.Vector3(Math.cos(a + 0.1) * R * 7.2, 0, Math.sin(a + 0.1) * R * 7.2));
      } else if (best < 0) {
        continue; // nowhere to go: no road
      }
      paths.push({ pts: along(pts, 70, (x, z) => Math.max(height(x, z), RIVER_Y + 0.1), 0.05), main: e === mid });
    }
  }
  // Lanes between neighbouring villages.
  const linked = new Set<string>();
  villages.forEach((v, i) => {
    let j = -1, dj = Infinity;
    villages.forEach((w, k) => {
      const d = Math.hypot(v.x - w.x, v.z - w.z);
      if (k !== i && d < dj) {
        j = k;
        dj = d;
      }
    });
    const key = [Math.min(i, j), Math.max(i, j)].join('-');
    if (j < 0 || linked.has(key) || dj > R * 2.4) return;
    linked.add(key);
    const w = villages[j];
    const midp = new THREE.Vector3((v.x + w.x) / 2 + (w.z - v.z) * 0.15, 0, (v.z + w.z) / 2 - (w.x - v.x) * 0.15);
    paths.push({ pts: along([new THREE.Vector3(v.x, 0, v.z), midp, new THREE.Vector3(w.x, 0, w.z)], 40, (x, z) => Math.max(height(x, z), RIVER_Y + 0.1), 0.05), main: false });
  });
  return paths;
}

/** The city's river carries on into the country at both ends, winding away to the horizon. */
function riverPaths(R: number, river: Rect | null) {
  if (!river) return [];
  const rng = mulberry32(31);
  const out: THREE.Vector3[][] = [];
  for (const side of [-1, 1]) {
    const x0 = river.x + (side * river.w) / 2;
    const pts = [new THREE.Vector3(x0 - side * 0.5, 0, river.z)];
    let x = x0, z = river.z, a = side > 0 ? 0 : Math.PI;
    for (let i = 0; i < 9; i++) {
      a += (rng() - 0.5) * 0.7;
      const step = R * (0.55 + i * 0.12);
      x += Math.cos(a) * step;
      z += Math.sin(a) * step;
      pts.push(new THREE.Vector3(x, 0, z));
    }
    out.push(along(pts, 120, () => RIVER_Y, 0));
  }
  return out;
}

const RIVER_Y = -0.3;

/** Distance from (x, z) to the nearest point of any of the paths (for carving the river valley). */
function distanceTo(paths: THREE.Vector3[][], x: number, z: number) {
  let best = Infinity;
  for (const p of paths) {
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      const vx = b.x - a.x, vz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz || 1)));
      best = Math.min(best, Math.hypot(a.x + vx * t - x, a.z + vz * t - z));
    }
  }
  return best;
}

function ribbon(path: THREE.Vector3[], width: number) {
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i < path.length; i++) {
    const p = path[i], q = path[Math.min(path.length - 1, i + 1)], o = path[Math.max(0, i - 1)];
    const dx = q.x - o.x, dz = q.z - o.z, len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * width * 0.5, nz = (dx / len) * width * 0.5;
    pos.push(p.x + nx, p.y, p.z + nz, p.x - nx, p.y, p.z - nz);
    if (i < path.length - 1) {
      const b = i * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface Placed {
  x: number;
  y: number;
  z: number;
  s: number;
  h: number;
  rot: number;
}

/** Houses: villages clustered round their centres, plus a few farmhouses along the roads. */
function placeHouses(R: number, centres: { x: number; z: number; r: number }[], roads: THREE.Vector3[][], rivers: THREE.Vector3[][], perVillage: number, height: Height) {
  const rng = mulberry32(7);
  const out: Placed[] = [];
  const clear = (x: number, z: number) =>
    !roads.some((p) => p.some((q) => Math.hypot(q.x - x, q.z - z) < 0.75)) && distanceTo(rivers, x, z) > 1.4 && Math.hypot(x, z) > R * 1.25;
  const add = (x: number, z: number, faceX: number, faceZ: number) => {
    const s = 0.55 + rng() * 0.5;
    // Houses face the village square (or the road), give or take.
    const rot = Math.atan2(faceX - x, faceZ - z) + (rng() - 0.5) * 0.5;
    out.push({ x, y: height(x, z), z, s, h: s * (0.75 + rng() * 0.7), rot });
  };
  for (const c of centres) {
    const n = Math.round(perVillage * (0.6 + rng() * 0.8));
    for (let i = 0, tries = 0; i < n && tries < n * 20; tries++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * c.r;
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
      if (!clear(x, z) || out.some((h) => Math.hypot(h.x - x, h.z - z) < 1.05)) continue;
      add(x, z, c.x, c.z);
      i++;
    }
  }
  // Farmhouses: now and then beside a road, between the villages.
  for (const p of roads) {
    for (let i = 8; i < p.length - 8; i += 9) {
      if (rng() < 0.45) continue;
      const q = p[i], o = p[i - 1];
      const dx = q.x - o.x, dz = q.z - o.z, len = Math.hypot(dx, dz) || 1;
      const side = rng() < 0.5 ? 1 : -1;
      const x = q.x + (-dz / len) * side * 1.4, z = q.z + (dx / len) * side * 1.4;
      if (!clear(x, z) || out.some((h) => Math.hypot(h.x - x, h.z - z) < 1.05)) continue;
      add(x, z, q.x, q.z);
    }
  }
  return out;
}

/** Forests: trees in patches between the villages, up into the foothills. */
function forests(R: number, n: number, keepOut: (x: number, z: number) => boolean, height: Height) {
  const rng = mulberry32(9);
  const out: Placed[] = [];
  let tries = 0;
  while (out.length < n && tries++ < n * 30) {
    const a = rng() * Math.PI * 2;
    const d = R * 1.4 + rng() * R * 5.2;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (fbm(x / (R * 0.55) - 21, z / (R * 0.55) + 13, 3) < 0.55 || keepOut(x, z)) continue;
    const s = 0.5 + rng() * 0.6;
    out.push({ x, y: height(x, z), z, s, h: s, rot: rng() * Math.PI });
  }
  return out;
}

const dummy = new THREE.Object3D();
function fill(mesh: THREE.InstancedMesh | null, items: Placed[], set: (p: Placed, o: THREE.Object3D, i: number) => void) {
  if (!mesh) return;
  items.forEach((p, i) => {
    set(p, dummy, i);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

const CARS_PER_ROAD = 4;

export function Outskirts({
  land,
  radius,
  visible,
  lowPower,
  plan,
}: {
  land: LandDef | null;
  radius: number;
  visible: boolean;
  lowPower: boolean;
  /** The city's streets and river, which the country roads and the river continue. */
  plan: CityPlan | undefined;
}) {
  const R = Math.max(10, radius);
  // Big enough to reach the haze; the sky sphere is 380 units away, so stay inside it.
  const size = Math.min(R * 9, 360);
  const segments = lowPower ? 110 : 190;

  const mats = useMemo(
    () => ({
      terrain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }),
      house: new THREE.MeshStandardMaterial({ roughness: 0.9 }),
      roof: new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }),
      window: new THREE.MeshBasicMaterial({ toneMapped: false }),
      tree: new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }),
      road: new THREE.MeshStandardMaterial({ roughness: 0.95 }),
      water: new THREE.MeshStandardMaterial({ color: '#1b2a4a', emissive: '#e08a5a', emissiveIntensity: 0.18, roughness: 0.15, metalness: 0.4 }),
      lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd08a').multiplyScalar(1.8), toneMapped: false }),
      dash: new THREE.MeshBasicMaterial({ color: '#8a7448' }),
      head: new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4d6').multiplyScalar(2.4), toneMapped: false }),
      tail: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff4a3a').multiplyScalar(2), toneMapped: false }),
    }),
    [],
  );
  const windowColor = useMemo(() => new THREE.Color(), []);
  useEffect(() => {
    if (!land) return;
    mats.house.color.set(land.house);
    mats.roof.color.set(land.roof);
    mats.tree.color.set(land.tree);
    mats.road.color.set(land.road);
    windowColor.set(land.window);
  }, [land, mats, windowColor]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  const geo = useMemo(() => {
    if (!land || !plan) return null;
    const rivers = riverPaths(R, plan.river);
    const height = carvedHeight(R, rivers);
    const centres = villageCentres(R, lowPower ? 8 : 13);
    const roads = countryRoads(R, plan.exits, centres, height);
    const roadPts = roads.map((r) => r.pts);
    const homes = placeHouses(R, centres, roadPts, rivers, lowPower ? 18 : 34, height);
    const nearAnything = (x: number, z: number) =>
      Math.hypot(x, z) < R * 1.3 ||
      centres.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.6) ||
      distanceTo(rivers, x, z) < 1.8 ||
      roadPts.some((p) => p.some((q) => Math.hypot(q.x - x, q.z - z) < 0.8));
    const trees = forests(R, lowPower ? 350 : 900, nearAnything, height);
    // Streetlights where people live: near the city and through the villages, not along empty country roads.
    const lamps: Placed[] = [];
    for (const p of roadPts) {
      for (let i = 3; i < p.length; i += 6) {
        const q = p[i], o = p[i - 1];
        const lit = Math.hypot(q.x, q.z) < R * 1.35 || centres.some((c) => Math.hypot(c.x - q.x, c.z - q.z) < c.r + 1);
        if (!lit) continue;
        const dx = q.x - o.x, dz = q.z - o.z, len = Math.hypot(dx, dz) || 1;
        lamps.push({ x: q.x + (-dz / len) * 0.75, y: q.y + 0.9, z: q.z + (dx / len) * 0.75, s: 1, h: 1, rot: 0 });
      }
    }
    // Lane markings, like the city's own streets, so the roads read clearly against the fields.
    const dashes: Placed[] = [];
    for (const p of roadPts) {
      for (let i = 1; i < p.length - 1; i += 2) {
        const q = p[i], o = p[i - 1];
        dashes.push({ x: q.x, y: q.y + 0.012, z: q.z, s: 1, h: 1, rot: Math.atan2(q.x - o.x, q.z - o.z) });
      }
    }
    return {
      height,
      dashes,
      ground: terrain(R, size, segments, land, height),
      roads: roadPts,
      road: roads.map((r) => ribbon(r.pts, r.main ? 1.15 : 0.8)),
      river: rivers.map((p) => ribbon(p, (plan.river?.d ?? 2.6) * 0.95)),
      houses: homes,
      trees,
      lamps,
      // Some windows are dark: about two in three houses have a light on.
      lit: homes.filter((_, i) => hash(i, 3) < 0.68),
    };
    // Colours are applied separately; the shapes only change with the city's shape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [R, size, segments, lowPower, !!land, plan?.signature]);
  useEffect(() => () => geo?.river.forEach((g) => g.dispose()), [geo]);
  useEffect(() => () => geo?.ground.dispose(), [geo]);
  useEffect(() => () => geo?.road.forEach((g) => g.dispose()), [geo]);

  // Re-colour the terrain when the world changes (no new shapes).
  useEffect(() => {
    if (!land || !geo) return;
    const fresh = terrain(R, size, segments, land, geo.height);
    geo.ground.setAttribute('color', fresh.getAttribute('color'));
    fresh.dispose();
  }, [land, geo, R, size, segments]);

  const houseGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  const roofGeo = useMemo(() => new THREE.ConeGeometry(0.78, 0.55, 4, 1).rotateY(Math.PI / 4).translate(0, 0.27, 0), []);
  const windowGeo = useMemo(() => new THREE.PlaneGeometry(0.22, 0.16), []);
  const treeGeo = useMemo(() => new THREE.ConeGeometry(0.3, 0.95, 6, 1).translate(0, 0.47, 0), []);
  const lampGeo = useMemo(() => new THREE.SphereGeometry(0.075, 6, 4), []);
  const dashGeo = useMemo(() => new THREE.PlaneGeometry(0.07, 0.42).rotateX(-Math.PI / 2), []);
  const carGeo = useMemo(() => new THREE.SphereGeometry(0.07, 6, 4), []);
  useEffect(
    () => () => [houseGeo, roofGeo, windowGeo, treeGeo, lampGeo, carGeo, dashGeo].forEach((g) => g.dispose()),
    [houseGeo, roofGeo, windowGeo, treeGeo, lampGeo, carGeo, dashGeo],
  );

  const houses = useRef<THREE.InstancedMesh>(null);
  const roofs = useRef<THREE.InstancedMesh>(null);
  const windows = useRef<THREE.InstancedMesh>(null);
  const trees = useRef<THREE.InstancedMesh>(null);
  const lamps = useRef<THREE.InstancedMesh>(null);
  const dashes = useRef<THREE.InstancedMesh>(null);
  const heads = useRef<THREE.InstancedMesh>(null);
  const tails = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    if (!geo) return;
    fill(houses.current, geo.houses, (p, o) => {
      o.position.set(p.x, p.y - 0.05, p.z);
      o.rotation.set(0, p.rot, 0);
      o.scale.set(p.s, p.h, p.s * 0.8);
    });
    fill(roofs.current, geo.houses, (p, o) => {
      o.position.set(p.x, p.y - 0.05 + p.h, p.z);
      o.rotation.set(0, p.rot, 0);
      o.scale.set(p.s, p.s, p.s * 0.8);
    });
    fill(windows.current, geo.lit, (p, o) => {
      // On the front wall, facing the city's side of the house.
      const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
      o.position.set(p.x + fx * p.s * 0.41, p.y + p.h * 0.45, p.z + fz * p.s * 0.41);
      o.rotation.set(0, p.rot, 0);
      o.scale.set(p.s * 1.4, p.h * 1.6, 1);
    });
    fill(trees.current, geo.trees, (p, o) => {
      o.position.set(p.x, p.y - 0.05, p.z);
      o.rotation.set(0, p.rot, 0);
      o.scale.set(p.s, p.s * (1.1 + hash(p.x, p.z) * 0.6), p.s);
    });
    fill(dashes.current, geo.dashes, (p, o) => {
      o.position.set(p.x, p.y, p.z);
      o.rotation.set(0, p.rot, 0);
      o.scale.setScalar(1);
    });
    fill(lamps.current, geo.lamps, (p, o) => {
      o.position.set(p.x, p.y, p.z);
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(1);
    });
  }, [geo]);

  // Cars: pairs of headlights going out, tail lights coming in, gliding along the roads.
  const time = useRef(0);
  useFrame((_, delta) => {
    if (!visible || !geo) return;
    if (!reducedMotion) time.current += delta;
    // Village windows breathe with the music.
    mats.window.color.copy(windowColor).multiplyScalar(1.6 + pulses.ground * 1.2);
    const t = time.current;
    let n = 0;
    for (let r = 0; r < geo.roads.length; r++) {
      const path = geo.roads[r];
      for (let c = 0; c < CARS_PER_ROAD; c++) {
        const outbound = c % 2 === 0;
        let u = (t * 0.018 * (0.8 + hash(r, c) * 0.5) + c / CARS_PER_ROAD + r * 0.13) % 1;
        if (!outbound) u = 1 - u;
        const f = u * (path.length - 1);
        const i = Math.floor(f), k = f - i;
        const a = path[i], b = path[Math.min(path.length - 1, i + 1)];
        const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
        const side = outbound ? 0.22 : -0.22;
        dummy.position.set(a.x + dx * k + (-dz / len) * side, a.y + (b.y - a.y) * k + 0.12, a.z + dz * k + (dx / len) * side);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        (outbound ? heads : tails).current?.setMatrixAt(Math.floor(n / 2), dummy.matrix);
        n++;
      }
    }
    if (heads.current) heads.current.instanceMatrix.needsUpdate = true;
    if (tails.current) tails.current.instanceMatrix.needsUpdate = true;
  });

  if (!land || !geo) return null;
  const cars = (geo.roads.length * CARS_PER_ROAD) / 2;
  return (
    <group visible={visible}>
      <mesh geometry={geo.ground} material={mats.terrain} position={[0, GROUND_Y - landHeight(0, 0, R), 0]} raycast={noRaycast} receiveShadow />
      {geo.road.map((g, i) => (
        <mesh key={i} geometry={g} material={mats.road} raycast={noRaycast} />
      ))}
      {geo.river.map((g, i) => (
        <mesh key={`r${i}`} geometry={g} material={mats.water} raycast={noRaycast} />
      ))}
      <instancedMesh ref={houses} args={[houseGeo, mats.house, geo.houses.length]} raycast={noRaycast} />
      <instancedMesh ref={roofs} args={[roofGeo, mats.roof, geo.houses.length]} raycast={noRaycast} />
      <instancedMesh ref={windows} args={[windowGeo, mats.window, geo.lit.length]} raycast={noRaycast} />
      <instancedMesh ref={trees} args={[treeGeo, mats.tree, geo.trees.length]} raycast={noRaycast} />
      <instancedMesh ref={lamps} args={[lampGeo, mats.lamp, geo.lamps.length]} raycast={noRaycast} />
      <instancedMesh ref={dashes} args={[dashGeo, mats.dash, geo.dashes.length]} raycast={noRaycast} />
      <instancedMesh ref={heads} args={[carGeo, mats.head, cars]} raycast={noRaycast} frustumCulled={false} />
      <instancedMesh ref={tails} args={[carGeo, mats.tail, cars]} raycast={noRaycast} frustumCulled={false} />
    </group>
  );
}
