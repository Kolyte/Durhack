import { useEffect, useState } from 'react';
import { apiFetch } from '../api/http';
import { Plans } from '../components/Plans';
import { SiteHeader } from '../components/SiteHeader';
import { Toast } from '../components/Toast';
import { accountStore, initAccount, toast } from '../state/account';
import { useStore } from '../state/store';
import { track } from '../state/track';

interface Team {
  seats: number;
  org: string | null;
  owner: string;
  members: string[];
}

const QUESTIONS: [string, string][] = [
  ['Is the free plan really free?', 'Yes. Any public repo, all three views, the music, risky spots, pull requests and who wrote what. Clips carry a small Sonyx watermark.'],
  ['What can Sonyx see in my private repos?', 'Only the repos you pick when you connect them on GitHub, and only to read them. Private repos are never ranked, shared or shown to anyone else.'],
  ['How does the pull request bot work?', 'Install the Sonyx GitHub App on your repos. Each new pull request gets a comment with a short clip of how it changes the city, and a link to hear it. Later pushes update the same comment.'],
  ['Can I cancel?', 'Any time, from Manage billing. You keep Pro until the end of the period you paid for.'],
];

/** Free, Pro and Team, the questions people ask, and (for team owners) who has a seat. */
export function PricingPage() {
  const { me } = useStore(accountStore);
  useEffect(() => {
    track('pricing_view', 'page', true);
    void initAccount();
  }, []);

  return (
    <>
      <SiteHeader active="pricing" />
      <main className="pricing">
        <h1 className="pricing__title">Hear your code. Share it. Ship with it.</h1>
        <p className="pricing__lead">
          Free gives you the whole city for any public repo. Pro is for people who share clips and work on private code. Team gives every seat Pro and puts a
          clip on every pull request.
        </p>
        <Plans />
        {me.teamOwner && <TeamManager />}
        <section className="pricing__faq">
          <h2>Questions</h2>
          <dl>
            {QUESTIONS.map(([q, a]) => (
              <div key={q}>
                <dt>{q}</dt>
                <dd>{a}</dd>
              </div>
            ))}
          </dl>
        </section>
        {me.admin && (
          <p className="note">
            <a href="/stats.html">See the usage numbers</a>
          </p>
        )}
      </main>
      <Toast />
    </>
  );
}

function TeamManager() {
  const [team, setTeam] = useState<Team | null>(null);
  const [login, setLogin] = useState('');
  const [org, setOrg] = useState('');

  const call = async (path: string, init?: RequestInit) => {
    const res = await apiFetch(path, init);
    const body = (await res.json().catch(() => ({}))) as Team & { message?: string; error?: string };
    if (!res.ok || body.error) return void toast(body.message ?? 'That didn’t work. Try again.');
    setTeam(body);
    setOrg(body.org ?? '');
  };

  useEffect(() => {
    let alive = true;
    apiFetch('/api/team')
      .then((r) => (r.ok ? (r.json() as Promise<Team>) : null))
      .then((t) => {
        if (alive && t) {
          setTeam(t);
          setOrg(t.org ?? '');
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!team) return null;
  const json = { 'Content-Type': 'application/json' };
  return (
    <section className="team panel" id="team">
      <h2>Your team</h2>
      <p className="note">
        {team.members.length + 1} of {team.seats} seats used. Teammates get Pro as soon as they sign in with GitHub.
      </p>
      <ul className="team__list">
        <li>
          @{team.owner} <span className="note">(you)</span>
        </li>
        {team.members.map((m) => (
          <li key={m}>
            @{m}
            <button className="btn btn--ghost btn--sm" onClick={() => void call(`/api/team/members/${encodeURIComponent(m)}`, { method: 'DELETE' })}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form
        className="team__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!login.trim()) return;
          void call('/api/team/members', { method: 'POST', headers: json, body: JSON.stringify({ login: login.trim() }) }).then(() => setLogin(''));
        }}
      >
        <label>
          Add a teammate
          <input value={login} onChange={(e) => setLogin(e.target.value)} placeholder="GitHub username" autoComplete="off" />
        </label>
        <button className="btn btn--accent" type="submit">
          Add
        </button>
      </form>
      <form
        className="team__form"
        onSubmit={(e) => {
          e.preventDefault();
          void call('/api/team/org', { method: 'PUT', headers: json, body: JSON.stringify({ org }) }).then(() => toast('Saved'));
        }}
      >
        <label>
          GitHub organisation for the pull request bot
          <input value={org} onChange={(e) => setOrg(e.target.value)} placeholder="your-org" autoComplete="off" />
        </label>
        <button className="btn btn--ghost" type="submit">
          Save
        </button>
      </form>
    </section>
  );
}
