import { describe, expect, it } from 'vitest';
import { ownersFor, parseCodeowners, suggestReviewers } from '../codeowners';

const rules = parseCodeowners(`
# Default owners
*                 @org/core
*.md              @docs-team   # docs anywhere
/src/api/         @api-team
apps/             @apps-team
docs/*            @writers
/src/legacy/      
**/migrations     @db-team
src/ui/**/*.tsx   @frontend
`);

describe('ownersFor', () => {
  it('lets the last matching rule win', () => {
    expect(ownersFor(rules, 'README.md')).toEqual(['@docs-team']);
    expect(ownersFor(rules, 'src/api/client.ts')).toEqual(['@api-team']);
    expect(ownersFor(rules, 'src/api/README.md')).toEqual(['@api-team']);
    expect(ownersFor(rules, 'Makefile')).toEqual(['@org/core']);
  });

  it('follows anchoring and directory rules', () => {
    expect(ownersFor(rules, 'packages/apps/web/main.ts')).toEqual(['@apps-team']);
    expect(ownersFor(rules, 'docs/intro.txt')).toEqual(['@writers']);
    expect(ownersFor(rules, 'docs/deep/intro.txt')).toEqual(['@org/core']);
    expect(ownersFor(rules, 'server/db/migrations/001.sql')).toEqual(['@db-team']);
    expect(ownersFor(rules, 'src/ui/forms/Field.tsx')).toEqual(['@frontend']);
    expect(ownersFor(rules, 'src/ui/Field.tsx')).toEqual(['@frontend']);
  });

  it('treats a rule without owners as unowned', () => {
    expect(ownersFor(rules, 'src/legacy/old.ts')).toEqual([]);
  });
});

describe('suggestReviewers', () => {
  it('adds owners of the blast radius and leaves out the author', () => {
    const { reviewers, unowned } = suggestReviewers(
      rules,
      ['src/api/client.ts', 'src/legacy/old.ts', 'README.md'],
      ['src/ui/forms/Field.tsx', 'packages/apps/x.ts'],
      'Docs-Team',
    );
    expect(unowned).toBe(1);
    expect(reviewers).toEqual([
      { owner: '@api-team', changed: 1, affected: 0 },
      { owner: '@apps-team', changed: 0, affected: 1 },
      { owner: '@frontend', changed: 0, affected: 1 },
    ]);
  });
});
