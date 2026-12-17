import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { LandDef } from '../../cosmetics/catalog';
import type { CityPlan, Rect } from '../layouts';
import { liveTowns, pulses } from '../pulseBus';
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
  // Noise is only worked out where it shows: flat ground near the city, mountains only far out.
  const hk = smooth(R * 1.3, R * 3.2, d);
  const hills = hk > 0 ? hk * (fbm(x / (R * 0.9), z / (R * 0.9)) - 0.3) * R * 0.32 : 0;
  const mk = smooth(R * 5, R * 8, d);
  let mountains = 0;
  if (mk > 0) {
    const ridge = 1 - Math.abs(fbm(x / (R * 2.2) + 7, z / (R * 2.2) - 3, 5) * 2 - 1);
    mountains = mk * (0.3 + ridge * ridge) * R * 0.55;
  }
  // Level with the city's streets (just below them), so the city sits in the land, not on top of it.
  return -0.15 + Math.max(0, hills) + mountains;
}

// ---------- the component ----------


function terrain(R: number, size: number, segments: number, land: LandDef, height: Height) {
  const g = new THREE.PlaneGeometry(size * 2, size * 2, segments, segments).rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i), pos.getZ(i)));
  g.computeVertexNormals();
  paintTerrain(g, R, land);
  return g;
}

/**
 * Colours the terrain for a world from the heights already in it, so changing world only repaints
 * (it used to rebuild the whole landscape, heights and all, just to change colours).
 */
function paintTerrain(g: THREE.BufferGeometry, R: number, land: LandDef) {
  const pos = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const old = g.getAttribute('color') as THREE.BufferAttribute | undefined;
  const colors = old && old.count === pos.count ? (old.array as Float32Array) : new Float32Array(pos.count * 3);
  const ground = new THREE.Color(land.ground), hill = new THREE.Color(land.hill), mountain = new THREE.Color(land.mountain);
  const fields = land.fields.map((c) => new THREE.Color(c));
  const c = new THREE.Color();
  const cell = R * 0.45;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const d = Math.hypot(x, z);
    // Fields: a patchwork of plots (one colour per cell, cells skewed so they don't look like a grid).
    const fx = Math.floor((x + z * 0.35) / cell), fz = Math.floor((z - x * 0.2) / cell);
    c.copy(fields[Math.floor(hash(fx, fz) * fields.length) % fields.length]);
    c.lerp(ground, 1 - smooth(R * 0.85, R * 1.2, d));
    c.lerp(hill, smooth(R * 0.05, R * 0.4, y) * 0.8);
    c.lerp(mountain, smooth(R * 4.5, R * 7, d));
    // Moon dust: crater walls facing the light are bright, the far walls fall into shadow.
    const k = land.craters ? 1 + (-normal.getX(i) * 0.55 + normal.getZ(i) * 0.35) * 1.6 : 1;
    colors[i * 3] = c.r * k;
    colors[i * 3 + 1] = c.g * k;
    colors[i * 3 + 2] = c.b * k;
  }
  if (old && old.array === colors) old.needsUpdate = true;
  else g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/**
 * Fast "is anything of these paths within d of (x, z)?" for placing houses and trees: the paths' points
 * are bucketed in a grid, so each check looks at a few nearby cells instead of every point of every road.
 */
function pathIndex(paths: THREE.Vector3[][], cell = 2) {
  const grid = new Map<number, number[]>();
  const key = (i: number, k: number) => i * 100003 + k;
  for (const p of paths) {
    for (const q of p) {
      const kk = key(Math.floor(q.x / cell), Math.floor(q.z / cell));
      let list = grid.get(kk);
      if (!list) grid.set(kk, (list = []));
      list.push(q.x, q.z);
    }
  }
  return (x: number, z: number, d: number) => {
    const r = Math.ceil(d / cell), cx = Math.floor(x / cell), cz = Math.floor(z / cell), d2 = d * d;
    for (let i = -r; i <= r; i++) {
      for (let k = -r; k <= r; k++) {
        const list = grid.get(key(cx + i, cz + k));
        if (!list) continue;
        for (let j = 0; j < list.length; j += 2) {
          const dx = list[j] - x, dz = list[j + 1] - z;
          if (dx * dx + dz * dz < d2) return true;
        }
      }
    }
    return false;
  };
}


/** A town on the hills: one of the repo's dependencies (or an unnamed village when there are none). */
export interface Town {
  name: string | null;
  dev: boolean;
  x: number;
  z: number;
  r: number;
}

/** A stable number in [0, 1) from a string, so each library keeps its place on the map. */
function strHash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}

/**
 * The repo's dependencies as towns: libraries it runs with are bigger towns closer in; build and test tools are
 * hamlets further out. Places are spread around the city and fixed per library name.
 */
function placeTowns(R: number, libs: { name: string; dev: boolean }[], max: number): Town[] {
  const list = libs.length
    ? libs.slice(0, max)
    : Array.from({ length: 6 }, (_, i) => ({ name: `village-${i}`, dev: i % 2 === 1 }));
  const towns: Town[] = [];
  list.forEach((l, i) => {
    const base = (i / list.length) * Math.PI * 2 + strHash(l.name) * 0.5;
    const r = R * (l.dev ? 0.16 : 0.24 + Math.min(0.1, 0.02 * (list.length - i) / 2));
    for (let attempt = 0; attempt < 24; attempt++) {
      const a = base + (attempt % 2 ? 1 : -1) * Math.ceil(attempt / 2) * 0.17;
      const d = R * ((l.dev ? 3.1 : 1.95) + strHash(l.name + attempt) * 0.9 + Math.floor(attempt / 8) * 0.5);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (towns.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r + R * 0.35)) continue;
      towns.push({ name: libs.length ? l.name : null, dev: l.dev, x, z, r });
      return;
    }
  });
  return towns;
}

type Height = (x: number, z: number) => number;

function along(points: THREE.Vector3[], samples: number, height: Height, lift: number) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return curve.getSpacedPoints(samples).map((p) => new THREE.Vector3(p.x, height(p.x, p.z) + lift, p.z));
}

/** Craters across the plain beyond the city: bowls with raised rims, big and small. */
function craters(R: number, height: Height): Height {
  const rng = mulberry32(51);
  const list: { x: number; z: number; r: number; depth: number }[] = [];
  for (let i = 0; i < 70; i++) {
    const a = rng() * Math.PI * 2, d = R * (1.6 + Math.pow(rng(), 1.4) * 5);
    const r = R * (0.12 + Math.pow(rng(), 2.2) * 0.55);
    list.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, r, depth: r * 0.32 });
  }
  return (x, z) => {
    let y = height(x, z);
    const keep = smooth(R * 1.3, R * 1.8, Math.hypot(x, z));
    if (!keep) return y;
    for (const c of list) {
      const d = Math.hypot(x - c.x, z - c.z);
      if (d > c.r * 1.8) continue;
      const u = d / c.r;
      const bowl = u < 1 ? -c.depth * (1 - u * u) : 0;
      const rim = c.depth * 0.38 * Math.exp(-Math.pow((u - 1) / 0.28, 2));
      y += (bowl + rim) * keep;
    }
    return y;
  };
}

/** A faint neon grid for the Synthwave hills: lines glow, the squares between stay dark. */
function gridTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 64, 3);
  g.fillRect(0, 0, 3, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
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
 * The road network. A ring road runs round the city and every street meets it, so no street just stops at the
 * city's edge. Roads branch off the ring to each town, a couple of main roads carry on to the horizon, and
 * neighbouring towns are joined by lanes. Every road starts somewhere and ends somewhere.
 */
function roadNetwork(R: number, plan: CityPlan, towns: Town[], height: Height) {
  const roads: Road[] = [];
  const lift = (x: number, z: number) => Math.max(height(x, z), RIVER_Y + 0.1);
  // Ring road: a rounded rectangle just outside the city's ground.
  const g = plan.ground;
  // It runs right along the edge of the city's asphalt, at the same level, like a boulevard round the centre.
  const hw = g.w / 2 + 1 + MAIN_W / 2 - 0.05, hd = g.d / 2 + 1 + MAIN_W / 2 - 0.05, rc = 1.6;
  const ring: THREE.Vector3[] = [];
  const corner = (cx: number, cz: number, a0: number) => {
    for (let k = 0; k <= 6; k++) {
      const a = a0 + (k / 6) * (Math.PI / 2);
      ring.push(new THREE.Vector3(cx + Math.cos(a) * rc, 0, cz + Math.sin(a) * rc));
    }
  };
  corner(g.x + hw - rc, g.z + hd - rc, 0);
  corner(g.x - hw + rc, g.z + hd - rc, Math.PI / 2);
  corner(g.x - hw + rc, g.z - hd + rc, Math.PI);
  corner(g.x + hw - rc, g.z - hd + rc, Math.PI * 1.5);
  const ringPts: THREE.Vector3[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.8));
    for (let k = 0; k < n; k++) ringPts.push(new THREE.Vector3(a.x + ((b.x - a.x) * k) / n, 0, a.z + ((b.z - a.z) * k) / n));
  }
  ringPts.push(ringPts[0].clone());
  roads.push({ pts: ringPts.map((p) => new THREE.Vector3(p.x, 0, p.z)), main: true, closed: true });

  // The city's streets run straight onto the ring: no link roads, no gap.
  // The point on the ring facing a direction.
  const ringToward = (x: number, z: number) => {
    const a = Math.atan2(z - g.z, x - g.x);
    let best = ringPts[0], bestDa = Infinity;
    for (const p of ringPts) {
      let da = Math.abs(Math.atan2(p.z - g.z, p.x - g.x) - a);
      if (da > Math.PI) da = Math.PI * 2 - da;
      if (da < bestDa) {
        bestDa = da;
        best = p;
      }
    }
    return best;
  };

  // A road from the ring to each town, bending gently.
  for (const t of towns) {
    const s = ringToward(t.x, t.z);
    const out = new THREE.Vector3(s.x + (s.x - g.x) * 0.15, 0, s.z + (s.z - g.z) * 0.15);
    const mx = (out.x + t.x) / 2, mz = (out.z + t.z) / 2;
    const bend = (strHash(t.name ?? `${t.x}`) - 0.5) * 0.3;
    const mid = new THREE.Vector3(mx + (t.z - out.z) * bend, 0, mz - (t.x - out.x) * bend);
    roads.push({ pts: along([new THREE.Vector3(s.x, 0, s.z), out, mid, new THREE.Vector3(t.x, 0, t.z)], 60, lift, 0.05), main: !t.dev });
  }

  // Two main roads on to the horizon, on opposite sides, through the nearest town on the way if there is one.
  for (const a of [0.35, 0.35 + Math.PI]) {
    const far = new THREE.Vector3(Math.cos(a) * R * 7.5, 0, Math.sin(a) * R * 7.5);
    const s = ringToward(far.x, far.z);
    const pts = [new THREE.Vector3(s.x, 0, s.z), new THREE.Vector3(s.x * 1.3, 0, s.z * 1.3), new THREE.Vector3(Math.cos(a + 0.12) * R * 4, 0, Math.sin(a + 0.12) * R * 4), far];
    roads.push({ pts: along(pts, 80, lift, 0.05), main: true });
  }

  // Lanes between towns that are close to each other.
  const linked = new Set<string>();
  towns.forEach((t, i) => {
    let j = -1, dj = Infinity;
    towns.forEach((u, k) => {
      const d = Math.hypot(t.x - u.x, t.z - u.z);
      if (k !== i && d < dj) {
        j = k;
        dj = d;
      }
    });
    const key = [Math.min(i, j), Math.max(i, j)].join('-');
    if (j < 0 || linked.has(key) || dj > R * 1.8) return;
    linked.add(key);
    const u = towns[j];
    const midp = new THREE.Vector3((t.x + u.x) / 2 + (u.z - t.z) * 0.12, 0, (t.z + u.z) / 2 - (u.x - t.x) * 0.12);
    roads.push({ pts: along([new THREE.Vector3(t.x, 0, t.z), midp, new THREE.Vector3(u.x, 0, u.z)], 36, lift, 0.05), main: false });
  });
  // The ring is flat at street level; the country roads follow the land.
  const graded = roads.map((r) => ({ ...r, pts: r.closed ? r.pts.map((p) => new THREE.Vector3(p.x, CITY_STREET_Y + 0.006, p.z)) : grade(r.pts, lift) }));
  // Where a city street meets the ring, the ring's inner edge line opens for it.
  // (The exit point is at the edge of the city's asphalt, which is where the ring's inner line runs.)
  const gates = plan.exits.map((e) => ({ x: e.x, z: e.z }));
  return { roads: graded, junctions: junctions(graded), gates };
}

interface Road {
  pts: THREE.Vector3[];
  main: boolean;
  closed?: boolean;
}

/**
 * Where one road ends on another (a T-junction). The joining road's lines and verges stop at the other
 * road's edge, and the other road's edge line opens only on the side the joining road comes in from.
 */
interface Junction {
  /** Where the joining road ends, on the other road's centre line. */
  x: number;
  y: number;
  z: number;
  /** Where the joining road crosses the other road's edge. */
  ex: number;
  ez: number;
  joiner: number;
  main: number;
  mainHalf: number;
  joinHalf: number;
}

const CITY_STREET_Y = -0.125;
const widthOf = (r: Road) => (r.main ? MAIN_W : LANE_W);

/** Moves one end of a road up or down by dy, easing back to its own grade over the next few points. */
function easeEnd(pts: THREE.Vector3[], end: number, dy: number) {
  const n = Math.min(8, pts.length - 1);
  for (let k = 0; k <= n; k++) {
    const i = end === 0 ? k : pts.length - 1 - k;
    const t = 1 - k / n;
    pts[i].y += dy * t * t * (3 - 2 * t);
  }
}

/**
 * Finds every place a road ends on another road, snaps the end to the other road's level so they meet
 * without a step, and returns a junction there.
 */
function junctions(roads: Road[]): Junction[] {
  const out: Junction[] = [];
  roads.forEach((road, ri) => {
    if (road.closed) return;
    for (const end of [0, road.pts.length - 1]) {
      const p = road.pts[end];
      let best: THREE.Vector3 | null = null, bestD = Infinity, main = -1;
      roads.forEach((o, oi) => {
        if (oi === ri) return;
        for (const q of o.pts) {
          const d = Math.hypot(q.x - p.x, q.z - p.z);
          if (d < bestD) {
            bestD = d;
            best = q;
            main = oi;
          }
        }
      });
      if (!best || bestD > 0.7) continue;
      const q = best as THREE.Vector3;
      easeEnd(road.pts, end, q.y - p.y);
      // Which way the joining road leaves the junction.
      const inner = road.pts[end === 0 ? Math.min(4, road.pts.length - 1) : Math.max(0, road.pts.length - 5)];
      const dx = inner.x - q.x, dz = inner.z - q.z, len = Math.hypot(dx, dz) || 1;
      const mainHalf = widthOf(roads[main]) / 2;
      out.push({ x: q.x, y: q.y, z: q.z, ex: q.x + (dx / len) * mainHalf, ez: q.z + (dz / len) * mainHalf, joiner: ri, main, mainHalf, joinHalf: widthOf(road) / 2 });
    }
  });
  return out;
}

/** Whether a point of road ri's lines or verges falls inside a junction (and so is left plain). */
function inJunctionOf(list: Junction[], ri: number, x: number, z: number) {
  for (const j of list) {
    if (j.joiner === ri && Math.hypot(j.x - x, j.z - z) < j.mainHalf + 0.15) return true;
    if (j.main === ri && Math.hypot(j.ex - x, j.ez - z) < j.joinHalf + 0.1) return true;
  }
  return false;
}

/** Junction patches: flat discs of asphalt laid just over the roads where they meet. */
function junctionPads(list: Junction[]) {
  if (!list.length) return null;
  // A patch where the joining road meets the other road's edge, covering the other road's verge there.
  const parts = list.map((j) => new THREE.CircleGeometry(j.joinHalf + 0.04, 24).rotateX(-Math.PI / 2).translate(j.ex, j.y + 0.012, j.ez));
  const pos: number[] = [], idx: number[] = [];
  for (const g of parts) {
    const base = pos.length / 3;
    pos.push(...(g.getAttribute('position').array as Float32Array));
    const ix = g.getIndex()!;
    for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
    g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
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

/**
 * A real road's grade: it rises and falls smoothly instead of following every bump, and never dips under the
 * ground along its middle (the shoulders take up the difference, like a cutting or an embankment).
 */
function grade(pts: THREE.Vector3[], height: Height) {
  const ground = pts.map((p) => height(p.x, p.z));
  const n = pts.length;
  return pts.map((p, i) => {
    let sum = 0, w = 0;
    for (let k = -5; k <= 5; k++) {
      const j = Math.min(n - 1, Math.max(0, i + k));
      const wk = 6 - Math.abs(k);
      sum += ground[j] * wk;
      w += wk;
    }
    // The ends stay where they meet another road, so junctions line up.
    const ends = Math.min(i, n - 1 - i) < 2;
    const y = ends ? ground[i] : Math.max(sum / w, ground[i] - 0.04);
    return new THREE.Vector3(p.x, y + 0.07, p.z);
  });
}

/**
 * A road you can read as a road: asphalt between two painted edge lines, with gravel shoulders that slope down
 * (or up) to meet the fields on either side. Groups: 0 asphalt, 1 shoulders, 2 painted lines.
 */
function roadMesh(path: THREE.Vector3[], width: number, height: Height, plain: (x: number, z: number) => boolean = () => false) {
  const half = width / 2;
  // [from, to, material, outer] across the road, left to right; outer edges follow the ground beside the road.
  const strips: [number, number, number][] = [
    [-half - 0.55, -half, 1],
    [-half, -half + 0.05, 0],
    [-half + 0.05, -half + 0.11, 2],
    [-half + 0.11, half - 0.11, 0],
    [half - 0.11, half - 0.05, 2],
    [half - 0.05, half, 0],
    [half, half + 0.55, 1],
  ];
  const pos: number[] = [];
  const groups: number[][] = [[], [], []];
  const normals: THREE.Vector2[] = path.map((_, i) => {
    const q = path[Math.min(path.length - 1, i + 1)], o = path[Math.max(0, i - 1)];
    const dx = q.x - o.x, dz = q.z - o.z, len = Math.hypot(dx, dz) || 1;
    return new THREE.Vector2(-dz / len, dx / len);
  });
  const yAt = (p: THREE.Vector3, n: THREE.Vector2, off: number) => {
    if (Math.abs(off) <= half + 1e-4) return p.y + (Math.abs(off) > half - 0.12 && Math.abs(off) < half - 0.04 ? 0.004 : 0);
    // Out at the edge of the shoulder the road meets the field, just below it so no seam shows.
    return height(p.x + n.x * off, p.z + n.y * off) - 0.03;
  };
  for (const [a, b, m] of strips) {
    const base = pos.length / 3;
    path.forEach((p, i) => {
      const n = normals[i];
      pos.push(p.x + n.x * a, yAt(p, n, a), p.z + n.y * a, p.x + n.x * b, yAt(p, n, b), p.z + n.y * b);
    });
    for (let i = 0; i < path.length - 1; i++) {
      const v = base + i * 2;
      // Inside a junction the painted edge lines stop: plain asphalt where the roads cross.
      const mid = path[i], n = normals[i], off = (a + b) / 2;
      const inside = plain(mid.x + n.x * off, mid.z + n.y * off);
      // No verge inside a junction either: the other road's surface is there.
      if (inside && m === 1) continue;
      const mat = m === 2 && inside ? 0 : m;
      groups[mat].push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const idx: number[] = [];
  groups.forEach((list, m) => {
    g.addGroup(idx.length, list.length, m);
    idx.push(...list);
  });
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * The ground with every road's bed cut into it: level across the road, blending back into the fields a little
 * way out, so a road on a hillside sits on a terrace instead of disappearing into the slope.
 */
function withRoadBeds(roads: { pts: THREE.Vector3[]; main: boolean }[], height: Height): Height {
  const CELL = 2;
  // Numeric cell keys: this runs for every vertex of the terrain, and string keys made it slow.
  const key = (i: number, k: number) => i * 100003 + k;
  const grid = new Map<number, { x: number; y: number; z: number; half: number }[]>();
  for (const r of roads) {
    const half = (r.main ? MAIN_W : LANE_W) / 2;
    for (const p of r.pts) {
      const kk = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
      let list = grid.get(kk);
      if (!list) grid.set(kk, (list = []));
      list.push({ x: p.x, y: p.y, z: p.z, half });
    }
  }
  return (x, z) => {
    const y = height(x, z);
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let best: { y: number; half: number } | null = null, bestD = Infinity;
    for (let i = -1; i <= 1; i++) {
      for (let k = -1; k <= 1; k++) {
        const list = grid.get(key(cx + i, cz + k));
        if (!list) continue;
        for (const q of list) {
          const d = Math.hypot(q.x - x, q.z - z);
          if (d < bestD) {
            bestD = d;
            best = q;
          }
        }
      }
    }
    if (!best) return y;
    const bed = best.y - 0.07;
    const t = smooth(best.half + 0.3, best.half + 1.6, bestD);
    return bed + (y - bed) * t;
  };
}

const MAIN_W = 1.7;
const LANE_W = 1.25;

/** All the roads as one mesh (one draw per material instead of three per road). Groups as roadMesh. */
function mergeRoads(parts: THREE.BufferGeometry[]) {
  const pos: number[] = [], nor: number[] = [];
  const byMat: number[][] = [[], [], []];
  for (const g of parts) {
    const base = pos.length / 3;
    pos.push(...(g.getAttribute('position').array as Float32Array));
    nor.push(...(g.getAttribute('normal').array as Float32Array));
    const idx = g.getIndex()!;
    for (const grp of g.groups) for (let i = grp.start; i < grp.start + grp.count; i++) byMat[grp.materialIndex ?? 0].push(base + idx.getX(i));
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const all: number[] = [];
  byMat.forEach((list, m) => {
    out.addGroup(all.length, list.length, m);
    for (const v of list) all.push(v);
  });
  out.setIndex(all);
  return out;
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
  const nearRoad = pathIndex(roads);
  const nearRiver = pathIndex(rivers);
  const clear = (x: number, z: number) => Math.hypot(x, z) > R * 1.25 && !nearRoad(x, z, 1.45) && !nearRiver(x, z, 1.4);
  const add = (x: number, z: number, faceX: number, faceZ: number) => {
    const s = 0.55 + rng() * 0.5;
    // Houses face the village square (or the road), give or take.
    const rot = Math.atan2(faceX - x, faceZ - z) + (rng() - 0.5) * 0.5;
    out.push({ x, y: height(x, z), z, s, h: s * (0.75 + rng() * 0.7), rot });
  };
  for (const c of centres) {
    // Bigger towns for bigger footprints (libraries the code runs with), hamlets for dev tools.
    const n = Math.round(perVillage * Math.pow(c.r / (R * 0.22), 2) * (0.8 + rng() * 0.4));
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
      const x = q.x + (-dz / len) * side * 2.1, z = q.z + (dx / len) * side * 2.1;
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
  libraries,
}: {
  land: LandDef | null;
  radius: number;
  visible: boolean;
  lowPower: boolean;
  /** The city's streets and river, which the country roads and the river continue. */
  plan: CityPlan | undefined;
  /** The repo's dependencies (runtime first): each becomes a named town. */
  libraries: { name: string; dev: boolean }[];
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
      road: new THREE.MeshStandardMaterial({ roughness: 0.85 }),
      shoulder: new THREE.MeshStandardMaterial({ roughness: 1 }),
      pad: new THREE.MeshStandardMaterial({ roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      line: new THREE.MeshStandardMaterial({ color: '#d9d4c7', emissive: '#d9d4c7', emissiveIntensity: 0.12, roughness: 0.6 }),
      water: new THREE.MeshStandardMaterial({ color: '#1a2a44', emissive: '#4a6a9a', emissiveIntensity: 0.2, roughness: 0.15, metalness: 0.4 }),
      lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd08a').multiplyScalar(1.8), toneMapped: false }),
      dash: new THREE.MeshStandardMaterial({ color: '#e0c46a', emissive: '#e0c46a', emissiveIntensity: 0.15, roughness: 0.6 }),
      head: new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4d6').multiplyScalar(2.4), toneMapped: false }),
      tail: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff4a3a').multiplyScalar(2), toneMapped: false }),
    }),
    [],
  );
  const gridTex = useMemo(gridTexture, []);
  const roadMats = useMemo(() => [mats.road, mats.shoulder, mats.line], [mats]);
  const windowColor = useMemo(() => new THREE.Color(), []);
  useEffect(() => {
    if (!land) return;
    mats.house.color.set(land.house);
    mats.roof.color.set(land.roof);
    mats.tree.color.set(land.tree);
    mats.road.color.set(land.road);
    mats.pad.color.set(land.road);
    // Gravel: halfway between the asphalt and the fields, a little lighter than both.
    mats.shoulder.color.set(land.road).lerp(new THREE.Color(land.ground), 0.5).offsetHSL(0, -0.05, 0.06);
    windowColor.set(land.window);
    // Synthwave: neon lines across the hills, a few metres apart.
    const t = mats.terrain;
    if (land.grid) {
      t.emissiveMap = gridTex;
      gridTex.repeat.set((size * 2) / 2.4, (size * 2) / 2.4);
      t.emissive.set(land.grid);
      t.emissiveIntensity = 1.1;
    } else {
      t.emissiveMap = null;
      t.emissive.set('#000');
      t.emissiveIntensity = 0;
    }
    t.needsUpdate = true;
  }, [land, mats, windowColor, gridTex, size]);
  useEffect(() => () => gridTex.dispose(), [gridTex]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  const geo = useMemo(() => {
    if (!land || !plan) return null;
    const rivers = riverPaths(R, plan.river);
    const carved = land.craters ? craters(R, carvedHeight(R, rivers)) : carvedHeight(R, rivers);
    const towns = placeTowns(R, libraries, lowPower ? 8 : 14);
    const centres = towns;
    const net = roadNetwork(R, plan, towns, carved);
    const roads = net.roads;
    // Centre-line dashes stop where roads meet.
    const inJunction = (x: number, z: number, pad = 0) => net.junctions.some((j) => Math.hypot(j.x - x, j.z - z) < j.mainHalf + pad);
    // Everything else stands on the ground with the road beds cut in.
    const ground = withRoadBeds(roads, carved);
    const height = ground;
    const roadPts = roads.map((r) => r.pts);
    const homes = placeHouses(R, centres, roads.filter((r) => !r.closed).map((r) => r.pts), rivers, lowPower ? 14 : 24, height);
    const nearRoad = pathIndex(roadPts);
    const nearRiver = pathIndex(rivers);
    const nearAnything = (x: number, z: number) =>
      Math.hypot(x, z) < R * 1.3 || centres.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.6) || nearRiver(x, z, 1.8) || nearRoad(x, z, 1.6);
    const trees = forests(R, Math.round((lowPower ? 350 : 900) * (land.trees ?? 1)), nearAnything, height);
    // Streetlights where people live: near the city and through the villages, not along empty country roads.
    const lamps: Placed[] = [];
    for (const r of roads) {
      const p = r.pts;
      for (let i = 3; i < p.length; i += r.closed ? 4 : 5) {
        const q = p[i], o = p[i - 1];
        // Streetlights on the ring road and through the towns; the country roads between stay dark.
        const lit = r.closed || centres.some((c) => Math.hypot(c.x - q.x, c.z - q.z) < c.r + 0.8);
        if (!lit) continue;
        const dx = q.x - o.x, dz = q.z - o.z, len = Math.hypot(dx, dz) || 1;
        const side = r.closed ? 1 : i % 2 ? 1 : -1;
        lamps.push({ x: q.x + (-dz / len) * 1.25 * side, y: q.y + 0.9, z: q.z + (dx / len) * 1.25 * side, s: 1, h: 1, rot: 0 });
      }
    }
    // Lane markings, like the city's own streets, so the roads read clearly against the fields.
    const dashes: Placed[] = [];
    for (const p of roadPts) {
      for (let i = 1; i < p.length - 1; i += 2) {
        const q = p[i], o = p[i - 1];
        if (inJunction(q.x, q.z, 0.2)) continue;
        dashes.push({ x: q.x, y: q.y + 0.006, z: q.z, s: 1, h: 1, rot: Math.atan2(q.x - o.x, q.z - o.z) });
      }
    }
    const groundGeo = terrain(R, size, segments, land, height);
    return {
      height,
      dashes,
      ground: groundGeo,
      roads: roadPts,
      road: mergeRoads(
        roads.map((r, ri) =>
          roadMesh(r.pts, widthOf(r), ground, (x, z) => inJunctionOf(net.junctions, ri, x, z) || (!!r.closed && net.gates.some((g) => Math.hypot(g.x - x, g.z - z) < 0.72))),
        ),
      ),
      pads: junctionPads(net.junctions),
      towns: towns.map((t) => ({ ...t, y: height(t.x, t.z) })),
      // Cars only on the roads between places (not the short links from the streets to the ring).
      carRoads: roadPts.filter((p) => p.length >= 30),
      river: rivers.map((p) => ribbon(p, (plan.river?.d ?? 2.6) * 0.95)),
      houses: homes,
      trees,
      lamps,
      // Some windows are dark: about two in three houses have a light on.
      lit: homes.filter((_, i) => hash(i, 3) < 0.68),
    };
    // Colours are applied separately; the shapes only change with the city's shape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [R, size, segments, lowPower, !!land, land?.craters, land?.trees, plan?.signature, libraries.map((l) => l.name).join(',')]);
  useEffect(() => () => geo?.river.forEach((g) => g.dispose()), [geo]);
  useEffect(() => () => geo?.ground.dispose(), [geo]);
  useEffect(() => () => geo?.road.dispose(), [geo]);
  useEffect(() => () => geo?.pads?.dispose(), [geo]);
  useEffect(() => {
    liveTowns.length = 0;
    if (geo && visible) for (const t of geo.towns) if (t.name) liveTowns.push({ x: t.x, y: t.y, z: t.z, name: t.name, dev: t.dev });
  }, [geo, visible]);

  // Re-colour the terrain when the world changes (no new shapes).
  useEffect(() => {
    if (land && geo) paintTerrain(geo.ground, R, land);
  }, [land, geo, R]);

  const houseGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  const domes = !!land?.domes;
  const roofGeo = useMemo(
    () =>
      domes
        ? new THREE.SphereGeometry(0.62, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2)
        : new THREE.ConeGeometry(0.78, 0.55, 4, 1).rotateY(Math.PI / 4).translate(0, 0.27, 0),
    [domes],
  );
  const windowGeo = useMemo(() => new THREE.PlaneGeometry(0.22, 0.16), []);
  const treeGeo = useMemo(() => new THREE.ConeGeometry(0.3, 0.95, 6, 1).translate(0, 0.47, 0), []);
  const lampGeo = useMemo(() => new THREE.SphereGeometry(0.075, 6, 4), []);
  const dashGeo = useMemo(() => new THREE.PlaneGeometry(0.07, 0.5).rotateX(-Math.PI / 2), []);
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
    // Moon bases are low drums under their domes; houses are taller under pitched roofs.
    const wall = domes ? 0.35 : 1;
    fill(houses.current, geo.houses, (p, o) => {
      o.position.set(p.x, p.y - 0.05, p.z);
      o.rotation.set(0, p.rot, 0);
      o.scale.set(p.s, p.h * wall, p.s * 0.8);
    });
    fill(roofs.current, geo.houses, (p, o) => {
      o.position.set(p.x, p.y - 0.05 + p.h * wall, p.z);
      o.rotation.set(0, p.rot, 0);
      o.scale.set(p.s, p.s, p.s * 0.8);
    });
    fill(windows.current, geo.lit, (p, o) => {
      // On the front wall, facing the city's side of the house.
      const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
      o.position.set(p.x + fx * p.s * 0.41, p.y + p.h * wall * 0.45, p.z + fz * p.s * 0.41);
      o.rotation.set(0, p.rot, 0);
      o.scale.set(p.s * 1.4, p.h * Math.min(1.6, wall * 2), 1);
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
  }, [geo, domes]);

  // Cars: pairs of headlights going out, tail lights coming in, gliding along the roads.
  const time = useRef(0);
  useFrame((_, delta) => {
    if (!visible || !geo) return;
    if (!reducedMotion) time.current += delta;
    // Village windows breathe with the music.
    mats.window.color.copy(windowColor).multiplyScalar(1.6 + pulses.ground * 1.2);
    const t = time.current;
    let n = 0;
    for (let r = 0; r < geo.carRoads.length; r++) {
      const path = geo.carRoads[r];
      for (let c = 0; c < CARS_PER_ROAD; c++) {
        const outbound = c % 2 === 0;
        let u = (t * 0.018 * (0.8 + hash(r, c) * 0.5) + c / CARS_PER_ROAD + r * 0.13) % 1;
        if (!outbound) u = 1 - u;
        const f = u * (path.length - 1);
        const i = Math.floor(f), k = f - i;
        const a = path[i], b = path[Math.min(path.length - 1, i + 1)];
        const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
        const side = outbound ? 0.4 : -0.4;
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

  const cars = geo ? (geo.carRoads.length * CARS_PER_ROAD) / 2 : 0;
  return (
    <group visible={visible}>
      {land && geo && (
        <>
          <mesh geometry={geo.ground} material={mats.terrain} position={[0, 0, 0]} raycast={noRaycast} receiveShadow />
          <mesh geometry={geo.road} material={roadMats} raycast={noRaycast} receiveShadow />
          {geo.pads && <mesh geometry={geo.pads} material={mats.pad} raycast={noRaycast} receiveShadow />}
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
        </>
      )}
    </group>
  );
}
