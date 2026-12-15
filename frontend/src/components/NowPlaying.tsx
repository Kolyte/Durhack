import { useFrame, useThree } from '@react-three/fiber';
import { Music2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { engineStore, nowPlayingStore } from '../audio/AudioEngine';
import { noteCaption } from '../model/narration';
import type { RepoModel } from '../model/repoModel';
import { useStore, useStoreSelector } from '../state/store';
import { livePositions } from '../visualization/pulseBus';

/**
 * "What am I hearing?": a tag over the file whose note is playing, and one line under the scene that
 * says what about that file you can hear. Each file is held on screen for a moment, so fast melodies
 * don't turn into a flicker.
 */

const HOLD_MS = 1100;
let tagEl: HTMLDivElement | null = null;
let tagFile: string | null = null;

/** The file shown now: follows the music, but holds each one at least HOLD_MS. */
function useHeldFile(): { fileId: string | null; fromId: string | null } {
  const now = useStore(nowPlayingStore);
  const [held, setHeld] = useState<{ fileId: string | null; fromId: string | null }>({ fileId: null, fromId: null });
  const since = useRef(0);
  useEffect(() => {
    if (!now.fileId || now.fileId === held.fileId) return;
    const wait = Math.max(0, since.current + HOLD_MS - performance.now());
    const id = window.setTimeout(() => {
      since.current = performance.now();
      setHeld({ fileId: nowPlayingStore.get().fileId, fromId: nowPlayingStore.get().fromId });
    }, wait);
    return () => window.clearTimeout(id);
  }, [now.fileId, held.fileId]);
  return held;
}

/** DOM tag over the playing file (positioned by NowPlayingProjector inside the canvas). */
export function NowPlayingTag({ model }: { model: RepoModel }) {
  const playing = useStoreSelector(engineStore, (s) => s.playing);
  const { fileId } = useHeldFile();
  const file = fileId ? model.files.get(fileId) : undefined;
  const target = playing && file ? file.id : null;
  useEffect(() => {
    tagFile = target;
  }, [target]);
  return (
    <div className="hub-labels" aria-hidden>
      <div
        ref={(el) => {
          tagEl = el;
        }}
        className="now-tag"
        style={{ opacity: 0 }}
      >
        <Music2 size={11} /> {file ? file.path.split('/').pop() : ''}
      </div>
    </div>
  );
}

const v = new THREE.Vector3();
/** Lives inside the <Canvas>: keeps the tag above the playing file. */
export function NowPlayingProjector() {
  const { camera, size } = useThree();
  useFrame(() => {
    if (!tagEl) return;
    const p = tagFile ? livePositions.get(tagFile) : undefined;
    if (!p) {
      tagEl.style.opacity = '0';
      return;
    }
    v.set(p[0], p[1] + 0.15, p[2]).project(camera);
    const visible = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
    tagEl.style.opacity = visible ? '1' : '0';
    tagEl.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height - 6}px)`;
  });
  return null;
}

/** One line: the playing file and what you can hear about it. */
export function NowPlayingCaption({ model }: { model: RepoModel }) {
  const playing = useStoreSelector(engineStore, (s) => s.playing);
  const { fileId, fromId } = useHeldFile();
  const file = fileId ? model.files.get(fileId) : undefined;
  if (!playing || !file) return null;
  const from = fromId ? (model.files.get(fromId) ?? null) : null;
  return (
    <p className="now-caption" aria-live="off">
      <Music2 size={13} aria-hidden /> {noteCaption(file, from)}
    </p>
  );
}
