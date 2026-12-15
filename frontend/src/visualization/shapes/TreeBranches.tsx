import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Branch } from '../layouts';
import { pulses } from '../pulseBus';

/**
 * Trunk and branches of the Code Tree: tapered, slightly bent limbs with real bark (ambientCG, CC0).
 * The trunk is the repository and each folder is a branch, thicker for more code. They grow outward
 * (trunk first) and the bark glows faintly on the beat.
 */

/** Shared bark material (kept for the app's lifetime so its shader is compiled only once). */
let bark: THREE.MeshStandardMaterial | null = null;
function getBark(): THREE.MeshStandardMaterial {
  if (!bark) {
    const loader = new THREE.TextureLoader();
    const load = (f: string, srgb: boolean) => {
      const t = loader.load(`${import.meta.env.BASE_URL}textures/tree/${f}`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 4;
      return t;
    };
    bark = new THREE.MeshStandardMaterial({
      map: load('bark-color.jpg', true),
      normalMap: load('bark-normal.jpg', false),
      normalScale: new THREE.Vector2(1.2, 1.2),
      color: '#ffffff',
      emissive: '#6b4a2b',
      emissiveIntensity: 0.12,
      roughness: 0.95,
    });
  }
  return bark;
}

/** Limbs are drawn this much thicker than the layout's radius, so the tree reads as a real tree. */
const THICK = 1.5;

/** World size of one bark texture repeat. */
const BARK_UV = 0.9;

/**
 * A tapered tube along a gently bent curve from `start` to `end` (relative to `start`), radius r0 → r1.
 * UVs are in world units so the bark is the same size on every limb.
 */
function limb(start: THREE.Vector3, end: THREE.Vector3, r0: number, r1: number, seed: number): THREE.BufferGeometry {
  const dir = end.clone().sub(start);
  const len = dir.length();
  // Bend: push the middle sideways a little (seeded, so it's stable between renders).
  const side = new THREE.Vector3(Math.sin(seed * 12.9898), 0, Math.cos(seed * 78.233)).normalize();
  side.sub(dir.clone().normalize().multiplyScalar(side.dot(dir) / len)).normalize();
  const mid = dir.clone().multiplyScalar(0.5).add(side.multiplyScalar(len * 0.08));
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(), mid, dir);
  const along = Math.max(4, Math.min(14, Math.round(len * 4)));
  const around = 10;
  const frames = curve.computeFrenetFrames(along, false);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const wraps = Math.max(1, Math.round((2 * Math.PI * r0) / BARK_UV));
  for (let i = 0; i <= along; i++) {
    const t = i / along;
    curve.getPointAt(t, p);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2;
      n.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a)).normalize();
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      nor.push(n.x, n.y, n.z);
      uv.push((j / around) * wraps, (t * len) / BARK_UV);
    }
  }
  for (let i = 0; i < along; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * (around + 1) + j, b = a + around + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function TreeBranches({ branches, visible = true }: { branches: Branch[]; visible?: boolean }) {
  const material = getBark();
  const matRef = useRef(material);
  const groups = useRef(new Map<number, THREE.Group>());
  const born = useRef(0);

  const items = useMemo(
    () =>
      branches.map((b, i) => {
        const start = new THREE.Vector3(...b.start);
        const end = new THREE.Vector3(...b.end);
        return {
          b,
          start,
          geometry: limb(start, end, b.radius * THICK, b.radius * THICK * 0.55, i + 1),
          knot: new THREE.SphereGeometry(b.radius * THICK * 0.6, 10, 8).translate(end.x - start.x, end.y - start.y, end.z - start.z),
        };
      }),
    [branches],
  );
  useEffect(() => () => items.forEach((it) => (it.geometry.dispose(), it.knot.dispose())), [items]);

  useFrame((state) => {
    if (born.current === 0) born.current = state.clock.elapsedTime;
    const age = state.clock.elapsedTime - born.current;
    for (const [i, g] of groups.current) {
      // Each depth level starts growing 0.35s after its parent.
      const t = Math.max(0, Math.min(1, (age - items[i].b.depth * 0.35) / 0.9));
      const eased = Math.max(0.001, 1 - Math.pow(1 - t, 3));
      g.scale.set(eased, eased, eased);
    }
    matRef.current.emissiveIntensity = 0.12 + pulses.ground * 0.14;
  });

  return (
    <group visible={visible}>
      {items.map(({ start, geometry, knot }, i) => (
        <group
          key={i}
          position={start}
          ref={(g) => {
            if (!g) return;
            const map = groups.current;
            map.set(i, g);
            return () => void map.delete(i);
          }}
        >
          <mesh geometry={geometry} material={material} />
          {/* A knot at each joint hides the seam between limbs. */}
          <mesh geometry={knot} material={material} />
        </group>
      ))}
    </group>
  );
}
