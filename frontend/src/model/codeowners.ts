/**
 * A small CODEOWNERS reader (GitHub semantics): gitignore-style patterns, the last matching rule wins,
 * and a rule with no owners leaves a path unowned.
 */

export interface OwnerRule {
  pattern: string;
  owners: string[];
  regex: RegExp;
}

function globToRegex(pattern: string): RegExp | null {
  let p = pattern;
  if (!p || p.startsWith('!') || p.includes('[') || p.includes('\\')) return null; // unsupported by GitHub too
  const anchored = p.startsWith('/') || p.replace(/\/$/, '').includes('/');
  p = p.replace(/^\//, '');
  const dirOnly = p.endsWith('/');
  p = p.replace(/\/$/, '');
  // "docs/*" matches files directly in docs/, not deeper.
  const shallow = /(^|\/)\*$/.test(p) && !p.endsWith('**');
  let body = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*' && p[i + 1] === '*') {
      if (p[i + 2] === '/') {
        body += '(?:.*/)?';
        i += 2;
      } else {
        body += '.*';
        i += 1;
      }
    } else if (c === '*') body += '[^/]*';
    else if (c === '?') body += '[^/]';
    else body += c.replace(/[.+^${}()|]/g, '\\$&');
  }
  if (p === '*') return /^.*$/;
  const prefix = anchored ? '^' : '^(?:.*/)?';
  const suffix = shallow ? '$' : dirOnly ? '/.*$' : '(?:/.*)?$';
  return new RegExp(prefix + body + suffix);
}

export function parseCodeowners(text: string): OwnerRule[] {
  const rules: OwnerRule[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, '').trim();
    if (!line) continue;
    const [pattern, ...owners] = line.split(/\s+/);
    const regex = globToRegex(pattern);
    if (regex) rules.push({ pattern, owners: owners.filter((o) => o.startsWith('@') || o.includes('@')), regex });
  }
  return rules;
}

/** Owners of one path: the last matching rule's owners, or [] when unowned. */
export function ownersFor(rules: OwnerRule[], path: string): string[] {
  for (let i = rules.length - 1; i >= 0; i--) {
    if (rules[i].regex.test(path)) return rules[i].owners;
  }
  return [];
}

export interface SuggestedReviewer {
  owner: string;
  /** Changed files this owner owns. */
  changed: number;
  /** Unchanged files in the blast radius this owner owns: they may not be asked by CODEOWNERS. */
  affected: number;
}

/**
 * Who should review: owners of the changed files (what CODEOWNERS already requests), plus owners of the
 * files that import the changes, who GitHub won't ask but whose code could break.
 */
export function suggestReviewers(
  rules: OwnerRule[],
  changed: string[],
  impacted: Iterable<string>,
  author?: string,
): { reviewers: SuggestedReviewer[]; unowned: number } {
  const byOwner = new Map<string, SuggestedReviewer>();
  const me = author ? `@${author.toLowerCase()}` : null;
  const add = (owner: string, key: 'changed' | 'affected') => {
    if (owner.toLowerCase() === me) return;
    const r = byOwner.get(owner) ?? { owner, changed: 0, affected: 0 };
    r[key] += 1;
    byOwner.set(owner, r);
  };
  let unowned = 0;
  for (const p of changed) {
    const owners = ownersFor(rules, p);
    if (owners.length === 0) unowned += 1;
    owners.forEach((o) => add(o, 'changed'));
  }
  for (const p of impacted) ownersFor(rules, p).forEach((o) => add(o, 'affected'));
  const reviewers = [...byOwner.values()].sort(
    (a, b) => b.changed - a.changed || b.affected - a.affected || a.owner.localeCompare(b.owner),
  );
  return { reviewers, unowned };
}
