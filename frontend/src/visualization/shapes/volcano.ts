import * as THREE from 'three';
import type { FileInfo } from '../../model/repoModel';
import { withBeacon, type BuildingTraits, type Part, type ShapeRecipe } from './geometry';

/**
 * The Volcanic map: every file is a volcano instead of a building. Height grows with lines of code (up to about three times the width, so it stays volcano-shaped),
 * and complexity is how active it is: more lava rivers running down the slopes and a bigger glow
 * over the crater. The crust's glowing cracks take the overlay colour; the lava keeps its own.
 *
 * - source: a stratovolcano (steep, concave cone)
 * - module: the biggest, with a wide caldera and a slowly turning ring of ash light
 * - test: a cinder cone (short and wide)
 * - docs: a lava dome (rounded)
 * - config: a fumarole (a low mound with a small vent)
 */

/** Ruggedness at an angle and height: layered waves, so slopes have ridges and gullies. */
const rough = (a: number, y: number, k: number) =>
  Math.sin(a * 7 + k) * 0.5 + Math.sin(a * 13 + y * 9 + k * 2) * 0.3 + Math.sin(a * 23 + y * 21 + k * 3) * 0.2;

interface Profile {
  H: number;
  R: number;
  rc: number;
  /** Slope curve: < 1 is concave (steep top), > 1 is a rounded dome. */
  curve: number;
  k: number;
}

/** Radius of the slope at height fraction t (0 at the foot, 1 at the rim), before ruggedness. */
const slopeR = (p: Profile, t: number) =>
  p.curve > 1 ? p.rc + (p.R - p.rc) * Math.sqrt(1 - Math.pow(t, p.curve)) : p.R - (p.R - p.rc) * Math.pow(t, p.curve);

function cone(p: Profile): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) pts.push(new THREE.Vector2(slopeR(p, i / 16), (p.H * i) / 16));
  // Crater: a lip, then the bowl down to the lava lake.
  pts.push(new THREE.Vector2(p.rc * 0.85, p.H * 0.99), new THREE.Vector2(p.rc * 0.76, p.H * 0.935), new THREE.Vector2(0.001, p.H * 0.92));
  const g = new THREE.LatheGeometry(pts, 40);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const f = 1 + rough(a, y / p.H, p.k) * 0.08 * (1 - (y / p.H) * 0.6);
    pos.setXYZ(i, x * f, y, z * f);
  }
  // Crust texture: a few tiles round, one up the slope.
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * Math.max(1, p.H / (p.R * 2)));
  g.computeVertexNormals();
  return g;
}

/** A lava river from the rim down to the foot: a ribbon lying just above the slope. */
function river(p: Profile, az: number, length: number, seed: number): THREE.BufferGeometry {
  const steps = 18;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = (i / steps) * length; // 0 at the rim
    const t = 1 - s;
    const a = az + Math.sin(s * 6 + seed) * 0.16 * s;
    const y = p.H * t;
    const r = slopeR(p, t) * (1 + rough(a, t, p.k) * 0.08 * (1 - t * 0.6)) + 0.012;
    const w = p.rc * 0.32 + p.R * 0.12 * s;
    const tx = -Math.sin(a), tz = Math.cos(a);
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    pos.push(cx - tx * w, y, cz - tz * w, cx + tx * w, y, cz + tz * w);
    uv.push(0, s * 3, 1, s * 3);
    if (i < steps) {
      const b = i * 2;
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function volcanoShape(kind: FileInfo['kind'], h: number, w: number, traits: BuildingTraits): ShapeRecipe {
  const cx = traits.complexity;
  const k = ((h * 977 + w * 613) % 97) / 9;
  const base = w * 0.56;
  const p: Profile =
    kind === 'module'
      ? { H: Math.max(1, Math.min(h * 0.6, base * 3.4)), R: base * 1.1, rc: base * 0.4, curve: 0.45, k }
      : kind === 'test'
        ? { H: Math.max(0.25, h * 0.45), R: base, rc: base * 0.4, curve: 0.9, k }
        : kind === 'docs'
          ? { H: Math.max(0.25, h * 0.5), R: base, rc: base * 0.2, curve: 2.2, k }
          : kind === 'config'
            ? { H: Math.max(0.15, h * 0.3), R: base * 0.9, rc: base * 0.18, curve: 1.4, k }
            : { H: Math.max(0.3, Math.min(h * 0.6, base * 3)), R: base, rc: base * 0.24, curve: 0.42, k };

  const parts: Part[] = [{ geometry: cone(p), mat: 'crust' }];
  // Lava lake in the crater.
  parts.push({ geometry: new THREE.CircleGeometry(p.rc * 0.78, 20).rotateX(-Math.PI / 2), mat: 'lava', position: [0, p.H * 0.925, 0] });
  // Lava rivers: busier code, more eruptions. Some only make it part of the way down.
  const rivers = kind === 'config' ? 0 : 1 + Math.round(cx * (kind === 'module' ? 4 : 3));
  for (let i = 0; i < rivers; i++) {
    const az = k + (i / rivers) * Math.PI * 2 + Math.sin(i * 2.3 + k) * 0.4;
    parts.push({ geometry: river(p, az, i % 2 ? 0.65 + cx * 0.35 : 1, k + i), mat: 'lava' });
  }
  // Glow over the crater, bigger for hotter files (and the note's flash).
  parts.push({ geometry: new THREE.SphereGeometry(p.rc * (0.9 + cx * 1.4), 16, 10), mat: 'glow', position: [0, p.H * 1.02, 0] });
  if (kind === 'module') {
    parts.push({ geometry: new THREE.TorusGeometry(p.rc * 2.2, 0.025, 6, 48), mat: 'accent', position: [0, p.H + 0.2, 0], rotation: [Math.PI / 2.3, 0, 0], spin: true });
  }
  return withBeacon({ anchorY: p.H, parts, floorH: Math.max(0.05, p.H / 10) }, traits);
}

/** Base colour of the crust's glowing cracks (mixed with the overlay colour). */
export const LAVA = new THREE.Color('#ff5a1f');

interface VolcanoTextures {
  crust: THREE.Texture;
  normal: THREE.Texture;
  cracks: THREE.Texture;
  lava: THREE.Texture;
}
let textures: VolcanoTextures | null = null;

/** Crust, crack-glow and lava textures from ambientCG (CC0), shared by every volcano. */
export function volcanoTextures(): VolcanoTextures {
  if (textures) return textures;
  const loader = new THREE.TextureLoader();
  const load = (file: string, srgb: boolean) => {
    const t = loader.load(`${import.meta.env.BASE_URL}textures/volcano/${file}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    return t;
  };
  textures = { crust: load('crust-color.jpg', true), normal: load('crust-normal.jpg', false), cracks: load('crust-emission.jpg', true), lava: load('lava-color.jpg', true) };
  return textures;
}

/** Lava flows downhill: scroll the shared lava texture (by absolute time, so every volcano can call it). */
export function flowLava(t: number) {
  if (textures) textures.lava.offset.y = -t * 0.15;
}
