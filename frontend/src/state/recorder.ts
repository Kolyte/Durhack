import * as Tone from 'tone';
import { createStore } from './store';
import { toast } from './account';

/**
 * Records a short clip of the 3D view with its music, for sharing on TikTok, Reels, Shorts or X.
 *
 * Pipeline: the WebGL canvas → a hidden <video> → a 2D canvas where a small Sonyx watermark is added →
 * MediaRecorder, together with the audio tapped from Tone's master output. The page's UI panels are not
 * in the clip, only the scene.
 *
 * Everyone can record. Free clips are 720p, 15 s, with a "Made with Sonyx" watermark (every shared
 * clip advertises the site). Pro clips are 1080p, up to 30 s, and have no watermark.
 */
export const CLIP = {
  free: { long: 1280, seconds: 15, bitrate: 5_000_000 },
  pro: { long: 1920, seconds: 30, bitrate: 10_000_000 },
  /** Pro: 4K. The scene is rendered at 4K while recording (see CodeSculpture's pixel ratio). */
  pro4k: { long: 3840, seconds: 30, bitrate: 40_000_000 },
} as const;
export const recorderStore = createStore<{
  state: 'idle' | 'recording' | 'saving';
  elapsed: number;
  length: number;
  /** While recording 4K: the long side the 3D canvas must be rendered at. */
  renderLong?: number;
}>({
  state: 'idle',
  elapsed: 0,
  length: 15,
});

let stopRequested = false;

/** True when this browser can record (MediaRecorder + canvas streams). */
export function canRecord(): boolean {
  return typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

function pickMime(): { mime: string; ext: string } {
  const options = [
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];
  return options.find((o) => MediaRecorder.isTypeSupported(o.mime)) ?? { mime: '', ext: 'webm' };
}

export function stopRecording() {
  stopRequested = true;
}

export interface ClipOptions {
  /** Pro only. */
  quality?: '4k';
  /** Record for this long instead (e.g. the weekly clip's time-lapse); capped by the plan. */
  seconds?: number;
  /** File name suffix, e.g. "this-week". */
  label?: string;
}

export async function recordClip(repoName: string, pro: boolean, options: ClipOptions = {}) {
  const plan = pro ? (options.quality === '4k' ? CLIP.pro4k : CLIP.pro) : CLIP.free;
  const seconds = Math.min(plan.seconds, options.seconds ?? plan.seconds);
  if (recorderStore.get().state !== 'idle') return;
  const gl = document.querySelector<HTMLCanvasElement>('.app canvas');
  if (!gl || !canRecord()) {
    toast("Your browser can't record clips. Try Chrome, Edge or Safari.");
    return;
  }
  stopRequested = false;
  recorderStore.set({ state: 'recording', elapsed: 0, length: seconds, renderLong: plan.long > 1920 ? plan.long : undefined });
  // 4K: give the renderer two frames to resize its canvas before capturing.
  if (plan.long > 1920) await new Promise((r) => setTimeout(r, 120));

  // Output size: the scene's aspect, capped on the long side (720p free, 1080p Pro).
  const scale = Math.min(1, plan.long / Math.max(gl.width, gl.height));
  const out = document.createElement('canvas');
  out.width = Math.round((gl.width * scale) / 2) * 2;
  out.height = Math.round((gl.height * scale) / 2) * 2;
  const ctx = out.getContext('2d')!;

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = gl.captureStream(30);
  await video.play().catch(() => undefined);

  // Tap the music (if the engine is running).
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  try {
    const raw = Tone.getContext().rawContext as AudioContext;
    audioDest = raw.createMediaStreamDestination();
    Tone.getDestination().connect(audioDest);
  } catch {
    audioDest = null;
  }

  const stream = out.captureStream(30);
  audioDest?.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  const { mime, ext } = pickMime();
  const recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: plan.bitrate });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  const started = performance.now();
  let raf = 0;
  const draw = () => {
    ctx.drawImage(video, 0, 0, out.width, out.height);
    if (!pro) watermark(ctx, out.width, out.height, repoName);
    const elapsed = (performance.now() - started) / 1000;
    recorderStore.set({ elapsed });
    if (elapsed >= seconds || stopRequested) {
      if (recorder.state === 'recording') recorder.stop();
      return;
    }
    raf = requestAnimationFrame(draw);
  };

  const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
  recorder.start(250);
  raf = requestAnimationFrame(draw);
  await done;
  cancelAnimationFrame(raf);
  recorderStore.set({ state: 'saving' });
  video.srcObject = null;
  stream.getTracks().forEach((t) => t.stop());
  try {
    if (audioDest) Tone.getDestination().disconnect(audioDest);
  } catch {
    /* already disconnected */
  }

  recorderStore.set({ renderLong: undefined });
  const blob = new Blob(chunks, { type: mime || 'video/webm' });
  const file = `sonyx-${repoName.replace(/[^a-z0-9]+/gi, '-')}${options.label ? `-${options.label}` : ''}${options.quality === '4k' ? '-4k' : ''}.${ext}`;
  await deliver(blob, file, repoName);
  recorderStore.set({ state: 'idle', elapsed: 0 });
  if (!pro) setTimeout(() => toast('Pro clips are 1080p, up to 30 s, with no watermark'), 4500);
}

/** Pro: the music alone (no picture), for a podcast intro, a video edit or just listening. */
export async function recordAudio(repoName: string, seconds = 60) {
  if (recorderStore.get().state !== 'idle') return;
  let dest: MediaStreamAudioDestinationNode;
  try {
    const raw = Tone.getContext().rawContext as AudioContext;
    dest = raw.createMediaStreamDestination();
    Tone.getDestination().connect(dest);
  } catch {
    toast("Your browser can't record the music.");
    return;
  }
  const kinds = [
    { mime: 'audio/webm;codecs=opus', ext: 'webm' },
    { mime: 'audio/mp4', ext: 'm4a' },
    { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
  ];
  const kind = kinds.find((k) => MediaRecorder.isTypeSupported(k.mime)) ?? { mime: '', ext: 'webm' };
  const recorder = new MediaRecorder(dest.stream, { ...(kind.mime ? { mimeType: kind.mime } : {}), audioBitsPerSecond: 192_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  stopRequested = false;
  recorderStore.set({ state: 'recording', elapsed: 0, length: seconds });
  const started = performance.now();
  const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
  recorder.start(250);
  const timer = setInterval(() => {
    const elapsed = (performance.now() - started) / 1000;
    recorderStore.set({ elapsed });
    if ((elapsed >= seconds || stopRequested) && recorder.state === 'recording') recorder.stop();
  }, 200);
  await done;
  clearInterval(timer);
  recorderStore.set({ state: 'saving' });
  try {
    Tone.getDestination().disconnect(dest);
  } catch {
    /* already disconnected */
  }
  const blob = new Blob(chunks, { type: kind.mime || 'audio/webm' });
  await deliver(blob, `sonyx-${repoName.replace(/[^a-z0-9]+/gi, '-')}-music.${kind.ext}`, repoName);
  recorderStore.set({ state: 'idle', elapsed: 0 });
}

/** Share sheet on phones (straight to TikTok/Instagram/etc.), download elsewhere. */
async function deliver(blob: Blob, name: string, repoName: string) {
  const f = new File([blob], name, { type: blob.type });
  try {
    if (navigator.canShare?.({ files: [f] }) && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ files: [f], text: `What ${repoName} sounds like, on Sonyx` });
      return;
    }
  } catch {
    /* fall back to download */
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Clip saved to your downloads');
}

/** Free clips: "Made with Sonyx" and the site's address, large enough to read on a phone feed. */
function watermark(ctx: CanvasRenderingContext2D, w: number, h: number, repoName: string) {
  const s = Math.max(14, Math.round(Math.min(w, h) / 22));
  ctx.save();
  ctx.font = `800 ${s}px Inter, system-ui, sans-serif`;
  const title = 'Made with Sonyx';
  const sub = `${location.host || 'sonyx'} · ${repoName}`;
  const tw = ctx.measureText(title).width;
  ctx.font = `600 ${Math.round(s * 0.55)}px Inter, system-ui, sans-serif`;
  const sw = ctx.measureText(sub).width;
  const pad = s * 0.6;
  const boxW = Math.max(tw, sw) + pad * 2;
  const boxH = s * 1.75 + pad * 1.2;
  const x = (w - boxW) / 2;
  const y = h - boxH - pad * 2;
  ctx.fillStyle = 'rgba(6, 9, 20, 0.6)';
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, s * 0.5);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 ${s}px Inter, system-ui, sans-serif`;
  ctx.fillText(title, w / 2, y + pad + s * 0.85);
  ctx.fillStyle = '#c4b5fd';
  ctx.font = `600 ${Math.round(s * 0.55)}px Inter, system-ui, sans-serif`;
  ctx.fillText(sub, w / 2, y + pad + s * 1.6);
  ctx.restore();
}
