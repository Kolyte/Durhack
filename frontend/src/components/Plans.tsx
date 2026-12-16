import { useState } from 'react';
import { accountStore, manageSubscription, signIn, upgrade } from '../state/account';
import { useStore } from '../state/store';

export const FREE_FEATURES = [
  'Any public GitHub repo',
  'City, Galaxy and Tree, with music',
  'Who wrote each file, risky spots, pull requests',
  'Clips in 720p, 15 seconds, with a Sonyx watermark',
  'Repos up to 96 source files',
];

export const PRO_FEATURES = [
  'Everything in Free',
  'Clips in 1080p or 4K, up to 30 seconds, no watermark',
  'Download the music on its own',
  'A clip of what changed this week, in one click',
  'Your private repos',
  'The pull request bot: a clip on every pull request',
  'Bigger repos: up to 480 source files',
  'Gemini explanations for any file',
];

export const TEAM_FEATURES = [
  'Everything in Pro, for every seat',
  'Private repos for the whole team',
  'The pull request bot on your organisation',
  'Add and remove teammates by GitHub username',
];

/** Free, Pro and Team side by side, with the right action for whoever is looking. */
export function Plans() {
  const { me, busy } = useStore(accountStore);
  const [seats, setSeats] = useState(5);
  const subscribed = !!me.pro;

  return (
    <div className="plans">
      <section className="plan">
        <h3>Free</h3>
        <div className="plan__price">£0</div>
        <ul>
          {FREE_FEATURES.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </section>

      <section className="plan plan--pro">
        <h3>Pro</h3>
        <div className="plan__price">{me.priceLabel || 'Pro'}</div>
        <ul>
          {PRO_FEATURES.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        {subscribed ? (
          <button className="btn btn--ghost btn--block" disabled={busy} onClick={() => manageSubscription()}>
            Manage billing
          </button>
        ) : me.teamSeat ? (
          <p className="note">You have Pro through your team.</p>
        ) : !me.billingEnabled ? (
          <p className="note">Payments aren't set up on this server yet, so everything in Pro is switched on for everyone.</p>
        ) : !me.signInAvailable ? (
          <p className="note">Sign-in with GitHub isn't set up on this server yet.</p>
        ) : me.signedIn ? (
          <button className="btn btn--accent btn--block" disabled={busy} onClick={() => upgrade('pro')}>
            {busy ? 'Opening checkout…' : 'Get Pro'}
          </button>
        ) : (
          <button className="btn btn--accent btn--block" onClick={() => signIn('upgrade')}>
            Sign in with GitHub to get Pro
          </button>
        )}
      </section>

      {me.teamEnabled && (
        <section className="plan">
          <h3>Team</h3>
          <div className="plan__price">{me.teamPriceLabel || 'Per seat'}</div>
          <ul>
            {TEAM_FEATURES.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          {subscribed ? (
            <a className="btn btn--ghost btn--block" href="/pricing.html#team">
              {me.teamOwner ? 'Manage your team' : 'Change plan in Manage billing'}
            </a>
          ) : (
            <>
              <label className="plan__seats">
                Seats
                <input type="number" min={2} max={100} value={seats} onChange={(e) => setSeats(Math.min(100, Math.max(2, Number(e.target.value) || 2)))} />
              </label>
              {me.signedIn ? (
                <button className="btn btn--accent btn--block" disabled={busy} onClick={() => upgrade('team', seats)}>
                  {busy ? 'Opening checkout…' : `Get Team for ${seats}`}
                </button>
              ) : (
                <button className="btn btn--accent btn--block" onClick={() => signIn('upgrade')}>
                  Sign in with GitHub to get Team
                </button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
