/**
 * First-party usage numbers (where people drop off, which views they use). No cookies and nothing personal:
 * a random id for this tab and the name of a step, batched and sent with navigator.sendBeacon.
 * See backend analytics/UsageController for the list of names.
 */
export type TrackName =
  | 'visit'
  | 'repo_open'
  | 'repo_ready'
  | 'play'
  | 'explore'
  | 'share'
  | 'pricing_view'
  | 'checkout_start'
  | 'view_city'
  | 'view_galaxy'
  | 'view_tree'
  | 'tour_start'
  | 'tour_end'
  | 'timelapse'
  | 'record'
  | 'inspect'
  | 'risk_on'
  | 'pr_open'
  | 'load_more'
  | 'badge_copy'
  | 'link_copy'
  | 'sign_in'
  | 'genre'
  | 'weekly_clip'
  | 'featured_open';

function sessionId(): string {
  try {
    let id = sessionStorage.getItem('sonyx.session');
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
      sessionStorage.setItem('sonyx.session', id);
    }
    return id;
  } catch {
    return 'nostorage-session';
  }
}

const queue: { session: string; name: TrackName; detail?: string }[] = [];
const once = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  if (!queue.length) return;
  const body = JSON.stringify(queue.splice(0, queue.length));
  try {
    if (!navigator.sendBeacon?.('/api/events', new Blob([body], { type: 'text/plain' }))) {
      void fetch('/api/events', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
    }
  } catch {
    // Never let analytics break the app.
  }
}

/** Records a step. With {@code unique}, only the first time per tab (e.g. "explore"). */
export function track(name: TrackName, detail?: string, unique = false) {
  if (import.meta.env.MODE === 'test') return;
  if (unique) {
    const key = name + (detail ?? '');
    if (once.has(key)) return;
    once.add(key);
  }
  queue.push({ session: sessionId(), name, detail });
  timer ??= setTimeout(flush, 1500);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush);
}
