import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { pulses } from '../pulseBus';
import { mulberry32, noRaycast, reducedMotion } from './random';
import { heightOf, useThemeModels, type ThemeModel } from './themeModels';

/**
 * The Volcanic map's surroundings: three volcanoes of cracked, glowing crust ring the city, each with
 * a lava lake in its crater, lava rivers running down its slopes, a smoke plume and embers drifting
 * up. Boulders and lava trees (Quaternius, CC0) dot their feet. Textures: ambientCG (CC0).
 * No extra lights: the glow is emissive and the bloom pass does the rest.
 */

const loader = new THREE.TextureLoader();
function tex(file: string, srgb: boolean, repeat: [number, number]) {
  const t = loader.load(`${import.meta.env.BASE_URL}textures/volcano/${file}`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Radius of a volcano's slope at height fraction t (0 at the base, 1 at the rim). Concave, like a real cone. */
const slopeR = (R: number, rc: number, t: number) => R - (R - rc) * Math.pow(t, 0.62);

interface Volcano {
  x: number;
  z: number;
  H: number;
  R: number;
  rc: number;
}

function volcanoGeometry(v: Volcano, seed: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    pts.push(new THREE.Vector2(slopeR(v.R, v.rc, t), v.H * t));
  }
  // Crater: a lip, then the bowl down to the lava lake.
  pts.push(new THREE.Vector2(v.rc * 0.82, v.H * 0.97), new THREE.Vector2(v.rc * 0.7, v.H * 0.9), new THREE.Vector2(0.001, v.H * 0.89));
  const g = new THREE.LatheGeometry(pts, 64);
  // Rugged: push vertices in and out with layered waves (seeded per volcano), less near the crater.
  const p = g.getAttribute('position');
  const rnd = mulberry32(seed);
  const k = [rnd() * 6, rnd() * 6, rnd() * 6];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const n = Math.sin(a * 7 + k[0]) * 0.5 + Math.sin(a * 13 + y * 1.3 + k[1]) * 0.3 + Math.sin(a * 23 + y * 3 + k[2]) * 0.2;
    const f = 1 + n * 0.06 * (1 - y / v.H);
    p.setXYZ(i, Math.cos(a) * r * f, y, Math.sin(a) * r * f);
  }
  g.computeVertexNormals();
  return g;
}

/** A lava river from the crater rim down the slope, as a ribbon just above the surface. */
function lavaRiver(v: Volcano, az: number, seed: number): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const steps = 40;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const wig = rnd() * 10;
  for (let i = 0; i <= steps; i++) {
    const s = i / steps; // 0 at the rim, 1 at the foot
    const t = 1 - s;
    const a = az + Math.sin(s * 5 + wig) * 0.12 * s;
    const r = slopeR(v.R, v.rc, t) * 1.01 + 0.03;
    const y = v.H * t + 0.04;
    const w = v.rc * (0.18 + s * 0.35);
    const tx = -Math.sin(a), tz = Math.cos(a); // across the slope
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    pos.push(cx - tx * w, y, cz - tz * w, cx + tx * w, y, cz + tz * w);
    uv.push(0, s * 6, 1, s * 6);
    if (i < steps) {
      const b = i * 2;
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Soft round puff for smoke sprites. */
function puffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const PUFFS = 14;
const EMBERS = 320;

export function VolcanoScenery({ visible, radius }: { visible: boolean; radius: number }) {
  const models = useThemeModels(visible);
  const volcanoes = useMemo<Volcano[]>(() => {
    const d = radius * 1.75;
    return [0.5, 2.6, 4.4].map((a, i) => {
      const H = radius * (0.62 + i * 0.12);
      return { x: Math.cos(a) * d * (1 + i * 0.08), z: Math.sin(a) * d * (1 + i * 0.08), H, R: H * 1.45, rc: H * 0.2 };
    });
  }, [radius]);

  const mats = useMemo(() => {
    const crust = new THREE.MeshStandardMaterial({
      map: tex('crust-color.jpg', true, [8, 3]),
      normalMap: tex('crust-normal.jpg', false, [8, 3]),
      emissiveMap: tex('crust-emission.jpg', true, [8, 3]),
      emissive: new THREE.Color('#ff5a1f'),
      emissiveIntensity: 0.7,
      roughness: 0.95,
      toneMapped: false,
    });
    const lavaMap = tex('lava-color.jpg', true, [1, 1]);
    const lava = new THREE.MeshBasicMaterial({ map: lavaMap, color: new THREE.Color(2.2, 1.4, 0.9), toneMapped: false, side: THREE.DoubleSide });
    const smoke = new THREE.SpriteMaterial({ map: puffTexture(), color: '#2a2220', transparent: true, depthWrite: false, opacity: 0.7 });
    const ember = new THREE.PointsMaterial({ color: '#ffb347', size: 0.09, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const ground = new THREE.MeshStandardMaterial({
      map: tex('rock-color.jpg', true, [14, 14]),
      normalMap: tex('rock-normal.jpg', false, [14, 14]),
      emissiveMap: tex('crust-emission.jpg', true, [10, 10]),
      emissive: new THREE.Color('#ff4a12'),
      emissiveIntensity: 0.35,
      color: '#5a4a44',
      roughness: 1,
    });
    return { crust, lava, lavaMap, smoke, ember, ground };
  }, []);
  useEffect(
    () => () => {
      for (const m of [mats.crust, mats.lava, mats.smoke, mats.ember, mats.ground]) m.dispose();
    },
    [mats],
  );

  const geos = useMemo(
    () =>
      volcanoes.map((v, i) => ({
        cone: volcanoGeometry(v, 101 + i),
        rivers: [0, 1, 2].map((k) => lavaRiver(v, i * 1.7 + k * 2.1 + 0.4, 7 + i * 3 + k)),
        lake: new THREE.CircleGeometry(v.rc * 0.72, 32).rotateX(-Math.PI / 2).translate(0, v.H * 0.895, 0),
      })),
    [volcanoes],
  );
  useEffect(() => () => geos.forEach((g) => [g.cone, g.lake, ...g.rivers].forEach((x) => x.dispose())), [geos]);

  // Smoke plumes: sprites that rise, grow and fade, looping.
  const smoke = useRef<THREE.Group>(null);
  // Embers: points drifting up out of the craters.
  const embers = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(EMBERS * 3), 3));
    return g;
  }, []);
  const emberSeeds = useMemo(() => {
    const rnd = mulberry32(5);
    return Array.from({ length: EMBERS }, () => ({ v: Math.floor(rnd() * 3), phase: rnd(), a: rnd() * Math.PI * 2, spread: rnd() }));
  }, []);

  useFrame((state, delta) => {
    if (!visible) return;
    const t = state.clock.elapsedTime;
    const still = reducedMotion;
    if (!still) mats.lavaMap.offset.y -= delta * 0.12;
    mats.crust.emissiveIntensity = 0.65 + Math.sin(t * 0.8) * 0.1 + pulses.ground * 0.4;
    const g = smoke.current;
    if (g) {
      g.children.forEach((s, i) => {
        const v = volcanoes[Math.floor(i / PUFFS)];
        const k = ((i % PUFFS) / PUFFS + t * 0.035) % 1;
        const sp = s as THREE.Sprite;
        sp.position.set(v.x + Math.sin(i * 3.1) * v.rc * 0.3 + k * v.H * 0.25, v.H * (0.95 + k * 0.9), v.z + Math.cos(i * 1.7) * v.rc * 0.3);
        const size = v.rc * (1.5 + k * 6);
        sp.scale.set(size, size, 1);
        
      });
    }
    const p = embers.getAttribute('position') as THREE.BufferAttribute;
    emberSeeds.forEach((e, i) => {
      const v = volcanoes[e.v];
      const k = (e.phase + t * 0.08) % 1;
      const r = v.rc * 0.5 + e.spread * v.rc * 2 * k;
      p.setXYZ(i, v.x + Math.cos(e.a) * r, v.H * 0.9 + k * v.H * 0.9, v.z + Math.sin(e.a) * r);
    });
    p.needsUpdate = true;
  });

  // Boulders and lava trees scattered around the volcanoes' feet.
  const props = useMemo(() => {
    if (!models) return null;
    const rnd = mulberry32(42);
    const out: { model: ThemeModel; m: THREE.Matrix4[] }[] = [];
    const place = (model: ThemeModel, n: number, size: number) => {
      const h = heightOf(models.geometry[model]);
      const m: THREE.Matrix4[] = [];
      for (let i = 0; i < n; i++) {
        const v = volcanoes[i % volcanoes.length];
        const a = rnd() * Math.PI * 2;
        const r = v.R * (0.9 + rnd() * 0.6);
        const s = (size * (0.6 + rnd() * 0.8)) / h;
        m.push(new THREE.Matrix4().compose(new THREE.Vector3(v.x + Math.cos(a) * r, 0, v.z + Math.sin(a) * r), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 6.3, 0)), new THREE.Vector3(s, s, s)));
      }
      out.push({ model, m });
    };
    place('rock-a', 14, radius * 0.12);
    place('rock-b', 10, radius * 0.18);
    place('lava-tree-a', 10, radius * 0.09);
    place('lava-tree-b', 10, radius * 0.08);
    return out;
  }, [models, volcanoes, radius]);

  return (
    <group visible={visible}>
      <mesh material={mats.ground} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.12, 0]} raycast={noRaycast}>
        <circleGeometry args={[radius * 4.2, 64]} />
      </mesh>
      {geos.map((g, i) => (
        <group key={i} position={[volcanoes[i].x, -0.05, volcanoes[i].z]}>
          <mesh geometry={g.cone} material={mats.crust} raycast={noRaycast} />
          <mesh geometry={g.lake} material={mats.lava} raycast={noRaycast} />
          {g.rivers.map((r, k) => (
            <mesh key={k} geometry={r} material={mats.lava} raycast={noRaycast} />
          ))}
        </group>
      ))}
      <group ref={smoke}>
        {volcanoes.flatMap((_, i) => Array.from({ length: PUFFS }, (_, k) => <sprite key={`${i}-${k}`} material={mats.smoke} raycast={noRaycast} />))}
      </group>
      <points geometry={embers} material={mats.ember} frustumCulled={false} raycast={noRaycast} />
      {models &&
        props?.map(({ model, m }) => (
          <instancedMesh
            key={model}
            args={[models.geometry[model], models.material, m.length]}
            raycast={noRaycast}
            ref={(im) => {
              if (!im) return;
              m.forEach((x, i) => im.setMatrixAt(i, x));
              im.instanceMatrix.needsUpdate = true;
              im.computeBoundingSphere();
            }}
          />
        ))}
    </group>
  );
}
