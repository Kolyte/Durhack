import { apiFetch } from './http';
import type { CodeDna } from '../model/codeDna';
import type { RepoMeta } from '../types';

/**
 * Records a finished analysis so the repo's README badge and link preview can show its health score.
 * Best effort: the map never waits on (or breaks because of) this call.
 */
export async function submitHealth(meta: RepoMeta, dna: CodeDna): Promise<void> {
  try {
    await apiFetch('/api/rankings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoName: meta.repoName,
        complexity: dna.complexity,
        connectivity: dna.connectivity,
        modularity: dna.modularity,
        concurrency: dna.concurrency,
        size: dna.size,
        analyzedFiles: dna.analyzedCodeFiles,
      }),
    });
  } catch {
    // Offline or no database: the badge simply misses this run.
  }
}
