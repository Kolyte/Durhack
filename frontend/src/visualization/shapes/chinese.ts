import * as THREE from 'three';
import type { FileInfo } from '../../model/repoModel';
import { withBeacon, type BuildingTraits, type Part, type ShapeRecipe } from './geometry';
import { chamfer, rect, walls, type Pt } from './realistic';

/**
 * The Pagoda style: a Chinese city. Halls with red columns and glowing lattice windows, curved tiled
 * roofs with upturned eaves, white stone platforms, tiered pagodas with golden finials, a round
 * Temple-of-Heaven hall for tests and an imperial gate hall for each module.
 *
 * Same rules as everywhere: taller = more lines (one storey is STOREY), more elaborate = more complex,
 * a rooftop beacon = async code. Lit lattice windows are tinted by the overlay colour.
 */

export const STOREY = 0.16;

/** Roof tile colours (the tile texture is grey and tinted). */
export const TILES = {
  gold: '#f5b82e', // imperial yellow glaze
  green: '#3f8f5a', // green glaze
  blue: '#2f5fa8', // Temple of Heaven blue
  grey: '#6b7078', // common grey tiles
} as const;
const RED = '#8f1f18';

interface Tex {
  tiles: { map: THREE.Texture; normal: THREE.Texture };
  stone: { map: THREE.Texture; normal: THREE.Texture };
}
let tex: Tex | null = null;
/** Roof-tile and stone textures, loaded once (they fill in when the images arrive). */
export function chineseTextures(): Tex {
  if (!tex) {
    const loader = new THREE.TextureLoader();
    const load = (name: string, srgb: boolean) => {
      const t = loader.load(`${import.meta.env.BASE_URL}textures/chinese/${name}`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 4;
      return t;
    };
    tex = {
      tiles: { map: load('tiles-color.jpg', true), normal: load('tiles-normal.jpg', false) },
      stone: { map: load('stone-color.jpg', true), normal: load('stone-normal.jpg', false) },
    };
  }
  return tex;
}

/** World size of one tile/stone texture repeat. */
const TILE_UV = 0.55;
const STONE_UV = 0.5;

/** Height of a hipped roof at `t` (0 at the eave, 1 at the ridge); `edge` is 1 at a hip, 0 mid-slope. */
const roofHeight = (rise: number, lift: number, t: number, edge: number) =>
  rise * Math.pow(t, 1.7) + rise * lift * Math.pow(edge, 8) * Math.pow(1 - t, 2);

/**
 * A hipped roof with a concave (sagging) profile and corners that sweep up, over a w × d building,
 * with eaves overhanging by `over`. The roof's base sits at y = 0.
 *
 * Each of the four slopes is its own surface, parameterised from its eave (t = 0) to the ridge or hip
 * (t = 1), so the hips are crisp edges and the tile rows run straight down every slope: the UVs go
 * along the eave (u) and up the slope (v). Neighbouring slopes meet exactly along the hip lines.
 */
function curvedRoof(w: number, d: number, rise: number, over: number, lift = 0.45, n = 8): THREE.BufferGeometry {
  const W = w / 2 + over;
  const D = d / 2 + over;
  const short = Math.min(W, D);
  const ex = W - short; // half-length of the ridge along x (0 for a square roof)
  const ez = D - short; // or along z
  const slope = Math.hypot(short, rise) / short; // horizontal → along-the-slope distance
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  // Four slopes: [eave start, eave end, ridge start, ridge end] in x/z, and which way "inwards" is.
  const faces: [Pt, Pt, Pt, Pt][] = [
    [[-W, D], [W, D], [-ex, ez], [ex, ez]], // front (+z)
    [[W, -D], [-W, -D], [ex, -ez], [-ex, -ez]], // back (−z)
    [[W, D], [W, -D], [ex, ez], [ex, -ez]], // right (+x)
    [[-W, -D], [-W, D], [-ex, -ez], [-ex, ez]], // left (−x)
  ];
  for (const [e0, e1, r0, r1] of faces) {
    const base = pos.length / 3;
    const eaveLen = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]);
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      for (let i = 0; i <= n; i++) {
        const a = i / n;
        const ex0 = e0[0] + (e1[0] - e0[0]) * a, ez0 = e0[1] + (e1[1] - e0[1]) * a;
        const rx = r0[0] + (r1[0] - r0[0]) * a, rz = r0[1] + (r1[1] - r0[1]) * a;
        const x = ex0 + (rx - ex0) * t;
        const z = ez0 + (rz - ez0) * t;
        pos.push(x, roofHeight(rise, lift, t, Math.abs(2 * a - 1)), z);
        // Tiles: u along the eave (centred), v up the slope.
        uv.push(((a - 0.5) * eaveLen) / TILE_UV, (t * short * slope) / TILE_UV);
      }
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a0 = base + j * (n + 1) + i, b0 = a0 + 1, c0 = a0 + n + 1, d0 = c0 + 1;
        idx.push(a0, b0, c0, b0, d0, c0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Ridges along the top and down the four hips, following the roof's curve. */
function ridges(w: number, d: number, rise: number, over: number, lift = 0.45): THREE.BufferGeometry[] {
  const W = w / 2 + over, D = d / 2 + over, short = Math.min(W, D);
  const r = Math.max(0.008, short * 0.03);
  const out: THREE.BufferGeometry[] = [];
  const ex = W - short, ez = D - short;
  if (ex > 0.001 || ez > 0.001) {
    out.push(new THREE.BoxGeometry(ex * 2 + r * 2, r * 2.4, ez * 2 + r * 2).translate(0, rise + r, 0));
  }
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      pts.push(new THREE.Vector3(sx * (W - t * short), roofHeight(rise, lift, t, 1) + r * 0.8, sz * (D - t * short)));
    }
    out.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, r, 4, false));
  }
  return out;
}

/** A roof part (tiles) plus its ridges and a glowing line along the eaves. */
function roof(parts: Part[], w: number, d: number, y: number, rise: number, over: number, detail = 12): void {
  parts.push({ geometry: curvedRoof(w, d, rise, over, 0.45, detail >= 12 ? 8 : 5), mat: 'tile', position: [0, y, 0] });
  // Small pagoda eaves skip the hip ridges (too small to see, and they add up over many tiers).
  if (detail >= 12) for (const g of ridges(w, d, rise, over)) parts.push({ geometry: g, mat: 'tile', position: [0, y, 0] });
}

/** A round roof (Temple of Heaven), concave, lathe-turned. */
function roundRoof(parts: Part[], r: number, y: number, rise: number, over: number): void {
  const pts: THREE.Vector2[] = [];
  const R = r + over;
  for (let k = 0; k <= 12; k++) {
    const t = k / 12; // 0 at the eave, 1 at the top
    pts.push(new THREE.Vector2(R * (1 - t) + 0.001, rise * Math.pow(t, 1.7)));
  }
  pts.reverse();
  const g = new THREE.LatheGeometry(pts, 24);
  parts.push({ geometry: g, mat: 'tile', position: [0, y, 0] });
}

/** White stone platform (terraces under halls), stepped. */
function platform(parts: Part[], pts: Pt[], y: number, h: number): void {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  // Planar UVs in world units so the paving is the same size everywhere.
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const up = Math.abs(n.getY(i)) > 0.5;
    const side = Math.abs(n.getX(i)) > Math.abs(n.getZ(i));
    uv[i * 2] = (up || !side ? p.getX(i) : p.getZ(i)) / STONE_UV;
    uv[i * 2 + 1] = (up ? p.getZ(i) : p.getY(i)) / STONE_UV;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  parts.push({ geometry: g, mat: 'stone', position: [0, y, 0] });
}

/** Red columns around a hall (a colonnade, slightly outside the walls). */
function columns(parts: Part[], w: number, d: number, y: number, h: number, per = 4): void {
  const r = Math.max(0.012, Math.min(w, d) * 0.03);
  for (let i = 0; i < per; i++) {
    const t = -0.5 + i / (per - 1);
    for (const [x, z] of [[t * w, d / 2], [t * w, -d / 2], [w / 2, t * d], [-w / 2, t * d]]) {
      parts.push({ geometry: new THREE.CylinderGeometry(r, r * 1.1, h, 8).deleteAttribute('uv'), mat: 'roof', position: [x, y + h / 2, z] });
    }
  }
}

/** Hanging lanterns at the corners of a hall (glow in the overlay colour). */
function lanterns(parts: Part[], w: number, d: number, y: number): void {
  const s = Math.max(0.025, Math.min(w, d) * 0.06);
  for (const [x, z] of [[w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]]) {
    parts.push({ geometry: new THREE.SphereGeometry(s, 8, 6), mat: 'accent', position: [x * 1.05, y - s * 1.6, z * 1.05], scale: [1, 1.25, 1] });
  }
}

/** A golden finial: a mast with stacked rings and a pearl on top. */
function finial(parts: Part[], y: number, size: number): number {
  const h = size * 3.2;
  parts.push({ geometry: new THREE.CylinderGeometry(size * 0.08, size * 0.14, h, 8), mat: 'accent', position: [0, y + h / 2, 0] });
  for (let i = 0; i < 5; i++) {
    parts.push({ geometry: new THREE.TorusGeometry(size * (0.32 - i * 0.04), size * 0.05, 4, 12), mat: 'accent', position: [0, y + h * (0.25 + i * 0.12), 0], rotation: [Math.PI / 2, 0, 0] });
  }
  parts.push({ geometry: new THREE.SphereGeometry(size * 0.22, 12, 10), mat: 'accent', position: [0, y + h + size * 0.15, 0] });
  return y + h + size * 0.4;
}

/**
 * One storey of a hall: lattice walls, colonnade, roof. Returns the height of the roof's eaves line
 * (where the next storey starts) and the roof top.
 */
function hallStorey(parts: Part[], w: number, d: number, y: number, storeys: number, roofRise: number, over: number) {
  const h = STOREY * storeys;
  parts.push({ geometry: walls(rect(w, d), y, h, 'hall'), mat: 'real' });
  columns(parts, w * 1.08, d * 1.08, y, h);
  roof(parts, w * 1.08, d * 1.08, y + h, roofRise, over);
  lanterns(parts, w * 1.08 + over, d * 1.08 + over, y + h);
  return { eaves: y + h, top: y + h + roofRise };
}

const recipeOf = (parts: Part[], anchorY: number, tile: string): ShapeRecipe => ({ anchorY, parts, facade: 'hall', floorH: STOREY, tile, trim: RED });

/** Pagoda-style building for any kind of file. */
export function chineseCity(kind: FileInfo['kind'], h: number, w: number, traits: BuildingTraits): ShapeRecipe {
  const parts: Part[] = [];
  const cx = traits.complexity;
  switch (kind) {
    case 'module': {
      // Imperial gate hall: a tall red-walled terrace, a hall with a colonnade and a double roof in gold.
      const base = Math.max(0.3, h * 0.35);
      platform(parts, rect(w * 1.15, w * 0.85), 0, base * 0.25);
      // Red terrace walls (plain lacquer colour, no texture).
      parts.push({ geometry: walls(rect(w * 1.05, w * 0.75), base * 0.25, base * 0.75, 'stone').deleteAttribute('uv'), mat: 'roof' });
      const hw = w * 0.85, hd = w * 0.55;
      const storeys = Math.max(1, Math.round((h * 0.5) / STOREY));
      // Lower eave (a skirt roof) halfway up, then the main roof.
      const y0 = base;
      const lower = hallStorey(parts, hw, hd, y0, Math.max(1, Math.floor(storeys / 2)), hd * 0.35, hd * 0.25);
      const upper = hallStorey(parts, hw * 0.92, hd * 0.92, lower.eaves + hd * 0.12, Math.max(1, Math.ceil(storeys / 2)), hd * 0.55, hd * 0.3);
      return recipeOf(parts, upper.top + 0.05, TILES.gold);
    }
    case 'test': {
      // Temple of Heaven: a round hall on a three-tier white terrace, under three blue round roofs.
      const r = w * 0.4;
      let y = 0;
      for (let i = 0; i < 3; i++) {
        const pr = w * (0.62 - i * 0.07);
        platform(parts, Array.from({ length: 24 }, (_, k) => [Math.cos((k / 24) * Math.PI * 2) * pr, -Math.sin((k / 24) * Math.PI * 2) * pr] as Pt), y, 0.05);
        y += 0.05;
      }
      const circle = (rad: number): Pt[] => Array.from({ length: 20 }, (_, k) => [Math.cos((k / 20) * Math.PI * 2) * rad, -Math.sin((k / 20) * Math.PI * 2) * rad] as Pt);
      const tiers = Math.max(2, Math.min(3, Math.round(h * 2)));
      for (let i = 0; i < tiers; i++) {
        const rr = r * (1 - i * 0.22);
        parts.push({ geometry: walls(circle(rr), y, STOREY, 'hall'), mat: 'real' });
        y += STOREY;
        roundRoof(parts, rr, y, rr * 0.45, rr * 0.3);
        y += rr * 0.18;
      }
      const top = finial(parts, y + r * 0.2, w * 0.12);
      return withBeacon(recipeOf(parts, top, TILES.blue), traits);
    }
    case 'docs': {
      // Library pavilion: two storeys in green glaze on a stone terrace.
      platform(parts, rect(w * 0.95, w * 0.8), 0, 0.06);
      const a = hallStorey(parts, w * 0.75, w * 0.6, 0.06, 1, w * 0.18, w * 0.12);
      const b = hallStorey(parts, w * 0.6, w * 0.48, a.eaves + w * 0.07, 1, w * 0.24, w * 0.12);
      return recipeOf(parts, b.top + 0.05, TILES.green);
    }
    case 'config': {
      // Gatehouse: a small hall with a grey roof.
      platform(parts, rect(w * 0.8, w * 0.6), 0, 0.04);
      const a = hallStorey(parts, w * 0.6, w * 0.42, 0.04, 1, w * 0.18, w * 0.1);
      return recipeOf(parts, a.top + 0.05, TILES.grey);
    }
    default:
      break;
  }
  if (cx < 0.25) {
    // Simple: a courtyard hall with a grey tiled roof on a low terrace.
    platform(parts, rect(w, w * 0.8), 0, 0.05);
    const storeys = Math.max(1, Math.min(2, Math.round((h * 0.5) / STOREY)));
    const a = hallStorey(parts, w * 0.8, w * 0.58, 0.05, storeys, w * 0.22, w * 0.12);
    return withBeacon(recipeOf(parts, a.top + 0.05, TILES.grey), traits);
  }
  if (cx < 0.5) {
    // Moderate: a drum tower: a tall stone base with an arched gate, a hall with a double roof.
    const base = Math.max(0.25, h * 0.4);
    platform(parts, rect(w * 0.95, w * 0.8), 0, base);
    parts.push({ geometry: new THREE.BoxGeometry(w * 0.22, base * 0.55, 0.02), mat: 'accent', position: [0, base * 0.275, w * 0.405] });
    const storeys = Math.max(1, Math.round((h * 0.6) / STOREY));
    const a = hallStorey(parts, w * 0.75, w * 0.6, base, Math.max(1, Math.floor(storeys / 2)), w * 0.16, w * 0.12);
    const b = hallStorey(parts, w * 0.66, w * 0.52, a.eaves + w * 0.06, Math.max(1, Math.ceil(storeys / 2)), w * 0.24, w * 0.12);
    return withBeacon(recipeOf(parts, b.top + 0.05, TILES.green), traits);
  }
  // Complex: a tiered pagoda; very complex ones are taller, octagonal and glazed in gold.
  const grand = cx > 0.75;
  const tiers = Math.max(3, Math.min(13, Math.round(h / (STOREY * 1.45))));
  platform(parts, grand ? chamfer(w, w, w * 0.29) : rect(w, w), 0, 0.06);
  let y = 0.06;
  let tw = w * 0.72;
  const shrink = Math.pow(0.55, 1 / tiers);
  for (let i = 0; i < tiers; i++) {
    const pts = grand ? chamfer(tw, tw, tw * 0.29) : rect(tw, tw);
    parts.push({ geometry: walls(pts, y, STOREY, 'hall'), mat: 'real' });
    y += STOREY;
    roof(parts, tw * 1.04, tw * 1.04, y, tw * 0.14, tw * 0.2, 8);
    // Lanterns on the lowest eaves only (strings of them up every tier looked like fairy lights).
    if (i === 0) lanterns(parts, tw * 1.04 + tw * 0.2, tw * 1.04 + tw * 0.2, y);
    y += tw * 0.07;
    tw *= shrink;
  }
  roof(parts, tw * 1.04, tw * 1.04, y, tw * 0.45, tw * 0.2);
  const top = finial(parts, y + tw * 0.4, Math.max(0.06, w * 0.12));
  return withBeacon(recipeOf(parts, top, grand ? TILES.gold : TILES.grey), traits);
}
