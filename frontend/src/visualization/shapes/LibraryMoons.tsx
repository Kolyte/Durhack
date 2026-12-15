import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { libraryHoverStore } from '../../state/libraryHover';
import { useStore } from '../../state/store';
import type { Manifest, ViewMode } from '../../types';
import { livePositions } from '../pulseBus';

/**
 * Galaxy: the libraries each package manifest (package.json, pom.xml…) declares, as small moons
 * orbiting its planet. Runtime libraries are bigger and lit; dev/test-only ones smaller and dimmer.
 * Hovering one names it. One instanced mesh per manifest.
 */

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const v = new THREE.Vector3();
const scl = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const LIVE = new THREE.Color('#cbd5e1');
const DEV = new THREE.Color('#64748b');

function ManifestMoons({ manifest, visible }: { manifest: Manifest; visible: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const hoverIndex = useRef(-1);
  const { camera, size } = useThree();
  const names = useMemo(
    () => [...manifest.dependencies.map((n) => ({ n, dev: false })), ...manifest.devDependencies.map((n) => ({ n, dev: true }))],
    [manifest],
  );
  // Each moon's orbit: radius band, tilt, speed and phase, spread with the golden angle.
  const orbits = useMemo(
    () =>
      names.map((d, i) => ({
        r: 1.5 + (i % 4) * 0.35 + (d.dev ? 0.5 : 0),
        tilt: ((i * 0.37) % 1) * 0.9 - 0.45,
        speed: (0.12 + ((i * 0.61) % 1) * 0.12) * (i % 2 ? 1 : -1),
        phase: i * GOLDEN,
        size: d.dev ? 0.07 : 0.11,
      })),
    [names],
  );
  const geometry = useMemo(() => new THREE.IcosahedronGeometry(1, 0), []);
  const material = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true, emissive: '#5eead4', emissiveIntensity: 0.15 }), []);
  useEffect(() => () => (geometry.dispose(), material.dispose()), [geometry, material]);
  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    names.forEach((d, i) => m.setColorAt(i, d.dev ? DEV : LIVE));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [names]);

  useFrame((state) => {
    const m = mesh.current;
    if (!m) return;
    const p = livePositions.get(manifest.fileId);
    m.visible = visible && !!p;
    if (!m.visible || !p) return;
    const t = state.clock.elapsedTime;
    orbits.forEach((o, i) => {
      const a = o.phase + t * o.speed;
      v.set(Math.cos(a) * o.r + p[0], Math.sin(a) * o.r * o.tilt + p[1], Math.sin(a) * o.r + p[2]);
      q.setFromAxisAngle(UP, t * 0.3 + i);
      m.setMatrixAt(i, m4.compose(v, q, scl.setScalar(o.size)));
    });
    m.instanceMatrix.needsUpdate = true;
    // Keep the hover tag on the moon it names.
    const h = libraryHoverStore.get().hovered;
    if (h && hoverIndex.current >= 0) {
      m.getMatrixAt(hoverIndex.current, m4);
      v.setFromMatrixPosition(m4).project(camera);
      const x = ((v.x + 1) / 2) * size.width, y = ((1 - v.y) / 2) * size.height;
      if (Math.abs(x - h.x) + Math.abs(y - h.y) > 1) libraryHoverStore.set({ hovered: { ...h, x, y } });
    }
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, material, names.length]}
      frustumCulled={false}
      onPointerOver={(e) => {
        if (e.instanceId === undefined) return;
        e.stopPropagation();
        hoverIndex.current = e.instanceId;
        const d = names[e.instanceId];
        libraryHoverStore.set({ hovered: { name: d.n, dev: d.dev, ecosystem: manifest.ecosystem, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY } });
      }}
      onPointerOut={() => {
        hoverIndex.current = -1;
        libraryHoverStore.set({ hovered: null });
      }}
    />
  );
}

export function LibraryMoons({ libraries, mode }: { libraries: Manifest[]; mode: ViewMode }) {
  return (
    <>
      {libraries.map((m) => (
        <ManifestMoons key={m.fileId} manifest={m} visible={mode === 'galaxy'} />
      ))}
    </>
  );
}

/** DOM tag naming the hovered library (outside the canvas). */
export function LibraryTag() {
  const { hovered } = useStore(libraryHoverStore);
  if (!hovered) return null;
  return (
    <div className="hub-labels" aria-hidden>
      <div className="now-tag lib-tag" style={{ opacity: 1, transform: `translate(-50%, -100%) translate(${hovered.x}px, ${hovered.y - 10}px)` }}>
        {hovered.name}
        <span className="lib-tag__kind">{hovered.dev ? 'dev library' : `${hovered.ecosystem} library`}</span>
      </div>
    </div>
  );
}
