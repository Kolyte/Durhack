import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { FileInfo } from '../../model/repoModel';
import type { ViewMode } from '../../types';
import type { FileLayout } from '../layouts';
import { livePositions, pulses, readDecay } from '../pulseBus';
import { historyGrowth, historyState } from '../../state/history';
import { complexityLevel } from '../../audio/composer';
import { bodyMapFor, getFruitTexture, getSignTexture, getWhiteTexture, mergeStatic, shapeFor } from './geometry';
import { createGlowMaterial } from './glow';
import { noRaycast } from '../worlds/random';
import type { SkinDef, StyleId } from '../../cosmetics/catalog';
import { windowTexture } from '../../cosmetics/windows';
import { createFacadeMaterial, useCityKit } from './kenney';
import { applyFacade, createRealMaterial } from './realistic';
import { chineseTextures } from './chinese';
import { planetTexture, ringTexture } from './planets';
import { flowLava, LAVA, volcanoTextures } from './volcano';

interface Props {
  file: FileInfo;
  layout: FileLayout;
  mode: ViewMode;
  color: THREE.Color;
  /** 0–1 value of the active metric overlay: drives glow. */
  metric: number;
  /** "dim" when another file is selected and this one is unrelated. */
  emphasis: 'normal' | 'selected' | 'related' | 'dim';
  onSelect: (id: string) => void;
  onHover: (id: string | null, x: number, y: number) => void;
  /** Code City look from the shop. */
  skin: SkinDef;
  style: StyleId;
}

const DARK = new THREE.Color('#0b1226');
/** Clipping-plane height that cuts nothing. */
const NO_CLIP = 1e6;
/** Warm interior light of realistic windows (mixed with the overlay colour). */
const WARM = new THREE.Color('#ffd08a');
/** Default colour of plain roof/trim parts (concrete). */
const ROOF_GREY = '#59606e';
const WHITE = new THREE.Color(1, 1, 1);
/** Height of one floor of a kit building, per unit of footprint (kit floors are 0.63 × half the width). */
const BUILD_FLOOR = 0.315;
/** At most how much brighter than the plain walls the kit's palette is shown, so its detail reads at night. */
const FACADE_LIFT = 4.5;
// Explicit defaults: React Three Fiber keeps a previous value when a prop disappears, so a part that
// had a rotation/offset/scale in one view must be reset explicitly in the next.
const ORIGIN: [number, number, number] = [0, 0, 0];
const UNIT: [number, number, number] = [1, 1, 1];
const tmpColor = new THREE.Color();
/** A stable number from a file path (FNV-1a), so each building keeps its own lit windows. */
const seedOf = (id: string) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296 * 100;
};
const tmpVec = new THREE.Vector3();

/** One file. Its geometry depends on its role (source, module, config, test, docs) and the view mode. */
export const FileShape = memo(function FileShape({ file, layout, mode, color, metric, emphasis, onSelect, onHover, skin, style }: Props) {
  const outer = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const spinners = useRef(new Set<THREE.Mesh>());
  const [hovered, setHovered] = useState(false);
  const pos = useRef(new THREE.Vector3(...layout.pos));
  const appear = useRef(0);
  const growth = useRef(1);
  const lastMode = useRef(mode);
  const phase = useMemo(() => (file.id.length * 13.7) % (Math.PI * 2), [file.id]);

  const h = layout.height;
  const s = layout.size;
  const footprint = layout.footprint;
  // Building style follows complexity (bucketed so it doesn't rebuild on tiny changes) and concurrency.
  const cxBucket = Math.round(complexityLevel(file.complexity) * 8) / 8;
  const concurrent = file.concurrency > 0;
  const kit = useCityKit(mode === 'city' && (style === 'style.future' || style === 'style.kingdom'));
  const recipe = useMemo(
    () => mergeStatic(shapeFor(file.kind, mode, h, s, footprint, { complexity: cxBucket, concurrent }, style, kit, skin.theme)),
    [file.kind, mode, h, s, footprint, cxBucket, concurrent, style, kit, skin.theme],
  );
  useEffect(() => () => recipe.parts.forEach((p) => p.geometry.dispose()), [recipe]);

  // Two materials per file (a body and a solid accent glow), created once and kept for the file's
  // whole life. Views only swap the emissive texture and surface values: the shader features stay
  // identical, so three.js never has to recompile shaders when you switch views (that was the main
  // cause of freezes and audio stutter).
  // Construction: in Code City a building is revealed floor by floor (on arrival, and again when it
  // grows). A clipping plane per file cuts it at the current floor; when done it moves far away.
  // Every material always has the plane, so starting or finishing never recompiles a shader.
  const clip = useMemo(() => new THREE.Plane(new THREE.Vector3(0, -1, 0), NO_CLIP), []);
  const built = useRef(0);
  const materials = useMemo(
    () => ({
      body: new THREE.MeshStandardMaterial({ emissiveMap: getWhiteTexture(), toneMapped: false, clippingPlanes: [clip] }),
      accent: new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.2, toneMapped: false, clippingPlanes: [clip] }),
      glow: createGlowMaterial(),
      // Model-kit buildings: the kit's palette for walls and frames, the glass glows like the windows above.
      facade: createFacadeMaterial(seedOf(file.id), clip),
      // Realistic buildings: photographed facade (its textures follow the recipe) and concrete roofs.
      real: createRealMaterial(seedOf(file.id), clip),
      roof: new THREE.MeshStandardMaterial({ color: ROOF_GREY, roughness: 0.9, metalness: 0.05, clippingPlanes: [clip] }),
      // Chinese buildings: glazed roof tiles (tinted per building) and white stone terraces.
      // Their textures are attached when a Chinese building first appears (see below), so the free
      // city never downloads them.
      tile: new THREE.MeshStandardMaterial({
        // Glazed tiles catch a little light at night, so the roofs read against the sky.
        emissiveIntensity: 0.22,
        roughness: 0.45,
        metalness: 0.1,
        side: THREE.DoubleSide,
        clippingPlanes: [clip],
      }),
      // Galaxy: a real planet surface (texture set per recipe), lit softly by the overlay colour, and
      // Saturn-style ring bands.
      planet: new THREE.MeshStandardMaterial({
        map: planetTexture('moon'),
        emissiveMap: planetTexture('moon'),
        roughness: 0.9,
        metalness: 0,
        toneMapped: false,
        clippingPlanes: [clip],
      }),
      ring: new THREE.MeshBasicMaterial({
        map: ringTexture(),
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
        clippingPlanes: [clip],
      }),
      // Cyberpunk: neon signs (a shared atlas of four signs), glowing in the overlay colour.
      sign: new THREE.MeshBasicMaterial({ map: getSignTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, clippingPlanes: [clip] }),
      // Code Tree: a glossy fruit skin in the overlay colour.
      fruit: new THREE.MeshStandardMaterial({ map: getFruitTexture(), roughness: 0.32, metalness: 0, toneMapped: false, clippingPlanes: [clip] }),
      stone: new THREE.MeshStandardMaterial({
        roughness: 0.85,
        clippingPlanes: [clip],
      }),
      // Volcanic: cracked crust whose cracks glow in the overlay colour, and flowing lava (shared
      // textures, loaded the first time a volcano appears).
      crust: new THREE.MeshStandardMaterial({ roughness: 0.95, toneMapped: false, clippingPlanes: [clip] }),
      lava: new THREE.MeshBasicMaterial({ toneMapped: false, side: THREE.DoubleSide, clippingPlanes: [clip] }),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once per file (the seed only picks lit windows)
    [],
  );
  useEffect(() => {
    if (recipe.facade) applyFacade(materials.real, recipe.facade);
    materials.roof.color.set(recipe.trim ?? ROOF_GREY);
    if (!materials.crust.map && recipe.parts.some((p) => p.mat === 'crust')) {
      const v = volcanoTextures();
      Object.assign(materials.crust, { map: v.crust, normalMap: v.normal, emissiveMap: v.cracks, needsUpdate: true });
      Object.assign(materials.lava, { map: v.lava, needsUpdate: true });
    }
    if (recipe.planet) {
      const t = planetTexture(recipe.planet);
      materials.planet.map = t;
      materials.planet.emissiveMap = t;
    }
    if (recipe.tile) {
      const t = chineseTextures();
      if (!materials.tile.map) {
        Object.assign(materials.tile, { map: t.tiles.map, normalMap: t.tiles.normal, emissiveMap: t.tiles.map, needsUpdate: true });
        Object.assign(materials.stone, { map: t.stone.map, normalMap: t.stone.normal, needsUpdate: true });
      }
      materials.tile.color.set(recipe.tile);
      materials.tile.emissive.set(recipe.tile);
    }
  }, [recipe, materials]);
  useEffect(() => {
    if (!kit) return;
    materials.facade.map = kit.map;
    materials.facade.emissiveMap = kit.glass;
    materials.facade.needsUpdate = true;
  }, [kit, materials]);
  useEffect(() => {
    const { body } = materials;
    body.emissiveMap = mode === 'city' ? windowTexture(skin.windows) : (bodyMapFor(file.kind, mode, cxBucket) ?? getWhiteTexture());
    body.roughness = mode === 'city' ? skin.roughness : mode === 'galaxy' ? 0.75 : 0.45;
    body.metalness = mode === 'city' ? skin.metalness : mode === 'galaxy' ? 0.05 : 0.2;
  }, [materials, mode, file.kind, cxBucket, skin]);
  const wall = useMemo(() => (skin.wall ? new THREE.Color(skin.wall) : null), [skin]);
  const matRef = useRef(materials);
  useEffect(() => {
    matRef.current = materials;
    return () => {
      materials.body.dispose();
      materials.accent.dispose();
      materials.glow.dispose();
      materials.facade.dispose();
      materials.real.dispose();
      materials.roof.dispose();
      materials.tile.dispose();
      materials.stone.dispose();
      materials.planet.dispose();
      materials.fruit.dispose();
      materials.sign.dispose();
      materials.crust.dispose();
      materials.lava.dispose();
      materials.ring.dispose();
    };
  }, [materials]);

  useFrame((state, delta) => {
    if (!outer.current || !inner.current) return;
    const t = state.clock.elapsedTime;
    let target = tmpVec.set(...layout.pos);
    if (layout.orbit) {
      // Galaxy: slow Kepler-ish orbit around the directory's star.
      const o = layout.orbit;
      const a = o.angle + t * (0.05 / Math.sqrt(o.radius));
      target = tmpVec.set(o.center[0] + Math.cos(a) * o.radius, o.center[1] + o.y, o.center[2] + Math.sin(a) * o.radius);
    } else if (mode === 'tree') {
      // Tree: leaves sway gently in a breeze.
      target.y += Math.sin(t * 0.9 + phase) * 0.05;
      target.x += Math.sin(t * 0.6 + phase * 2) * 0.04;
    }
    pos.current.lerp(target, 1 - Math.exp(-delta * 2.5));
    outer.current.position.copy(pos.current);
    let live = livePositions.get(file.id);
    if (!live) livePositions.set(file.id, (live = [0, 0, 0]));
    live[0] = pos.current.x;
    live[1] = pos.current.y + recipe.anchorY;
    live[2] = pos.current.z;

    // Grow in on first appearance / mode switch.
    if (lastMode.current !== mode) {
      lastMode.current = mode;
      appear.current = 0.2;
      built.current = 0;
    }
    appear.current = Math.min(1, appear.current + delta * 1.8);
    const city = mode === 'city';
    // In the city, buildings are constructed instead of scaled up.
    const grow = city ? 1 : 1 - Math.pow(1 - appear.current, 3);

    const pulse = readDecay(pulses.node, file.id, delta, 3);
    // Time-lapse: files grow from nothing to today's size as their history plays.
    const targetGrowth = historyState.active ? (historyGrowth.get(file.id) ?? 0) : 1;
    growth.current += (targetGrowth - growth.current) * (1 - Math.exp(-delta * 8));
    const scale = Math.max(0.0001, growth.current) * grow * (1 + pulse * (mode === 'city' ? 0.12 : 0.28) + (emphasis === 'selected' ? 0.1 : 0) + (hovered ? 0.05 : 0));
    inner.current.scale.lerp(tmpVec.set(scale, scale, scale), 1 - Math.exp(-delta * 12));

    // Construction: rise a floor at a time (about 1.5 s for any height), lit up while it's built.
    const top = recipe.anchorY;
    let building = false;
    if (city && built.current < top && !historyState.active) {
      built.current = Math.min(top, built.current + delta * Math.max(1.2, top / 1.5));
      building = built.current < top;
    } else if (!city || historyState.active) built.current = top;
    const floor = recipe.floorH ?? BUILD_FLOOR * footprint;
    clip.constant = building ? pos.current.y + (Math.floor(built.current / floor) * floor + 0.002) * inner.current.scale.y : NO_CLIP;
    for (const sp of spinners.current) sp.rotation.z += delta * (0.3 + file.concurrency * 0.08);

    const dim = emphasis === 'dim';
    const softness = file.kind === 'docs' ? 0.6 : 1;
    const baseGlow = (0.12 + metric * 0.55) * softness * (file.analyzed ? 1 : 0.35);
    const extra = (emphasis === 'selected' ? 0.9 : emphasis === 'related' ? 0.4 : 0) + (hovered ? 0.3 : 0);
    const glow = (dim ? baseGlow * 0.15 : baseGlow) + pulse * 1.6 + extra;
    const { body, accent, glow: halo, facade, real, planet, ring, fruit, sign, crust, lava } = matRef.current;

    // City façades: dark walls, windows lit in the metric colour (they flash when the note plays).
    // Elsewhere: a darker body with an emissive glow.
    if (city && wall) tmpColor.copy(wall).lerp(DARK, dim ? 0.85 : 0);
    else tmpColor.copy(color).lerp(DARK, dim ? 0.9 : city ? 0.8 : 0.45);
    body.color.copy(tmpColor);
    body.emissive.copy(color);
    body.emissiveIntensity = city ? (glow * 2.2 + 0.25) * skin.glow : glow;
    // Kit buildings show the palette's detail (frames, sills, roofs) tinted by the wall colour.
    // Dark walls are lifted more than light ones (a pale skin like Candy stays as it is).
    const lum = 0.2126 * tmpColor.r + 0.7152 * tmpColor.g + 0.0722 * tmpColor.b;
    facade.color.copy(tmpColor).multiplyScalar(Math.min(FACADE_LIFT, Math.max(1, 0.22 / Math.max(lum, 0.001))));
    facade.emissive.copy(color);
    facade.emissiveIntensity = body.emissiveIntensity * 1.3;
    // Hotter files keep more of their windows lit; a note lights every window for a moment.
    const fu = facade.userData.uniforms;
    fu.uLit.value = dim ? 0.25 : 0.35 + metric * 0.55 + extra * 0.2;
    fu.uFlash.value = Math.min(1, pulse * 1.5 + (building ? 0.6 : 0));
    // Realistic facades: true colours (a pale skin wall tints them slightly), warm lit windows
    // tinted by the overlay colour.
    real.color.setRGB(1, 1, 1);
    if (wall) real.color.lerp(wall, 0.25);
    if (dim) real.color.multiplyScalar(0.35);
    real.emissive.copy(WARM).lerp(color, 0.55);
    real.emissiveIntensity = dim ? 0.15 : (0.55 + glow * 0.9) * skin.glow;
    // Neon signs: bright, with the odd flicker.
    const flicker = Math.sin(t * 23 + phase * 7) > 0.985 ? 0.35 : 1;
    sign.color.copy(color).multiplyScalar((dim ? 0.3 : 1.6 + pulse * 1.5) * flicker);
    // Volcanoes: dark crust with cracks glowing in the overlay colour; lava flares when the note plays.
    crust.color.setRGB(1, 1, 1).multiplyScalar(dim ? 0.35 : 0.9);
    crust.emissive.copy(LAVA).lerp(color, 0.6);
    crust.emissiveIntensity = dim ? 0.1 : 0.5 + glow * 1.2;
    lava.color.setRGB(1.7, 1.15, 0.75).multiplyScalar(dim ? 0.3 : 1.25 + pulse * 1.5);
    flowLava(t);
    // Fruits: skin in the overlay colour, glowing from within when the file's note plays.
    fruit.color.copy(color).lerp(WHITE, 0.12).multiplyScalar(dim ? 0.3 : 1);
    fruit.emissive.copy(color);
    fruit.emissiveIntensity = dim ? 0.04 : 0.1 + glow * 0.7;
    // Planets: their real colours, lit by a glow tinted with the overlay colour (brighter on notes).
    planet.emissive.copy(WHITE).lerp(color, 0.55);
    planet.emissiveIntensity = dim ? 0.12 : 0.35 + glow * 0.6;
    ring.color.copy(WHITE).lerp(color, 0.35).multiplyScalar(dim ? 0.3 : 0.9 + pulse * 0.4);
    const ru = real.userData.uniforms;
    ru.uLit.value = dim ? 0.15 : 0.2 + metric * 0.45 + extra * 0.2;
    ru.uFlash.value = fu.uFlash.value;
    accent.color.copy(color).lerp(DARK, dim ? 0.8 : 0.2);
    accent.emissive.copy(color);
    accent.emissiveIntensity = dim ? 0.1 : glow * 1.2 + 0.25;
    halo.uniforms.uColor.value.copy(color);
    halo.uniforms.uIntensity.value = dim ? 0.15 : 0.55 + pulse * 1.2 + extra * 0.6;
    // (Dimming is done with colour only: toggling transparency would force a shader recompile.)
  });

  const handlers = {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      onSelect(file.id);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setHovered(true);
      document.body.style.cursor = 'pointer';
      onHover(file.id, e.nativeEvent.clientX, e.nativeEvent.clientY);
    },
    onPointerMove: (e: ThreeEvent<PointerEvent>) => onHover(file.id, e.nativeEvent.clientX, e.nativeEvent.clientY),
    onPointerOut: () => {
      setHovered(false);
      document.body.style.cursor = '';
      onHover(null, 0, 0);
    },
  };

  return (
    <group ref={outer}>
      <group ref={inner} rotation={layout.rot ?? ORIGIN} {...handlers}>
        {recipe.parts.map((p, i) => (
          <mesh
            key={`${mode}-${file.kind}-${i}`}
            ref={(m) => {
              if (!m || !p.spin) return;
              const set = spinners.current;
              set.add(m);
              return () => void set.delete(m);
            }}
            geometry={p.geometry}
            material={materials[p.mat]}
            // Decorative parts (halos, rings, moons) don't take part in hit-testing: cheaper pointer moves,
            // and a planet's atmosphere doesn't block clicks on its neighbours.
            {...(p.mat === 'glow' || p.spin ? { raycast: noRaycast } : {})}
            position={p.position ?? ORIGIN}
            rotation={p.rotation ?? ORIGIN}
            scale={p.scale ?? UNIT}
          />
        ))}
      </group>
    </group>
  );
});
