/** Whether the "How to read this" card has been seen (it opens by itself only the first time). */
const SEEN_KEY = 'sonyx.howto.v1';

export function seenHowTo(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return true;
  }
}

export function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* private mode: it shows again next time, no harm */
  }
}
