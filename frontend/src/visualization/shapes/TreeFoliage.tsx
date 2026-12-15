import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Branch } from '../layouts';

/**
 * Realistic foliage for the Code Tree: a small leafy bough (generated once with EZ-Tree, MIT,
 * github.com/dgreenheck/ez-tree, and saved as public/models/bough.glb, about 400 KB), drawn as
 * instances along the folder branches so the canopy looks like a real tree while the file blossoms
 * stay readable. Loaded only when the Code Tree is first opened.
 */

interface Bough {
  twigs: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  twigMaterial: THREE.Material;
  leafMaterial: THREE.MeshStandardMaterial;
  /** Height of the bough, to scale it to the branches. */
  height: number;
}

/**
 * The model is quantized (small integers + a scale on its node). Copy it to plain floats, so the
 * node's scale can be baked in without the values being clamped to the integer range.
 */
function toFloat(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  if (src.index) g.setIndex(src.index.clone());
  return g;
}

let bough: Promise<Bough> | null = null;
const time = { value: 0 };

function loadBough(): Promise<Bough> {
  bough ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/bough.glb`).then((gltf) => {
    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const find = (name: string) => {
      let mesh: THREE.Mesh | undefined;
      gltf.scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && (o.name === name || o.parent?.name === name)) mesh = o as THREE.Mesh;
      });
      if (!mesh) throw new Error(`bough.glb has no ${name}`);
      return mesh;
    };
    const twigs = find('twigs');
    const leaves = find('leaves');
    const src = leaves.material as THREE.MeshStandardMaterial;
    // Alpha-tested, two-sided leaves with a gentle sway (applied before the instance transform).
    const leafMaterial = new THREE.MeshStandardMaterial({
      map: src.map,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      color: '#8fb878',
      emissive: '#2f5a2a',
      emissiveIntensity: 0.3,
      roughness: 0.8,
    });
    leafMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float sway = sin(uTime * 1.3 + position.x * 0.35 + position.z * 0.27) * 0.25 * uv.y;
          transformed.x += sway;
          transformed.z += sway * 0.6;`,
        );
    };
    leafMaterial.customProgramCacheKey = () => 'sonyx-leaves-1';
    return {
      twigs: toFloat(twigs.geometry).applyMatrix4(twigs.matrixWorld),
      leaves: toFloat(leaves.geometry).applyMatrix4(leaves.matrixWorld),
      twigMaterial: new THREE.MeshStandardMaterial({ color: '#5a4632', roughness: 1 }),
      leafMaterial,
      height: Math.max(1, box.max.y - box.min.y),
    };
  });
  return bough;
}

const q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

export function TreeFoliage({ branches, visible }: { branches: Branch[]; visible: boolean }) {
  const [b, setB] = useState<Bough | null>(null);
  useEffect(() => {
    if (!visible || b) return;
    let alive = true;
    loadBough()
      .then((x) => alive && setB(x))
      .catch(() => undefined); // no foliage if it can't load; the tree still works
    return () => {
      alive = false;
    };
  }, [visible, b]);

  // Boughs at the end of every limb and halfway along it (and atop the trunk), pointing along the
  // limb and sized to it, so the canopy fills out like a real crown.
  const matrices = useMemo(() => {
    if (!b) return [];
    const out: THREE.Matrix4[] = [];
    branches.forEach((br, i) => {
      const s = new THREE.Vector3(...br.start), e = new THREE.Vector3(...br.end);
      const dir = e.clone().sub(s).normalize();
      const place = (at: THREE.Vector3, size: number, spin: number) => {
        q.setFromUnitVectors(UP, dir.clone().lerp(UP, 0.45).normalize());
        q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
        out.push(new THREE.Matrix4().compose(at, q.clone(), new THREE.Vector3(size, size, size).divideScalar(b.height)));
      };
      if (br.depth === 0) place(e.clone().addScaledVector(dir, -0.4), 3.2, 0.7);
      else {
        place(e.clone().addScaledVector(dir, -0.35), 2.4 + br.radius * 12, i * 2.39);
        place(s.clone().lerp(e, 0.55), 1.5 + br.radius * 8, i * 2.39 + 2.1);
      }
    });
    return out;
  }, [b, branches]);

  const meshes = useMemo(() => {
    if (!b || matrices.length === 0) return null;
    const twigs = new THREE.InstancedMesh(b.twigs, b.twigMaterial, matrices.length);
    const leaves = new THREE.InstancedMesh(b.leaves, b.leafMaterial, matrices.length);
    matrices.forEach((m, i) => {
      twigs.setMatrixAt(i, m);
      leaves.setMatrixAt(i, m);
    });
    for (const mesh of [twigs, leaves]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.raycast = () => undefined; // clicks go to the files, not the leaves
    }
    return { twigs, leaves };
  }, [b, matrices]);
  useEffect(
    () => () => {
      meshes?.twigs.dispose();
      meshes?.leaves.dispose();
    },
    [meshes],
  );

  useFrame((state) => {
    time.value = state.clock.elapsedTime;
  });

  if (!meshes) return null;
  return (
    <group visible={visible}>
      <primitive object={meshes.twigs} />
      <primitive object={meshes.leaves} />
    </group>
  );
}
