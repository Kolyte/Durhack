import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { forgetRecent, readRecent, type RecentRepo } from '../state/recent';
import type { Phase } from '../state/useComposeStream';

const FEATURED = ['facebook/react', 'microsoft/vscode', 'pallets/flask', 'golang/go', 'rust-lang/rust', 'expressjs/express'];

const REVIEW_MODE = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mode') === 'review';

/**
 * A drawing title block, filled in for an example review. Engineering drawings carry one in the corner:
 * what the sheet shows, at what scale, and who checked it. Here it summarises a pull request the same way.
 */
function TitleBlock() {
  // Plan view of a small city: each rectangle is a file (heat = complexity); outlined ones are in the PR.
  const plots = [
    { x: 12, y: 14, w: 34, h: 22, c: '#9ad1d4' },
    { x: 50, y: 14, w: 22, h: 22, c: '#f2d16b', pr: 'mod' },
    { x: 76, y: 14, w: 30, h: 22, c: '#9ad1d4', pr: 'hit' },
    { x: 12, y: 42, w: 22, h: 30, c: '#ff8a3d', pr: 'mod' },
    { x: 38, y: 42, w: 34, h: 30, c: '#9ad1d4' },
    { x: 76, y: 42, w: 30, h: 14, c: '#f2d16b', pr: 'hit' },
    { x: 76, y: 60, w: 30, h: 12, c: '#9ad1d4', pr: 'add' },
    { x: 124, y: 14, w: 40, h: 26, c: '#e5484d', pr: 'mod' },
    { x: 124, y: 44, w: 18, h: 28, c: '#9ad1d4' },
    { x: 146, y: 44, w: 18, h: 28, c: '#f2d16b', pr: 'hit' },
  ];
  const stroke = { mod: '#f2d16b', add: '#7ccf8a', hit: '#ff7b8a' } as const;
  return (
    <figure className="titleblock" aria-label="Example: the review of a pull request">
      <svg className="titleblock__plan" viewBox="0 0 176 86" role="img" aria-label="Plan view of a repository with changed files outlined">
        <rect x="4" y="6" width="168" height="74" fill="none" stroke="#8fb3d9" strokeWidth="0.6" strokeDasharray="2 2" />
        <line x1="116" y1="6" x2="116" y2="80" stroke="#8fb3d9" strokeWidth="0.6" />
        {plots.map((p, i) => (
          <rect
            key={i}
            x={p.x}
            y={p.y}
            width={p.w}
            height={p.h}
            fill={p.c}
            fillOpacity={p.pr ? 0.95 : 0.35}
            stroke={p.pr ? stroke[p.pr as keyof typeof stroke] : 'none'}
            strokeWidth={p.pr ? 2 : 0}
          />
        ))}
        <text x="12" y="84" className="titleblock__district">src/api</text>
        <text x="124" y="84" className="titleblock__district">src/jobs</text>
      </svg>
      <dl className="titleblock__grid">
        <div className="titleblock__cell titleblock__cell--wide">
          <dt>Project</dt>
          <dd>acme/orders</dd>
        </div>
        <div className="titleblock__cell titleblock__cell--wide">
          <dt>Drawing</dt>
          <dd>Pull request 482: retry failed API calls</dd>
        </div>
        <div className="titleblock__cell">
          <dt>Risk</dt>
          <dd className="titleblock__risk">High</dd>
        </div>
        <div className="titleblock__cell">
          <dt>Review time</dt>
          <dd>70 to 115 min</dd>
        </div>
        <div className="titleblock__cell">
          <dt>Could break</dt>
          <dd>3 files</dd>
        </div>
        <div className="titleblock__cell">
          <dt>Checked by</dt>
          <dd>@acme/payments-api</dd>
        </div>
      </dl>
      <figcaption>Example. Paste a real pull request to get one for your code.</figcaption>
    </figure>
  );
}

/** The landing page: open a repository or a pull request. */
export function Landing({ phase, status, onOpen }: { phase: Phase; status: string; onOpen: (input: string) => void }) {
  const [value, setValue] = useState('');
  const [recent, setRecent] = useState<RecentRepo[]>(readRecent);

  const busy = phase === 'connecting' || phase === 'analysing';
  const open = (input: string) => onOpen(input.trim());

  return (
    <div className="landing">
      <div className="landing__sheet">
        <section className="landing__intro">
          <h1>{REVIEW_MODE ? 'See what a pull request touches before you approve it.' : 'Sonyx draws your codebase as a city.'}</h1>
          <p className="landing__lead">
            Folders are districts and files are buildings. Paste a pull request and the map shows what it changes, which
            code could break, how long the review should take and who should do it.
          </p>
          <form
            className="landing__search"
            onSubmit={(e) => {
              e.preventDefault();
              if (value.trim()) open(value);
            }}
          >
            <label className="landing__label" htmlFor="landing-input">
              Repository or pull request
            </label>
            <div className="landing__row">
              <input
                id="landing-input"
                className="input"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={REVIEW_MODE ? 'github.com/owner/repo/pull/123' : 'owner/repo or github.com/owner/repo/pull/123'}
                autoFocus={REVIEW_MODE}
                spellCheck={false}
                autoCapitalize="none"
              />
              <button className="btn btn--primary" type="submit" disabled={busy || !value.trim()}>
                {busy && <Loader2 size={16} className="spin" />}
                {busy ? 'Reading the repo' : 'Draw the map'}
              </button>
            </div>
          </form>
          {(busy || phase === 'error') && <p className={`landing__status${phase === 'error' ? ' is-error' : ''}`}>{status}</p>}

          <p className="landing__try">
            Try{' '}
            {FEATURED.map((repo, i) => (
              <span key={repo}>
                <button className="link" onClick={() => open(repo)}>
                  {repo}
                </button>
                {i < FEATURED.length - 2 ? ', ' : i === FEATURED.length - 2 ? ' or ' : '.'}
              </span>
            ))}
          </p>
          {recent.length > 0 && (
            <p className="landing__try">
              Opened before:{' '}
              {recent.map((r, i) => (
                <span key={r.repo}>
                  <button className="link" onClick={() => open(r.repo)}>
                    {r.repo}
                  </button>
                  {i < recent.length - 1 ? ', ' : ' '}
                </span>
              ))}
              <button className="link landing__forget" onClick={() => (forgetRecent(), setRecent([]))}>
                (forget)
              </button>
            </p>
          )}
        </section>

        <TitleBlock />
      </div>

      <section className="landing__uses" aria-label="What people use it for">
        <div>
          <h2>Before you approve a PR</h2>
          <p>
            Changed files light up. Code that imports them turns rose: that's what could break. You get a reading order, a risk
            level and the owners to ask, ready to paste as a comment.
          </p>
        </div>
        <div>
          <h2>In your first week on a team</h2>
          <p>The guided tour walks from the overview to the most connected modules. Click any building to see what the file is for.</p>
        </div>
        <div>
          <h2>On a Friday afternoon</h2>
          <p>
            Put two repos head to head in a <a href="/battle.html">battle</a>, climb the <a href="/ranking.html">leaderboard</a>,
            or hear your GitHub year in <a href="/wrapped.html">Wrapped</a>.
          </p>
        </div>
      </section>
    </div>
  );
}
