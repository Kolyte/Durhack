import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { streetRoute, type CityPlan, type Layout } from '../layouts';
import { pulses } from '../pulseBus';
import type { RepoModel } from '../../model/repoModel';

/**
 * Traffic in Code City: every import is a car driving along the streets from the file that imports to
 * the file it uses. Cars take the colour of the building they leave, so you can see which parts of the
 * code lean on which. Select a building and only its traffic keeps driving.
 */

const STREET_Y = -0.13;
const SPEED = 1.5; // units a second
const LANE = 0.3; // keep right of the centre line
const PAUSE = 0.5; // seconds parked at the end before the next trip
const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

interface Trip {
  source: string;
  target: string;
  /** Corner points, in order. */
  pts: [number, number][];
  /** Running length at each corner. */
  at: number[];
  length: number;
  /** Where in its loop this car starts, so they don't all move together. */
  phase: number;
  color: THREE.Color;
}

function trip(plan: CityPlan, a: [number, number, number], b: [number, number, number]) {
  const pts = streetRoute(plan.streets, [a[0], a[2]], [b[0], b[2]]);
  if (!pts) return null;
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]));
  const length = at[at.length - 1];
  return length > 0.8 ? { pts, at, length } : null;
}

const dummy = new THREE.Object3D();
const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

export function CityTraffic({
  model,
  layout,
  plan,
  visible,
  selectedId,
  colors,
  max,
}: {
  model: RepoModel;
  layout: Layout;
  plan: CityPlan | undefined;
  visible: boolean;
  selectedId: string | null;
  colors: Map<string, { color: THREE.Color }>;
  max: number;
}) {
  // Routes change only with the city's shape and the set of imports, not with every streamed metric.
  const edgeSig = model.edges.length;
  const trips = useMemo<Trip[]>(() => {
    if (!plan || layout.mode !== 'city') return [];
    const group = (id: string) => model.files.get(id)?.group;
    // Imports between districts first (the interesting traffic), then the rest, up to the limit.
    const edges = [...model.edges].sort((p, q) => Number(group(q.sourceId) !== group(q.targetId)) - Number(group(p.sourceId) !== group(p.targetId)));
    const out: Trip[] = [];
    for (const e of edges) {
      if (out.length >= max) break;
      const a = layout.files.get(e.sourceId)?.pos, b = layout.files.get(e.targetId)?.pos;
      if (!a || !b) continue;
      const t = trip(plan, a, b);
      if (!t) continue;
      out.push({ source: e.sourceId, target: e.targetId, ...t, phase: (out.length * 0.618) % 1, color: new THREE.Color() });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.signature, layout.mode, edgeSig, max]);

  // Two draws for all the cars: bodies with their dark glass (vertex colours, tinted per car), and lights.
  const geo = useMemo(() => {
    const paint = (g: THREE.BufferGeometry, c: THREE.Color) => {
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    };
    const body = mergeGeometries([
      paint(new THREE.BoxGeometry(0.3, 0.1, 0.15).translate(0, 0.07, 0), new THREE.Color(1, 1, 1)),
      paint(new THREE.BoxGeometry(0.15, 0.07, 0.13).translate(-0.02, 0.155, 0), new THREE.Color(0.06, 0.07, 0.1)),
    ])!;
    const lights = mergeGeometries([
      paint(new THREE.BoxGeometry(0.02, 0.035, 0.12).translate(0.151, 0.08, 0), new THREE.Color('#fff4d6').multiplyScalar(2.2)),
      paint(new THREE.BoxGeometry(0.02, 0.035, 0.12).translate(-0.151, 0.08, 0), new THREE.Color('#ff3b30').multiplyScalar(1.8)),
    ])!;
    return { body, lights };
  }, []);
  const mats = useMemo(
    () => ({
      body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.4, emissive: '#ffffff', emissiveIntensity: 0.08 }),
      lights: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    }),
    [],
  );
  useEffect(() => () => {
    Object.values(geo).forEach((g) => g.dispose());
    Object.values(mats).forEach((m) => m.dispose());
  }, [geo, mats]);

  const bodies = useRef<THREE.InstancedMesh>(null);
  const lights = useRef<THREE.InstancedMesh>(null);
  const time = useRef(0);

  // Each car wears its source building's colour.
  useEffect(() => {
    for (const t of trips) t.color.copy(colors.get(t.source)?.color ?? new THREE.Color('#94a3b8'));
    const body = bodies.current;
    if (!body) return;
    trips.forEach((t, i) => body.setColorAt(i, t.color));
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    // The shader needs recompiling once to pick up per-car colours.
    mats.body.needsUpdate = true;
  }, [trips, colors, mats]);


  useFrame((_, delta) => {
    if (!visible || !trips.length) return;
    if (!reducedMotion) time.current += Math.min(delta, 0.1);
    const meshes = [bodies.current, lights.current];
    if (meshes.some((m) => !m)) return;
    // Brighter on the beat.
    mats.body.emissiveIntensity = 0.08 + pulses.ground * 0.25;
    for (let i = 0; i < trips.length; i++) {
      const t = trips[i];
      const mine = !selectedId || t.source === selectedId || t.target === selectedId;
      const loop = t.length / SPEED + PAUSE;
      const s = (((time.current + t.phase * loop) % loop) * SPEED);
      if (!mine || s > t.length) {
        meshes.forEach((m) => m!.setMatrixAt(i, hidden));
        continue;
      }
      let k = 1;
      while (k < t.at.length - 1 && t.at[k] < s) k++;
      const [x0, z0] = t.pts[k - 1], [x1, z1] = t.pts[k];
      const seg = t.at[k] - t.at[k - 1] || 1;
      const u = (s - t.at[k - 1]) / seg;
      const dx = Math.sign(x1 - x0), dz = Math.sign(z1 - z0);
      // Drive on the right-hand side of the street.
      const x = x0 + (x1 - x0) * u - dz * LANE;
      const z = z0 + (z1 - z0) * u + dx * LANE;
      // Pull out and park smoothly: grow at the start of a trip, shrink at the end.
      const grow = Math.min(1, s / 0.3, (t.length - s) / 0.3);
      dummy.position.set(x, STREET_Y, z);
      dummy.rotation.set(0, Math.atan2(-dz, dx), 0);
      dummy.scale.setScalar(Math.max(0.001, grow) * (selectedId && mine ? 1.7 : 1.4));
      dummy.updateMatrix();
      meshes.forEach((m) => m!.setMatrixAt(i, dummy.matrix));
    }
    meshes.forEach((m) => (m!.instanceMatrix.needsUpdate = true));
  });

  if (!trips.length) return null;
  const n = trips.length;
  return (
    <group visible={visible}>
      <instancedMesh key={`b${n}`} ref={bodies} args={[geo.body, mats.body, n]} frustumCulled={false} />
      <instancedMesh key={`l${n}`} ref={lights} args={[geo.lights, mats.lights, n]} frustumCulled={false} />
    </group>
  );
}
