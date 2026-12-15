import * as THREE from 'three';
import { useSyncExternalStore } from 'react';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { FileInfo } from '../../model/repoModel';
import { crown, withBeacon, type BuildingTraits, type Part, type ShapeRecipe } from './geometry';

/**
 * Code City's classic skyline, built from Kenney's "Modular Buildings" kit (CC0, www.kenney.nl).
 *
 * Every building is stacked from 1 × 0.63 × 1 wall pieces, four per floor, so a file's size still
 * decides its height (more lines = more floors) and its complexity still decides the architecture.
 * The pieces live in public/models/city-kit.glb (packed from the kit, about 75 KB). Until it has
 * loaded, or if it fails to, the procedural buildings in geometry.ts are used instead.
 */

type Piece =
  | 'building-block' | 'building-window' | 'building-windows' | 'building-window-large' | 'building-window-balcony'
  | 'building-window-awnings' | 'building-windows-round' | 'building-windows-high-middle'
  | 'building-windows-high-top-square' | 'building-windows-high-top-round' | 'building-door' | 'building-door-window'
  | 'building-window-door-window' | 'roof-flat-top' | 'roof-flat-detail-a' | 'roof-flat-detail-b' | 'roof-gable'
  | 'detail-ac-a' | 'detail-ac-b';

export interface CityKit {
  pieces: Map<string, THREE.BufferGeometry>;
  /** The kit's colour palette (walls, frames, roofs). */
  map: THREE.Texture;
  /** White where the palette is window glass, black elsewhere: windows glow in the file's colour. */
  glass: THREE.Texture;
}

/** Height of one wall piece, in kit units (its width and depth are 1). */
export const FLOOR = 0.63;

let kit: CityKit | null = null;
let started = false;
const listeners = new Set<() => void>();

function load() {
  if (started) return;
  started = true;
  new GLTFLoader().load(
    `${import.meta.env.BASE_URL}models/city-kit.glb`,
    (gltf) => {
      gltf.scene.updateMatrixWorld(true);
      const pieces = new Map<string, THREE.BufferGeometry>();
      let map: THREE.Texture | null = null;
      for (const node of gltf.scene.children) {
        node.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const g = new THREE.BufferGeometry();
          // Only the attributes every piece has, so pieces always merge.
          for (const a of ['position', 'normal', 'uv']) g.setAttribute(a, mesh.geometry.getAttribute(a).clone());
          g.setIndex(mesh.geometry.index!.clone());
          g.applyMatrix4(mesh.matrixWorld);
          if (node.name.startsWith('building-') || node.name === 'roof-flat-top') cullHidden(g, node.name !== 'roof-flat-top');
          pieces.set(node.name, g);
          map ??= (mesh.material as THREE.MeshStandardMaterial).map;
        });
      }
      if (!map) return;
      kit = { pieces, map, glass: glassMask(map) };
      listeners.forEach((l) => l());
    },
    undefined,
    (err) => console.warn('Code City models failed to load; using the simple buildings.', err),
  );
}

/**
 * Drops faces that are always hidden in a building: every piece sits in a 2 × 2 floor turned so its
 * window face (+z) and its +x side face outwards, so its −x side, its back (−z) and its underside
 * touch other pieces. Tops stay: they close the building off while it's under construction.
 * About a quarter fewer triangles per building.
 */
function cullHidden(g: THREE.BufferGeometry, sides: boolean) {
  const pos = g.getAttribute('position');
  const idx = g.index!;
  const keep: number[] = [];
  const on = (a: number, b: number, c: number, axis: 'getX' | 'getY' | 'getZ', v: number) =>
    Math.abs(pos[axis](a) - v) < 1e-3 && Math.abs(pos[axis](b) - v) < 1e-3 && Math.abs(pos[axis](c) - v) < 1e-3;
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
    const hidden = on(a, b, c, 'getY', 0) || (sides && (on(a, b, c, 'getX', -0.5) || on(a, b, c, 'getZ', -0.5)));
    if (!hidden) keep.push(a, b, c);
  }
  g.setIndex(keep);
}

/** Paints a mask of the palette's blue (glass) swatches. */
function glassMask(map: THREE.Texture): THREE.Texture {
  const img = map.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const glass = px[i + 2] - px[i] > 30 && px[i + 2] > 180;
    px[i] = px[i + 1] = px[i + 2] = glass ? 255 : 0;
  }
  ctx.putImageData(data, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = map.flipY;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}

export interface FacadeUniforms {
  /** Share of windows lit, 0–1. */
  uLit: { value: number };
  /** Per-file seed, so every building has its own pattern of lit windows. */
  uSeed: { value: number };
  /** 0–1: lights the dark windows too (when the file's note plays). */
  uFlash: { value: number };
}

/**
 * Material for kit buildings: the kit's palette for walls and frames, and glass that glows in the
 * file's colour. Only some windows are lit (a different pattern per building); a note lights them all.
 * Every file's material shares one compiled shader (same cache key); only the uniforms differ.
 */
export function createFacadeMaterial(seed: number, clip?: THREE.Plane): THREE.MeshStandardMaterial & { userData: { uniforms: FacadeUniforms } } {
  const uniforms: FacadeUniforms = { uLit: { value: 0.6 }, uSeed: { value: seed }, uFlash: { value: 0 } };
  const m = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.05, toneMapped: false, clippingPlanes: clip ? [clip] : null });
  m.userData.uniforms = uniforms;
  m.customProgramCacheKey = () => 'sonyx-facade-1';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKitPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKitPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKitPos;\nuniform float uLit;\nuniform float uSeed;\nuniform float uFlash;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Roughly one cell per window: is this window lit tonight?
        float kitHash = fract(sin(dot(floor(vKitPos * 5.0), vec3(12.9898, 78.233, 37.719)) + uSeed) * 43758.5453);
        totalEmissiveRadiance *= mix(min(1.0, 0.05 + uFlash), 1.0, step(kitHash, uLit));`,
      );
  };
  return m as THREE.MeshStandardMaterial & { userData: { uniforms: FacadeUniforms } };
}

function subscribe(cb: () => void) {
  load();
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

const noSubscribe = () => () => undefined;

/**
 * The loaded kit, or null while it is loading (components re-render when it arrives). Only the shop
 * styles that use it (Future City, Kingdom) load it, so the free city doesn't download it.
 */
export function useCityKit(enabled: boolean): CityKit | null {
  return useSyncExternalStore(enabled ? subscribe : noSubscribe, () => (enabled ? kit : null), () => null);
}

// Four cells per floor, each turned so its window face looks outwards: +z, +x, −z, −x.
const CELLS: [number, number, number][] = [
  [0.5, 0.5, 0],
  [0.5, -0.5, Math.PI / 2],
  [-0.5, -0.5, Math.PI],
  [-0.5, 0.5, -Math.PI / 2],
];

interface Tier {
  /** Width of the tier (two cells). */
  w: number;
  /** Wall height the tier should reach (rounded to whole floors). */
  h: number;
  /** Wall piece for floor `f` of the tier, cell `c` (0 faces the street). */
  wall: (f: number, c: number, floors: number) => Piece;
}

/** Stacks tiers of floors (each narrower one on top of the last) and caps them with a flat roof. */
function stack(k: CityKit, tiers: Tier[], roofDetail: Piece | null): { parts: Part[]; top: number; topW: number } {
  const parts: Part[] = [];
  let y = 0;
  let topW = tiers[0].w;
  tiers.forEach((t, ti) => {
    const c = t.w / 2;
    y = kitFloors(k, parts, t.w, t.h, y, t.wall);
    // Flat roof slab over the tier (it overhangs a little, like a cornice), ringed by a glowing band
    // that sits inside the slab's edge so the roof itself stays visible.
    CELLS.forEach(([x, z, rot]) => parts.push(piece(k, 'roof-flat-top', x * c, y, z * c, rot, c)));
    parts.push(crown(t.w * 1.12, t.w * 1.12, y + 0.08 * c));
    if (ti === tiers.length - 1) {
      y += 0.21 * c;
      topW = t.w;
    }
  });
  if (roofDetail) parts.push(piece(k, roofDetail, topW * 0.18, y, -topW * 0.18, 0, topW * (roofDetail.startsWith('detail-') ? 0.9 : 0.5)));
  return { parts, top: y, topW };
}

/**
 * Adds whole floors (2 × 2 kit pieces, `w` wide) from height `y` until they reach about `h` more,
 * each floor turned `twist` radians further than the one below. Returns the height reached.
 * Used by the shop styles too.
 */
export function kitFloors(
  k: CityKit,
  parts: Part[],
  w: number,
  h: number,
  y: number,
  wall: (f: number, c: number, floors: number) => Piece,
  twist = 0,
): number {
  const c = w / 2;
  const floors = Math.max(1, Math.round(h / (FLOOR * c)));
  for (let f = 0; f < floors; f++) {
    const a = f * twist;
    const cos = Math.cos(a), sin = Math.sin(a);
    CELLS.forEach(([x, z, rot], ci) =>
      parts.push(piece(k, wall(f, ci, floors), (x * cos + z * sin) * c, y, (z * cos - x * sin) * c, rot + a, c)),
    );
    y += FLOOR * c;
  }
  return y;
}

export type { Piece as KitPiece };

export function piece(k: CityKit, name: Piece, x: number, y: number, z: number, rotY: number, s: number): Part {
  return { geometry: k.pieces.get(name)!, mat: 'facade', shared: true, position: [x, y, z], rotation: [0, rotY, 0], scale: [s, s, s] };
}

/** Classic-skyline buildings from the kit (modules keep their round landmark tower). */
export function kenneyCity(k: CityKit, kind: FileInfo['kind'], h: number, w: number, traits: BuildingTraits): ShapeRecipe | null {
  const door = (f: number, c: number, p: Piece): Piece => (f === 0 && c === 0 ? 'building-door' : p);
  switch (kind) {
    case 'module':
      return null;
    case 'config': {
      // Utility house: a plain block with air-conditioning units on the roof.
      const { parts, top } = stack(k, [{ w: w * 0.85, h: Math.max(0.45, h * 0.55), wall: (f, c) => door(f, c, 'building-block') }], 'detail-ac-b');
      return { anchorY: top + 0.2, parts };
    }
    case 'test': {
      // Research lab: wide glass floors, with the rooftop dish on a mast.
      const { parts, top } = stack(k, [{ w, h: Math.max(0.55, Math.min(1.6, h * 2)), wall: (f, c) => door(f, c, 'building-window-large') }], null);
      parts.push(
        { geometry: new THREE.CylinderGeometry(0.02, 0.02, 0.22, 5), mat: 'accent', position: [w * 0.2, top + 0.11, 0] },
        { geometry: new THREE.ConeGeometry(0.17, 0.09, 12, 1, true), mat: 'accent', position: [w * 0.2, top + 0.25, 0], rotation: [Math.PI * 0.85, 0, 0] },
      );
      return withBeacon({ anchorY: top + 0.35, parts }, traits);
    }
    case 'docs': {
      // Library: arched windows under a gable roof.
      const bw = w * 0.8;
      const c = bw / 2;
      const parts: Part[] = [];
      CELLS.forEach(([x, z, rot], ci) =>
        parts.push(piece(k, ci === 0 ? 'building-window-door-window' : 'building-windows-round', x * c, 0, z * c, rot, c)),
      );
      const y = FLOOR * c;
      parts.push(piece(k, 'roof-gable', 0, y, 0, 0, bw));
      parts.push(crown(bw * 1.08, bw * 1.08, y));
      return { anchorY: y + 0.52 * bw, parts };
    }
    default:
      return withBeacon(sourceBuilding(k, h, w, traits.complexity), traits);
  }
}

/** Source files: the more complex the code, the more elaborate the building. */
function sourceBuilding(k: CityKit, h: number, w: number, cx: number): ShapeRecipe {
  if (cx < 0.25) {
    // Simple: a low-rise block with single windows and a rooftop unit.
    const { parts, top } = stack(k, [{ w, h: Math.max(0.5, h * 0.7), wall: (f, c) => (f === 0 && c === 0 ? 'building-door-window' : 'building-window') }], 'detail-ac-a');
    return { anchorY: top + 0.15, parts };
  }
  if (cx > 0.75 && h > 1.4) {
    // Very complex: a stepped tower of tall windows with a glowing spire.
    const tall = (f: number, c: number, floors: number): Piece =>
      f === 0 && c === 0 ? 'building-door' : f === floors - 1 ? 'building-windows-high-top-square' : 'building-windows-high-middle';
    const { parts, top, topW } = stack(k, [{ w, h: h * 0.55, wall: tall }, { w: w * 0.74, h: h * 0.3, wall: tall }, { w: w * 0.52, h: h * 0.15, wall: tall }], null);
    const spire = h * 0.1 + 0.7;
    parts.push({ geometry: new THREE.ConeGeometry(topW * 0.3, spire, 4), mat: 'accent', position: [0, top + spire / 2, 0], rotation: [0, Math.PI / 4, 0] });
    return { anchorY: top + spire, parts };
  }
  // Moderate → offices with balconies and setbacks; complex → glass offices, more setbacks and an antenna.
  const complex = cx > 0.5;
  const tiers = complex ? (h > 2.5 ? 3 : 2) : h > 2 ? 2 : 1;
  const split = tiers === 3 ? [0.58, 0.28, 0.14] : tiers === 2 ? [0.7, 0.3] : [1];
  const office = (f: number, c: number): Piece => {
    if (f === 0) return c === 0 ? 'building-door' : 'building-window-awnings';
    if (complex) return 'building-window-large';
    return (f + c) % 3 === 0 ? 'building-window-balcony' : 'building-windows';
  };
  let tw = w;
  const { parts, top } = stack(
    k,
    split.map((f, i) => {
      const t: Tier = { w: tw, h: h * f, wall: i === 0 ? office : (fl, c) => office(fl + 1, c) };
      tw *= 0.72;
      return t;
    }),
    complex ? null : 'roof-flat-detail-a',
  );
  let y = top;
  if (complex) {
    parts.push({ geometry: new THREE.CylinderGeometry(0.02, 0.03, 0.9, 6), mat: 'accent', position: [0, y + 0.45, 0] });
    y += 0.9;
  }
  return { anchorY: y, parts };
}
