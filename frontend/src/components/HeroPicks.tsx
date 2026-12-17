import { useState } from 'react';
import { ArrowRight, Clock, GitPullRequest, Loader2, Map as MapIcon, Route, Shuffle } from 'lucide-react';
import { forgetRecent, readRecent, type RecentRepo } from '../state/recent';
import type { Phase } from '../state/useComposeStream';

/** GitHub's language colours, so examples are recognisable at a glance. */
const FEATURED = [
  { repo: 'facebook/react', lang: 'JavaScript', color: '#f1e05a' },
  { repo: 'microsoft/vscode', lang: 'TypeScript', color: '#3178c6' },
  { repo: 'pallets/flask', lang: 'Python', color: '#3572A5' },
  { repo: 'golang/go', lang: 'Go', color: '#00ADD8' },
  { repo: 'rust-lang/rust', lang: 'Rust', color: '#dea584' },
  { repo: 'torvalds/linux', lang: 'C', color: '#555555' },
  { repo: 'expressjs/express', lang: 'JavaScript', color: '#f1e05a' },
  { repo: 'spring-projects/spring-petclinic', lang: 'Java', color: '#b07219' },
];

const STEPS = [
  {
    icon: MapIcon,
    title: 'Map the codebase',
    text: 'Folders become districts, files become buildings and imports become cables. Complex, widely imported files stand out.',
  },
  {
    icon: GitPullRequest,
    title: 'Review a pull request',
    text: 'Paste a PR link. See what it touches and what could break, how risky it is, the order to read it in, and who should review it.',
  },
  {
    icon: Route,
    title: 'Onboard faster',
    text: 'The guided tour walks a new teammate from the overview to the core modules. Click any file to see what it is for.',
  },
];

const REVIEW_MODE = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mode') === 'review';

/** The landing page: one clear action (open a repo or a pull request), examples, and what Sonyx is for. */
export function Landing({ phase, status, onOpen }: { phase: Phase; status: string; onOpen: (input: string) => void }) {
  const [value, setValue] = useState('');
  const [recent, setRecent] = useState<RecentRepo[]>(readRecent);

  const busy = phase === 'connecting' || phase === 'analysing';
  const open = (input: string) => onOpen(input.trim());
  const random = () => open(FEATURED[Math.floor(Math.random() * FEATURED.length)].repo);

  return (
    <div className="landing">
      <section className="landing__hero">
        <p className="eyebrow">Architecture maps for engineering teams</p>
        <h1>{REVIEW_MODE ? 'See what a pull request really touches.' : 'Understand code before you change it.'}</h1>
        <p className="landing__lead">
          Paste a repository to map its structure, or a pull request to see what it changes, what depends on those
          changes, and where to look first.
        </p>
        <form
          className="landing__search"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) open(value);
          }}
        >
          <input
            className="input"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={REVIEW_MODE ? 'github.com/owner/repo/pull/123' : 'owner/repo, or a pull request link'}
            aria-label="GitHub repository or pull request"
            autoFocus={REVIEW_MODE}
            spellCheck={false}
            autoCapitalize="none"
          />
          <button className="btn btn--primary" type="submit" disabled={busy || !value.trim()}>
            {busy ? <Loader2 size={16} className="spin" /> : <ArrowRight size={16} />}
            {busy ? 'Reading' : 'Open'}
          </button>
        </form>
        <p className="landing__modes">
          <GitPullRequest size={14} /> Reviewing? Paste a pull request link like <code>github.com/owner/repo/pull/123</code>
        </p>
        {(busy || phase === 'error') && <p className={`landing__status${phase === 'error' ? ' is-error' : ''}`}>{status}</p>}

        {recent.length > 0 && (
          <div className="examples examples--recent">
            <span className="examples__label">
              <Clock size={13} /> Recent
            </span>
            <ul>
              {recent.map((r) => (
                <li key={r.repo}>
                  <button className="example" onClick={() => open(r.repo)} title={`Open ${r.repo} again`}>
                    <span className="example__name">{r.repo}</span>
                    <span className="example__lang">{r.score.toFixed(1)}</span>
                  </button>
                </li>
              ))}
              <li>
                <button className="link examples__clear" onClick={() => (forgetRecent(), setRecent([]))}>
                  Clear
                </button>
              </li>
            </ul>
          </div>
        )}
        <div className="examples">
          <span className="examples__label">Map one</span>
          <ul>
            {FEATURED.map((f) => (
              <li key={f.repo}>
                <button className="example" onClick={() => open(f.repo)} title={f.repo}>
                  <span className="example__dot" style={{ background: f.color }} aria-hidden />
                  <span className="example__name">{f.repo.split('/')[1]}</span>
                  <span className="example__lang">{f.lang}</span>
                </button>
              </li>
            ))}
            <li>
              <button className="example example--random" onClick={random}>
                <Shuffle size={14} />
                <span className="example__name">Random</span>
              </button>
            </li>
          </ul>
        </div>
      </section>

      <section className="steps" aria-label="How it works">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <div key={title} className="step">
            <span className="step__num">{i + 1}</span>
            <Icon size={18} className="step__icon" />
            <h2>{title}</h2>
            <p>{text}</p>
          </div>
        ))}
      </section>

    </div>
  );
}
