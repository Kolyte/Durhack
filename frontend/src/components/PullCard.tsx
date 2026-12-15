import { X } from 'lucide-react';
import { closePull, insightStore } from '../state/insight';
import { useStore } from '../state/store';

/**
 * An open pull request on the city: changed buildings light up (the "Pull request" colour) and grow or shrink to
 * their new size, new files rise as new buildings. Before / After switches the city (and its music) between the
 * repo as it is and as it would be, so you can hear the difference.
 */
export function PullCard({ onSelect }: { onSelect: (id: string) => void }) {
  const { pull, pullState, pullError, pullAfter } = useStore(insightStore);
  if (pullState === 'idle') return null;
  if (pullState === 'loading') return <div className="pull-card panel">Loading the pull request…</div>;
  if (pullState === 'error' || !pull)
    return (
      <div className="pull-card panel">
        <p>{pullError ?? 'Could not load that pull request.'}</p>
        <button className="btn btn--ghost" onClick={closePull}>
          Close
        </button>
      </div>
    );

  const adds = pull.files.reduce((n, f) => n + f.additions, 0);
  const dels = pull.files.reduce((n, f) => n + f.deletions, 0);
  const top = [...pull.files].sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions)).slice(0, 5);

  return (
    <section className="pull-card panel" aria-label={`Pull request ${pull.number}`}>
      <div className="pull-card__head">
        <div>
          <a className="pull-card__title" href={pull.url ?? undefined} target="_blank" rel="noopener noreferrer">
            #{pull.number} {pull.title}
          </a>
          <div className="pull-card__meta">
            by @{pull.author}, {pull.files.length} {pull.files.length === 1 ? 'file' : 'files'} changed, +{adds} −{dels}
          </div>
        </div>
        <button className="btn btn--icon" onClick={closePull} aria-label="Close pull request">
          <X size={18} />
        </button>
      </div>
      <div className="pull-card__toggle" role="radiogroup" aria-label="Show the city">
        <button role="radio" aria-checked={!pullAfter} className={`deck-key${!pullAfter ? ' is-lit' : ''}`} onClick={() => insightStore.set({ pullAfter: false })}>
          Before
        </button>
        <button role="radio" aria-checked={pullAfter} className={`deck-key${pullAfter ? ' is-lit' : ''}`} onClick={() => insightStore.set({ pullAfter: true })}>
          After
        </button>
      </div>
      <p className="note">Switch and listen: the music follows the city.</p>
      <ul className="pull-card__files">
        {top.map((f) => (
          <li key={f.path}>
            <button className="link" onClick={() => onSelect(f.path)} disabled={f.status === 'removed'}>
              {f.path.split('/').pop()}
            </button>
            <span className={`pull-card__delta pull-card__delta--${f.status}`}>
              {f.status === 'added' ? 'new' : f.status === 'removed' ? 'removed' : `+${f.additions} −${f.deletions}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
