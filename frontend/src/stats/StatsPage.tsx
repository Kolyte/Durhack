import { useEffect, useState } from 'react';
import { SiteHeader } from '../components/SiteHeader';

interface Stats {
  days: number;
  funnel: { step: string; sessions: number }[];
  events: { name: string; n: number; sessions: number }[];
  daily: { day: string; sessions: number }[];
  repos: { repo: string; sessions: number }[];
}

const STEP: Record<string, string> = {
  visit: 'Opened Sonyx',
  repo_open: 'Opened a repo',
  repo_ready: 'Saw a finished city',
  play: 'Pressed play',
  explore: 'Explored (view, tour or a file)',
  share: 'Opened Share',
  pricing_view: 'Looked at pricing',
  checkout_start: 'Started checkout',
};

/** Admins only: where visitors drop off, what they use, which repos they open. */
export function StatsPage() {
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/stats?days=${days}`, { credentials: 'same-origin' })
      .then(async (r) => {
        const body = await r.json().catch(() => null);
        if (!r.ok) throw new Error(body?.message ?? 'Could not load the numbers');
        return body as Stats;
      })
      .then((s) => alive && (setStats(s), setError(null)))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [days]);

  const top = stats?.funnel[0]?.sessions || 1;
  return (
    <>
      <SiteHeader active="pricing" />
      <main className="pricing stats">
        <h1 className="pricing__title">Usage</h1>
        <label className="stats__range">
          Last
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[1, 7, 30, 90].map((d) => (
              <option key={d} value={d}>
                {d === 1 ? 'day' : `${d} days`}
              </option>
            ))}
          </select>
        </label>
        {error && <p className="note">{error}</p>}
        {stats && (
          <>
            <section>
              <h2>Where people drop off</h2>
              <ol className="funnel">
                {stats.funnel.map((f, i) => {
                  const prev = i === 0 ? f.sessions : stats.funnel[i - 1].sessions;
                  return (
                    <li key={f.step}>
                      <span className="funnel__label">{STEP[f.step] ?? f.step}</span>
                      <span className="funnel__bar">
                        <span style={{ width: `${(f.sessions / top) * 100}%` }} />
                      </span>
                      <span className="funnel__n">{f.sessions.toLocaleString()}</span>
                      <span className="funnel__pct">{i === 0 ? '' : `${prev ? Math.round((f.sessions / prev) * 100) : 0}% of the step before`}</span>
                    </li>
                  );
                })}
              </ol>
            </section>
            <div className="stats__cols">
              <section>
                <h2>What people use</h2>
                <table className="stats__table">
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Times</th>
                      <th>Visitors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.events.map((e) => (
                      <tr key={e.name}>
                        <td>{e.name.replace(/_/g, ' ')}</td>
                        <td>{e.n.toLocaleString()}</td>
                        <td>{e.sessions.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <section>
                <h2>Repos opened</h2>
                <table className="stats__table">
                  <thead>
                    <tr>
                      <th>Repo</th>
                      <th>Visitors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.repos.map((r) => (
                      <tr key={r.repo}>
                        <td>{r.repo}</td>
                        <td>{r.sessions.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}
