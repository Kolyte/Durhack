import type { RepoModel } from '../model/repoModel';
import type { Layout } from '../visualization/layouts';
import { createStore } from './store';

/**
 * The first-visit walkthrough: a few short steps that each fly the camera to the thing they explain
 * (a tall building, a block, the traffic, a library town), so a new visitor learns to read the city
 * by looking at their own repo rather than at a legend.
 */

/** What the camera looks at during a step. */
export type Focus =
  | { kind: 'overview' }
  | { kind: 'file'; id: string }
  | { kind: 'hub'; key: string }
  | { kind: 'street'; id: string }
  | { kind: 'town' };

export interface WalkStep {
  title: string;
  body: string;
  focus: Focus;
}

export const walkStore = createStore({
  /** -1 when the walkthrough isn't showing. */
  step: -1,
  steps: [] as WalkStep[],
  /** The visitor took the camera (dragged or zoomed): stop steering it until the next step. */
  free: false,
});

const SEEN_KEY = 'sonyx.walkthrough.v1';

export function seenWalkthrough(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return true;
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* private mode: it shows again next time */
  }
}

const short = (path: string) => path.split('/').pop() ?? path;

/** Builds the steps for this repo: real file and folder names, so it's about their code, not an example. */
export function walkSteps(model: RepoModel, layout: Layout, hasTowns: boolean, touch: boolean): WalkStep[] {
  const files = [...model.files.values()];
  const tallest = files.reduce<(typeof files)[number] | null>((best, f) => {
    const h = layout.files.get(f.id)?.height ?? 0;
    return !best || h > (layout.files.get(best.id)?.height ?? 0) ? f : best;
  }, null);
  const block = [...model.groups].sort((a, b) => b.files.length - a.files.length)[0];
  // The file that imports the most: it sends out the most cars.
  const out = new Map<string, number>();
  for (const e of model.edges) out.set(e.sourceId, (out.get(e.sourceId) ?? 0) + 1);
  const busiest = [...out.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const tap = touch ? 'Tap' : 'Click';

  const steps: WalkStep[] = [
    {
      title: 'This is your code as a city',
      body: `${model.files.size} files, laid out as buildings on blocks. Everything you see comes from the repo itself.`,
      focus: { kind: 'overview' },
    },
  ];
  if (tallest) {
    steps.push({
      title: 'Taller buildings are bigger files',
      body: `${short(tallest.path)} is the tallest here: ${tallest.loc.toLocaleString()} lines. The colour shows how complex a file is.`,
      focus: { kind: 'file', id: tallest.id },
    });
  }
  if (block) {
    steps.push({
      title: 'Each block is a folder',
      body: `${block.key === '(root)' ? 'The top folder' : block.key} holds ${block.files.length} files, so its block is the busiest part of town.`,
      focus: { kind: 'hub', key: block.key },
    });
  }
  if (busiest) {
    steps.push({
      title: 'Cars are imports',
      body: `Each car drives from a file to a file it uses, in the colour of the file it left. ${tap} a building to see only its traffic.`,
      focus: { kind: 'street', id: busiest },
    });
  }
  if (hasTowns) {
    steps.push({
      title: 'Towns on the hills are libraries',
      body: 'Every package the code depends on is a town outside the city. The big ones nearby are what it runs on; the small ones further out are build and test tools.',
      focus: { kind: 'town' },
    });
  }
  steps.push({
    title: 'And it sounds like your code',
    body: 'Each file plays a note: simple files are calm, tangled ones are busy. Start the tour to hear the city one block at a time.',
    focus: { kind: 'overview' },
  });
  return steps;
}

export function startWalkthrough(steps: WalkStep[]) {
  if (!steps.length) return;
  walkStore.set({ step: 0, steps, free: false });
}

export function walkTo(step: number) {
  const { steps } = walkStore.get();
  if (step < 0 || step >= steps.length) return endWalkthrough();
  walkStore.set({ step, free: false });
}

export function endWalkthrough() {
  markSeen();
  walkStore.set({ step: -1, free: false });
}
