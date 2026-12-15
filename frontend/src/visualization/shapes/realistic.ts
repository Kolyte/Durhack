import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FileInfo } from '../../model/repoModel';
import type { ThemeId } from '../../cosmetics/catalog';
import { withBeacon, type BuildingTraits, type Part, type ShapeRecipe } from './geometry';

/**
 * Code City's classic skyline with realistic buildings: photographed facades (CC0 textures from
 * ambientCG, in public/textures/facades) on real architecture: podiums, setbacks, cornices,
 * chamfered glass towers with fins, Art Deco crowns, water tanks and rooftop plant.
 *
 * The rules are unchanged: height = lines of code (one floor is FLOOR_H), architecture = complexity,
 * a rooftop beacon = async code. Windows are lit in a pattern of their own per building, tinted with
 * the overlay colour, and they all light up when the file's note plays.
 */

export type FacadeId = 'brick' | 'office' | 'stone' | 'glass' | 'hall' | 'basalt' | 'cyber';

/** Height of one floor in world units. */
export const FLOOR_H = 0.11;

/**
 * Window grid of each texture (columns × rows per tile) and the tile's world size. For the city
 * facades one window row is one floor; "hall" is a Chinese hall storey (two bays, eight lattice
 * leaves), used by the Pagoda style.
 */
const FACADES: Record<FacadeId, { cols: number; rows: number; tileW: number; tileH: number; file: string }> = {
  brick: { cols: 6, rows: 6, tileW: FLOOR_H * 6, tileH: FLOOR_H * 6, file: 'png' },
  office: { cols: 6, rows: 6, tileW: FLOOR_H * 6, tileH: FLOOR_H * 6, file: 'png' },
  stone: { cols: 6, rows: 6, tileW: FLOOR_H * 6, tileH: FLOOR_H * 6, file: 'png' },
  glass: { cols: 8, rows: 12, tileW: FLOOR_H * 12, tileH: FLOOR_H * 12, file: 'png' },
  hall: { cols: 8, rows: 1, tileW: 0.32, tileH: 0.16, file: 'png' },
  // Themed maps: Volcanic (charcoal basalt, lava-lit windows) and Cyberpunk (dark glass, neon strips).
  basalt: { cols: 6, rows: 6, tileW: FLOOR_H * 6, tileH: FLOOR_H * 6, file: 'png' },
  cyber: { cols: 8, rows: 8, tileW: FLOOR_H * 8, tileH: FLOOR_H * 8, file: 'png' },
};

interface FacadeTextures {
  map: THREE.Texture;
  normal: THREE.Texture;
  windows: THREE.Texture;
}
const cache = new Map<FacadeId, FacadeTextures>();
let anisotropy = 1;

/** Max anisotropic filtering, set once the renderer exists (sharper facades at grazing angles). */
export function setFacadeAnisotropy(a: number) {
  anisotropy = a;
  for (const t of cache.values()) for (const tex of [t.map, t.normal, t.windows]) tex.anisotropy = a;
}

/** The textures of a facade. Returned at once; the images fill in when they've loaded. */
export function facadeTextures(id: FacadeId): FacadeTextures {
  let t = cache.get(id);
  if (!t) {
    const loader = new THREE.TextureLoader();
    const load = (name: string, srgb: boolean) => {
      const tex = loader.load(`${import.meta.env.BASE_URL}textures/facades/${id}-${name}`);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = anisotropy;
      return tex;
    };
    t = { map: load('color.jpg', true), normal: load('normal.jpg', false), windows: load('windows.png', false) };
    cache.set(id, t);
  }
  return t;
}

// Start downloading the classic skyline's facades as soon as the 3D view loads (about 450 KB), so the
// buildings don't appear blank while their textures arrive.
for (const id of ['brick', 'office', 'stone', 'glass'] as const) facadeTextures(id);

export interface RealUniforms {
  uLit: { value: number };
  uSeed: { value: number };
  uFlash: { value: number };
  uGrid: { value: THREE.Vector2 };
  /** How much the facade lights itself (floodlights), 0–1. */
  uSelf: { value: number };
}

/**
 * Material for realistic facades. The emissive map is the facade's window mask; a shader hash picks
 * which windows are lit (per building and per window). One compiled shader for every file.
 */
export function createRealMaterial(seed: number, clip: THREE.Plane): THREE.MeshStandardMaterial & { userData: { uniforms: RealUniforms } } {
  const uniforms: RealUniforms = { uLit: { value: 0.6 }, uSeed: { value: seed }, uFlash: { value: 0 }, uGrid: { value: new THREE.Vector2(6, 6) }, uSelf: { value: 0.32 } };
  const t = facadeTextures('office');
  const m = new THREE.MeshStandardMaterial({
    map: t.map,
    normalMap: t.normal,
    emissiveMap: t.windows,
    roughness: 0.62,
    metalness: 0.15,
    toneMapped: false,
    clippingPlanes: [clip],
  });
  m.userData.uniforms = uniforms;
  m.customProgramCacheKey = () => 'sonyx-real-facade-1';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLit;\nuniform float uSeed;\nuniform float uFlash;\nuniform vec2 uGrid;\nuniform float uSelf;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Which windows are lit tonight: one random value per window, per building.
        vec2 winCell = floor(vEmissiveMapUv * uGrid);
        float winHash = fract(sin(dot(winCell, vec2(12.9898, 78.233)) + uSeed) * 43758.5453);
        float winLevel = 0.55 + 0.45 * fract(winHash * 7.13);
        totalEmissiveRadiance *= mix(min(1.0, 0.03 + uFlash), winLevel, step(winHash, uLit));
        // Floodlit facade: a little of the wall's own colour, so the architecture reads at night.
        totalEmissiveRadiance += diffuseColor.rgb * uSelf;`,
      );
  };
  return m as THREE.MeshStandardMaterial & { userData: { uniforms: RealUniforms } };
}

/** Points the facade material at a building's textures (same shader, so no recompile). */
export function applyFacade(m: THREE.MeshStandardMaterial & { userData: { uniforms: RealUniforms } }, id: FacadeId) {
  const t = facadeTextures(id);
  if (m.map === t.map) return;
  m.map = t.map;
  m.normalMap = t.normal;
  m.emissiveMap = t.windows;
  m.userData.uniforms.uGrid.value.set(FACADES[id].cols, FACADES[id].rows);
}

// ---------- Footprints (points in x/z, counter-clockwise seen from above) ----------
export type Pt = [number, number];
export const rect = (w: number, d: number): Pt[] => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
/** Rectangle with cut corners (glass towers, Art Deco crowns). */
export const chamfer = (w: number, d: number, c: number): Pt[] => [
  [-w / 2 + c, -d / 2], [w / 2 - c, -d / 2], [w / 2, -d / 2 + c], [w / 2, d / 2 - c],
  [w / 2 - c, d / 2], [-w / 2 + c, d / 2], [-w / 2, d / 2 - c], [-w / 2, -d / 2 + c],
];
/** L-shaped block (one corner cut away). */
const lshape = (w: number, d: number, cut: number): Pt[] => [
  [-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2 - cut], [w / 2 - cut, d / 2 - cut], [w / 2 - cut, d / 2], [-w / 2, d / 2],
];
const grow = (pts: Pt[], by: number): Pt[] => {
  // Only for convex-ish outlines centred on the origin: push each point outwards.
  return pts.map(([x, z]) => [x + Math.sign(x) * by, z + Math.sign(z) * by]);
};

/**
 * Walls of a prism over a footprint, from y0 up h, textured so windows line up across corners and
 * between stacked sections (UVs are in world units / tile).
 */
export function walls(pts: Pt[], y0: number, h: number, facade: FacadeId): THREE.BufferGeometry {
  const { tileW, tileH } = FACADES[facade];
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length];
    area += x0 * z1 - x1 * z0;
  }
  const ccw = area > 0;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  let run = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length];
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    let nx = dz / len, nz = -dx / len;
    if (!ccw) { nx = -nx; nz = -nz; }
    // Each wall starts on a whole window so corners look built, not cut.
    const u0 = Math.round((run / tileW) * FACADES[facade].cols) / FACADES[facade].cols;
    const u1 = u0 + len / tileW;
    const v0 = y0 / tileH, v1 = (y0 + h) / tileH;
    const b = pos.length / 3;
    pos.push(x0, y0, z0, x1, y0, z1, x1, y0 + h, z1, x0, y0 + h, z0);
    for (let k = 0; k < 4; k++) nor.push(nx, 0, nz);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    if (ccw) idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    else idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    run += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** A flat slab over a footprint (roofs, ledges, cornices): untextured "roof" material. */
export function slab(pts: Pt[], y: number, thickness: number): Part {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.deleteAttribute('uv');
  return { geometry: g, mat: 'roof', position: [0, y, 0] };
}

const roofBox = (w: number, h: number, d: number, x: number, y: number, z: number): Part => ({
  geometry: new THREE.BoxGeometry(w, h, d).deleteAttribute('uv'),
  mat: 'roof',
  position: [x, y + h / 2, z],
});

/** A wooden water tank on legs, as on New York roofs. */
function waterTank(x: number, y: number, z: number, s: number): Part[] {
  const legs = s * 0.5;
  return [
    { geometry: new THREE.CylinderGeometry(s * 0.42, s * 0.42, legs, 6, 1, true).deleteAttribute('uv'), mat: 'roof', position: [x, y + legs / 2, z] },
    { geometry: new THREE.CylinderGeometry(s * 0.5, s * 0.5, s * 0.8, 12).deleteAttribute('uv'), mat: 'roof', position: [x, y + legs + s * 0.4, z] },
    { geometry: new THREE.ConeGeometry(s * 0.55, s * 0.35, 12).deleteAttribute('uv'), mat: 'roof', position: [x, y + legs + s * 0.8 + s * 0.17, z] },
  ];
}

/** Rooftop air-conditioning / plant: a few boxes. */
function plant(w: number, y: number, seed: number): Part[] {
  const parts: Part[] = [];
  const n = 2 + (seed % 3);
  for (let i = 0; i < n; i++) {
    const a = (seed * 0.37 + i * 2.1) % (Math.PI * 2);
    const r = w * 0.22;
    parts.push(roofBox(w * 0.16, w * 0.08, w * 0.12, Math.cos(a) * r, y, Math.sin(a) * r));
  }
  return parts;
}

/** Neon edge around a setback (keeps the city's glow): a thin open frame, so the roof shows. */
function band(w: number, d: number, y: number): Part {
  const t = 0.012;
  const W = w * 1.05, D = d * 1.05;
  const geos = [
    new THREE.BoxGeometry(W, t, t).translate(0, 0, D / 2),
    new THREE.BoxGeometry(W, t, t).translate(0, 0, -D / 2),
    new THREE.BoxGeometry(t, t, D).translate(W / 2, 0, 0),
    new THREE.BoxGeometry(t, t, D).translate(-W / 2, 0, 0),
  ];
  const g = mergeGeometries(geos)!;
  geos.forEach((x) => x.dispose());
  return { geometry: g, mat: 'accent', position: [0, y, 0] };
}

interface Section {
  pts: Pt[];
  w: number;
  d: number;
  h: number;
}

/** Stacks sections; each gets a cornice ledge and a neon band. Heights snap to whole floors. */
/** The facade actually used: a themed map swaps every facade for its own (see realisticCity). */
let themed: (f: FacadeId) => FacadeId = (f) => f;

function tower(facade: FacadeId, sections: Section[], parts: Part[], ledges = true): number {
  facade = themed(facade);
  let y = 0;
  for (const s of sections) {
    const h = Math.max(FLOOR_H, Math.round(s.h / FLOOR_H) * FLOOR_H);
    parts.push({ geometry: walls(s.pts, y, h, facade), mat: 'real' });
    y += h;
    if (ledges) {
      parts.push(slab(grow(s.pts, 0.018), y, 0.025));
      parts.push(band(s.w, s.d, y + 0.012));
    } else parts.push(slab(s.pts, y, 0.01));
  }
  return y + (ledges ? 0.025 : 0.01);
}

const seedOf = (h: number, w: number) => Math.floor((h * 977 + w * 613) * 1000) % 997;

/** Realistic classic-skyline buildings. Modules keep their landmark tower (null). */
export function realisticCity(kind: FileInfo['kind'], h: number, w: number, traits: BuildingTraits, theme?: ThemeId): ShapeRecipe | null {
  themed = theme === 'volcanic' ? () => 'basalt' : theme === 'cyberpunk' ? () => 'cyber' : (f) => f;
  const r = realisticInner(kind, h, w, traits, theme);
  themed = (f) => f;
  return r;
}

function realisticInner(kind: FileInfo['kind'], h: number, w: number, traits: BuildingTraits, theme?: ThemeId): ShapeRecipe | null {
  const seed = seedOf(h, w);
  const parts: Part[] = [];
  const recipe = (facade: FacadeId, anchorY: number): ShapeRecipe => {
    if (theme === 'volcanic') volcanicExtras(parts, w, seed);
    return { anchorY, parts, facade: themed(facade), floorH: FLOOR_H, trim: theme === 'volcanic' ? '#2a211d' : undefined };
  };
  if (theme === 'cyberpunk' && (kind === 'source' || kind === 'module')) return withBeacon(cyberTower(h, w, traits.complexity, seed, kind === 'module'), traits);
  switch (kind) {
    case 'module': {
      // Landmark: a round glass tower on a stone drum, with a crown, a glass dome, a spire and a
      // slowly turning halo.
      const r = w * 0.46;
      const circle = (rad: number, n = 24): Pt[] => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * rad, -Math.sin((i / n) * Math.PI * 2) * rad] as Pt);
      const towerH = Math.max(1.2, h * 0.9);
      const top = tower('glass', [
        { pts: circle(r), w: r * 2, d: r * 2, h: towerH * 0.85 },
        { pts: circle(r * 0.8), w: r * 1.6, d: r * 1.6, h: towerH * 0.15 },
      ], parts, false);
      parts.push(
        { geometry: new THREE.TorusGeometry(r * 1.02, 0.012, 6, 48), mat: 'accent', position: [0, towerH * 0.85, 0], rotation: [Math.PI / 2, 0, 0] },
        { geometry: new THREE.SphereGeometry(r * 0.78, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat: 'accent', position: [0, top, 0] },
        { geometry: new THREE.CylinderGeometry(0.012, 0.025, 0.7, 6), mat: 'accent', position: [0, top + r * 0.78 + 0.3, 0] },
        { geometry: new THREE.TorusGeometry(r * 1.7, 0.03, 8, 48), mat: 'accent', position: [0, top + 0.1, 0], rotation: [Math.PI / 2.3, 0, 0], spin: true },
      );
      return recipe('glass', top + r * 0.78 + 0.7);
    }
    case 'config': {
      // Utility building: low brick block with vents.
      const top = tower('brick', [{ pts: rect(w * 0.75, w * 0.65), w: w * 0.75, d: w * 0.65, h: Math.max(2, Math.round(h * 4)) * FLOOR_H }], parts);
      parts.push(...plant(w * 0.75, top, seed));
      return recipe('brick', top + 0.1);
    }
    case 'test': {
      // Research lab: a wide, low glass block with a rooftop dish.
      const lw = w, ld = w * 0.75;
      const top = tower('glass', [{ pts: chamfer(lw, ld, w * 0.08), w: lw, d: ld, h: Math.max(0.33, Math.min(1.3, h * 1.6)) }], parts);
      parts.push(
        { geometry: new THREE.CylinderGeometry(0.02, 0.02, 0.22, 5), mat: 'accent', position: [w * 0.2, top + 0.11, 0] },
        { geometry: new THREE.ConeGeometry(0.17, 0.09, 12, 1, true), mat: 'accent', position: [w * 0.2, top + 0.25, 0], rotation: [Math.PI * 0.85, 0, 0] },
      );
      return withBeacon(recipe('glass', top + 0.35), traits);
    }
    case 'docs': {
      // Library: a stone hall with a colonnade and a pediment.
      const lw = w * 0.85, ld = w * 0.65;
      const top = tower('stone', [{ pts: rect(lw, ld), w: lw, d: ld, h: FLOOR_H * 3 }], parts);
      const cols = 5;
      for (let i = 0; i < cols; i++) {
        const x = -lw * 0.42 + (i * lw * 0.84) / (cols - 1);
        parts.push({ geometry: new THREE.CylinderGeometry(0.018, 0.022, top - 0.03, 8).deleteAttribute('uv'), mat: 'roof', position: [x, (top - 0.03) / 2, ld / 2 + 0.05] });
      }
      parts.push(roofBox(lw * 1.02, 0.03, 0.14, 0, top - 0.03, ld / 2 + 0.02));
      const ped = new THREE.CylinderGeometry(0.0001, lw * 0.6, 0.16, 3, 1).deleteAttribute('uv');
      ped.rotateY(Math.PI / 6);
      ped.scale(1, 1, 0.42);
      parts.push({ geometry: ped, mat: 'roof', position: [0, top + 0.08, ld * 0.25] });
      return recipe('stone', top + 0.2);
    }
    default:
      return withBeacon(source(h, w, traits.complexity, seed, parts, recipe), traits);
  }
}

function source(
  h: number,
  w: number,
  cx: number,
  seed: number,
  parts: Part[],
  recipe: (f: FacadeId, anchorY: number) => ShapeRecipe,
): ShapeRecipe {
  if (cx < 0.25) {
    // Simple: a brick walk-up (sometimes L-shaped) with a cornice and a water tank.
    const bw = w, bd = w * 0.85;
    const pts = seed % 2 ? lshape(bw, bd, bw * 0.4) : rect(bw, bd);
    const top = tower('brick', [{ pts, w: bw, d: bd, h: Math.max(0.45, h * 0.7) }], parts);
    parts.push(...waterTank(-bw * 0.18, top, -bd * 0.15, Math.min(0.2, bw * 0.3)));
    parts.push(roofBox(bw * 0.2, 0.06, bw * 0.16, bw * 0.2, top, -bd * 0.2));
    return recipe('brick', top + 0.25);
  }
  if (cx > 0.75 && h > 1.4) {
    // Very complex: an Art Deco skyscraper. Podium, shaft and setbacks in stone, a chamfered crown
    // with glowing ribs and a spire.
    const facade: FacadeId = 'stone';
    const top = tower(facade, [
      { pts: rect(w, w), w, d: w, h: h * 0.14 },
      { pts: rect(w * 0.8, w * 0.8), w: w * 0.8, d: w * 0.8, h: h * 0.5 },
      { pts: rect(w * 0.62, w * 0.62), w: w * 0.62, d: w * 0.62, h: h * 0.18 },
      { pts: chamfer(w * 0.46, w * 0.46, w * 0.1), w: w * 0.46, d: w * 0.46, h: h * 0.1 },
    ], parts);
    // Crown: three shrinking chamfered rings with neon edges.
    let y = top;
    for (let i = 0; i < 3; i++) {
      const cw = w * (0.34 - i * 0.08);
      const ch = 0.09;
      parts.push(slab(chamfer(cw, cw, cw * 0.25), y, ch));
      parts.push(band(cw, cw, y + ch));
      y += ch;
    }
    const spire = h * 0.08 + 0.5;
    parts.push({ geometry: new THREE.ConeGeometry(w * 0.05, spire, 8), mat: 'accent', position: [0, y + spire / 2, 0] });
    return recipe(facade, y + spire);
  }
  if (cx > 0.5) {
    // Complex: a glass tower with cut corners, vertical fins, a recessed crown and a helipad.
    const tw = w * 0.9;
    const c = tw * 0.16;
    const tiers = h > 2.5 ? [0.62, 0.38] : [1];
    const sections = tiers.map((f, i) => {
      const s = tw * (i ? 0.78 : 1);
      return { pts: chamfer(s, s, c * (i ? 0.78 : 1)), w: s, d: s, h: h * f };
    });
    const top = tower('glass', sections, parts);
    // Fins: thin metal ribs down the middle of each face of the lower section.
    const fh = Math.round((h * tiers[0]) / FLOOR_H) * FLOOR_H;
    for (const [x, z, sx, sz] of [[0, tw / 2, 0.012, 0.03], [0, -tw / 2, 0.012, 0.03], [tw / 2, 0, 0.03, 0.012], [-tw / 2, 0, 0.03, 0.012]] as const) {
      for (const o of [-1, 1]) {
        const ox = sx < sz ? o * tw * 0.16 : 0, oz = sx < sz ? 0 : o * tw * 0.16;
        parts.push({ geometry: new THREE.BoxGeometry(sx, fh, sz).deleteAttribute('uv'), mat: 'roof', position: [x + ox, fh / 2, z + oz] });
      }
    }
    const last = sections[sections.length - 1];
    // Helipad on top: a disc with a glowing ring.
    parts.push({ geometry: new THREE.CylinderGeometry(last.w * 0.32, last.w * 0.32, 0.02, 24).deleteAttribute('uv'), mat: 'roof', position: [0, top + 0.03, 0] });
    parts.push({ geometry: new THREE.TorusGeometry(last.w * 0.26, 0.008, 6, 32), mat: 'accent', position: [0, top + 0.045, 0], rotation: [Math.PI / 2, 0, 0] });
    parts.push({ geometry: new THREE.CylinderGeometry(0.008, 0.012, 0.45, 6), mat: 'accent', position: [last.w * 0.36, top + 0.22, last.w * 0.36] });
    return recipe('glass', top + 0.45);
  }
  // Moderate: an office block on a podium with setbacks, a plant room and an antenna.
  const facade: FacadeId = seed % 2 ? 'office' : 'stone';
  const steps = h > 2 ? [0.2, 0.55, 0.25] : [0.25, 0.75];
  const widths = [1, 0.82, 0.62];
  const top = tower(
    facade,
    steps.map((f, i) => ({ pts: rect(w * widths[i], w * widths[i] * 0.9), w: w * widths[i], d: w * widths[i] * 0.9, h: h * f })),
    parts,
  );
  const tw = w * widths[steps.length - 1];
  parts.push(roofBox(tw * 0.5, 0.1, tw * 0.4, 0, top, 0));
  parts.push(...plant(tw, top, seed));
  parts.push({ geometry: new THREE.CylinderGeometry(0.01, 0.015, 0.5, 6), mat: 'accent', position: [tw * 0.15, top + 0.35, 0] });
  return recipe(facade, top + 0.6);
}

// ---------- Themed maps ----------

/** Volcanic: a glowing magma seam round the foot of every building and two smoking vents on the roof line. */
function volcanicExtras(parts: Part[], w: number, seed: number) {
  parts.push(band(w * 1.02, w * 0.92, 0.015));
  for (let i = 0; i < 2; i++) {
    const a = seed * 0.7 + i * 2.6;
    parts.push({ geometry: new THREE.CylinderGeometry(w * 0.05, w * 0.07, 0.12, 8).deleteAttribute('uv'), mat: 'roof', position: [Math.cos(a) * w * 0.3, 0.06, Math.sin(a) * w * 0.3] });
  }
}

/**
 * Cyberpunk megatower: stacked blocks that jut out over each other, neon bands at every step,
 * vertical neon signs hanging off the facade, and an antenna mast with a turning holo ring. More
 * complex code stacks more blocks; modules are the tallest, with a crown of signs.
 */
function cyberTower(h: number, w: number, cx: number, seed: number, module: boolean): ShapeRecipe {
  const parts: Part[] = [];
  const rnd = (k: number) => {
    const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  const blocks = module ? 5 : 2 + Math.round(cx * 3);
  const total = module ? Math.max(2.2, h * 1.15) : Math.max(0.6, h);
  let y = 0;
  let topW = w;
  let topOff: [number, number] = [0, 0];
  for (let i = 0; i < blocks; i++) {
    const bw = w * (i === 0 ? 1 : 0.62 + rnd(i) * 0.38);
    const bd = bw * (0.75 + rnd(i + 9) * 0.3);
    const ox = i === 0 ? 0 : (rnd(i + 3) - 0.5) * w * 0.3;
    const oz = i === 0 ? 0 : (rnd(i + 5) - 0.5) * w * 0.3;
    const bh = Math.max(FLOOR_H, Math.round(((total / blocks) * (0.75 + rnd(i + 7) * 0.5)) / FLOOR_H) * FLOOR_H);
    parts.push({ geometry: walls(rect(bw, bd), y, bh, 'cyber').translate(ox, 0, oz), mat: 'real' });
    y += bh;
    const cap = slab(rect(bw * 1.04, bd * 1.04), y, 0.03);
    cap.geometry.translate(ox, 0, oz);
    parts.push(cap);
    const b = band(bw, bd, y + 0.015);
    b.geometry.translate(ox, 0, oz);
    parts.push(b);
    // A vertical neon sign on one face of the lower blocks.
    if (i < blocks - 1 && rnd(i + 11) > 0.25) {
      const sh = Math.min(bh * 0.8, 0.9), sw = sh * 0.22;
      const face = Math.floor(rnd(i + 13) * 4);
      const g = signPlane(sw, sh, Math.floor(rnd(i + 17) * 4));
      const along = (rnd(i + 19) - 0.5) * (face % 2 ? bd : bw) * 0.6;
      const off = (face % 2 ? bw : bd) / 2 + sw * 0.5;
      const [px, pz, ry] = face === 0 ? [along, off, 0] : face === 1 ? [off, along, Math.PI / 2] : face === 2 ? [along, -off, Math.PI] : [-off, along, -Math.PI / 2];
      parts.push({ geometry: g, mat: 'sign', position: [ox + px, y - bh / 2, oz + pz], rotation: [0, ry, 0] });
    }
    topW = bw;
    topOff = [ox, oz];
  }
  // Roof: antenna mast, a blinking tip and a turning holo ring.
  const mast = 0.4 + cx * 0.6 + (module ? 0.5 : 0);
  parts.push({ geometry: new THREE.CylinderGeometry(0.01, 0.02, mast, 6), mat: 'accent', position: [topOff[0], y + mast / 2, topOff[1]] });
  parts.push({ geometry: new THREE.TorusGeometry(topW * 0.42, 0.012, 6, 40), mat: 'accent', position: [topOff[0], y + 0.12, topOff[1]], rotation: [Math.PI / 2, 0, 0], spin: true });
  if (module) {
    for (let k = 0; k < 4; k++) {
      const g = signPlane(topW * 0.5, 0.18, k);
      parts.push({ geometry: g.rotateZ(Math.PI / 2), mat: 'sign', position: [topOff[0] + Math.sin((k * Math.PI) / 2) * topW * 0.53, y + 0.1, topOff[1] + Math.cos((k * Math.PI) / 2) * topW * 0.53], rotation: [0, (k * Math.PI) / 2, 0] });
    }
  }
  return { anchorY: y + mast, parts, facade: 'cyber', floorH: FLOOR_H, trim: '#151826' };
}

/** A sign panel showing one of the four signs in the sign atlas (see FileShape's sign material). */
function signPlane(w: number, h: number, variant: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, (variant + uv.getX(i)) / 4);
  return g;
}
