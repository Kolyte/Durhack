import { describe, expect, it } from 'vitest';
import { buildRepoModel } from '../repoModel';
import { computeReviewImpact, type ChangedFile, type PullRequest } from '../review';
import { computeReviewBrief, isGenerated, readingOrder, reviewMinutes, sizeBand, splitIntoParts } from '../reviewBrief';
import type { FileNode } from '../../types';

const node = (path: string, complexity = 2): FileNode => ({
  id: path,
  path,
  directory: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
  depth: path.split('/').length - 1,
  loc: 100,
  complexity,
  concurrency: 0,
  imports: 0,
  role: 'source',
  analyzed: true,
});

const change = (path: string, lines = 10, status: ChangedFile['status'] = 'modified'): ChangedFile => ({
  path,
  status,
  additions: lines,
  deletions: 0,
  previousPath: null,
});

const pr = (files: ChangedFile[]): PullRequest => ({
  repo: 'o/r',
  number: 1,
  title: 't',
  author: 'a',
  authorAvatar: '',
  state: 'open',
  draft: false,
  merged: false,
  url: '',
  baseRef: 'main',
  headRef: 'f',
  headSha: 'abc',
  additions: 0,
  deletions: 0,
  changedFiles: files.length,
  files,
});

// ui → api → util ; docs is separate.
const model = buildRepoModel(
  [node('src/api/client.ts'), node('src/ui/App.tsx'), node('src/util/log.ts'), node('docs/guide.md'), node('test/client.test.ts')],
  [
    { sourceId: 'src/ui/App.tsx', targetId: 'src/api/client.ts' },
    { sourceId: 'src/api/client.ts', targetId: 'src/util/log.ts' },
  ],
);

describe('size and effort', () => {
  it('uses the research thresholds', () => {
    expect(sizeBand(150)).toBe('small');
    expect(sizeBand(350)).toBe('medium');
    expect(sizeBand(900)).toBe('large');
    expect(sizeBand(2000)).toBe('very large');
  });

  it('estimates 300–500 lines an hour, at least five minutes', () => {
    expect(reviewMinutes(500)).toEqual([60, 100]);
    expect(reviewMinutes(10)).toEqual([5, 5]);
  });

  it('leaves lockfiles and generated files out', () => {
    expect(isGenerated('package-lock.json')).toBe(true);
    expect(isGenerated('web/pnpm-lock.yaml')).toBe(true);
    expect(isGenerated('src/__generated__/schema.ts')).toBe(true);
    expect(isGenerated('src/api/client.ts')).toBe(false);
    const impact = computeReviewImpact(model, pr([change('src/api/client.ts', 50), change('package-lock.json', 3000)]));
    const brief = computeReviewBrief(model, impact);
    expect(brief.lines).toBe(50);
    expect(brief.generatedLines).toBe(3000);
    expect(brief.size).toBe('small');
  });
});

describe('reading order', () => {
  it('puts what other changes build on first', () => {
    const impact = computeReviewImpact(model, pr([change('src/ui/App.tsx'), change('src/api/client.ts'), change('src/util/log.ts')]));
    expect(readingOrder(model, impact.files)).toEqual(['src/util/log.ts', 'src/api/client.ts', 'src/ui/App.tsx']);
  });

  it('puts files off the map after, and removed files last', () => {
    const impact = computeReviewImpact(
      model,
      pr([change('src/old.ts', 5, 'removed'), change('src/new.ts', 5, 'added'), change('src/api/client.ts')]),
    );
    expect(readingOrder(model, impact.files)).toEqual(['src/api/client.ts', 'src/new.ts', 'src/old.ts']);
  });
});

describe('splitting', () => {
  it('keeps connected changes and tests together, and separates unrelated ones', () => {
    const impact = computeReviewImpact(
      model,
      pr([change('src/ui/App.tsx', 300), change('src/api/client.ts', 300), change('test/client.test.ts', 100), change('docs/guide.md', 200)]),
    );
    const parts = splitIntoParts(model, impact.files);
    expect(parts).toHaveLength(2);
    expect(parts[0].paths.sort()).toEqual(['src/api/client.ts', 'src/ui/App.tsx', 'test/client.test.ts']);
    expect(parts[0].label).toBe('src/api + src/ui + test');
    expect(parts[1]).toMatchObject({ label: 'docs', lines: 200 });
    const brief = computeReviewBrief(model, impact);
    expect(brief.size).toBe('large');
    expect(brief.suggestSplit).toBe(true);
  });

  it('never makes a part out of a lockfile', () => {
    const impact = computeReviewImpact(model, pr([change('src/api/client.ts', 20), change('package-lock.json', 900)]));
    expect(splitIntoParts(model, impact.files).map((p) => p.label)).toEqual(['src/api']);
  });

  it('does not suggest splitting a small PR', () => {
    const impact = computeReviewImpact(model, pr([change('src/api/client.ts', 20), change('docs/guide.md', 20)]));
    const brief = computeReviewBrief(model, impact);
    expect(brief.parts).toHaveLength(2);
    expect(brief.suggestSplit).toBe(false);
  });
});

describe('risk', () => {
  it('is low for a small contained change and explains itself', () => {
    const brief = computeReviewBrief(model, computeReviewImpact(model, pr([change('docs/guide.md', 20)])));
    expect(brief.risk).toBe('low');
    expect(brief.reasons).toEqual(['Small, contained change']);
  });

  it('rises with size', () => {
    const brief = computeReviewBrief(model, computeReviewImpact(model, pr([change('docs/guide.md', 1500)])));
    expect(brief.risk).toBe('medium');
    expect(brief.reasons[0]).toMatch(/1,500 changed lines/);
  });
});

describe('reviewSummaryMarkdown', () => {
  it('writes a brief to paste into the PR', async () => {
    const { reviewSummaryMarkdown } = await import('../reviewSummary');
    const impact = computeReviewImpact(model, pr([change('src/ui/App.tsx', 30), change('src/api/client.ts', 20)]));
    const brief = computeReviewBrief(model, impact);
    const md = reviewSummaryMarkdown(
      { ...pr([]), title: 'Add retries' },
      impact,
      brief,
      [{ owner: '@api-team', changed: 1, affected: 0 }],
      'https://sonyx.dev/?pr=o/r/pull/1',
    );
    expect(md).toContain('### Review brief: #1 Add retries');
    expect(md).toContain('**Risk: Low** · 5 to 10 min review · 50 changed lines (small)');
    expect(md).toContain('1. `src/api/client.ts`\n2. `src/ui/App.tsx`');
    expect(md).toContain('**Suggested reviewers:** @api-team (owns 1 changed file)');
    expect(md).not.toContain('Could be split');
    expect(md.endsWith('[Open the review map](https://sonyx.dev/?pr=o/r/pull/1)')).toBe(true);
  });
});
