import type { PullRequest, PullRequestRef } from '../model/review';
import { createStore } from './store';

interface ReviewState {
  /** The pull request being reviewed, once loaded. */
  pr: PullRequest | null;
  loading: boolean;
  error: string | null;
  /** Colour the map by the PR's changes (on by default while reviewing). */
  highlight: boolean;
}

export const reviewStore = createStore<ReviewState>({ pr: null, loading: false, error: null, highlight: true });

/** Loads a pull request and its changed files from the backend. Throws with a readable message on failure. */
export async function loadPullRequest(ref: PullRequestRef): Promise<PullRequest> {
  reviewStore.set({ pr: null, loading: true, error: null, highlight: true });
  try {
    const res = await fetch(`/api/review?repo=${encodeURIComponent(ref.repo)}&pr=${ref.number}`, {
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => null)) as (PullRequest & { message?: string }) | null;
    if (!res.ok || !data || !Array.isArray(data.files)) {
      throw new Error(data?.message ?? `Couldn't load the pull request (${res.status})`);
    }
    reviewStore.set({ pr: data, loading: false });
    return data;
  } catch (e) {
    const message = e instanceof Error ? e.message : "Couldn't load the pull request";
    reviewStore.set({ loading: false, error: message });
    throw new Error(message);
  }
}

export function clearReview() {
  reviewStore.set({ pr: null, loading: false, error: null, highlight: true });
}
