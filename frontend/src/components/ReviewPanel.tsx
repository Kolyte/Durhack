import { useState } from 'react';
import { AlertTriangle, ExternalLink, Eye, EyeOff, GitMerge, GitPullRequest, GitPullRequestClosed, Link2, X } from 'lucide-react';
import { CHANGE_COLORS, changeColorKey, type PullRequest, type ReviewImpact } from '../model/review';
import { reviewStore } from '../state/review';
import { toast } from '../state/account';
import { useStoreSelector } from '../state/store';

const LEGEND: [keyof typeof CHANGE_COLORS, string][] = [
  ['added', 'Added'],
  ['modified', 'Modified'],
  ['renamed', 'Renamed'],
  ['impacted', 'Depends on a change'],
];

function StateBadge({ pr }: { pr: PullRequest }) {
  if (pr.merged) return <span className="pr-state pr-state--merged"><GitMerge size={13} /> Merged</span>;
  if (pr.state === 'closed') return <span className="pr-state pr-state--closed"><GitPullRequestClosed size={13} /> Closed</span>;
  return <span className="pr-state pr-state--open"><GitPullRequest size={13} /> {pr.draft ? 'Draft' : 'Open'}</span>;
}

/**
 * Pull request review: what the PR changes, what depends on those changes (the blast radius),
 * and which changed files deserve the closest look. Clicking a file flies the camera to it.
 */
export function ReviewPanel({
  pr,
  impact,
  onSelect,
  onClose,
  embedded = false,
}: {
  pr: PullRequest;
  impact: ReviewImpact;
  onSelect: (id: string) => void;
  onClose: () => void;
  embedded?: boolean;
}) {
  const highlight = useStoreSelector(reviewStore, (s) => s.highlight);
  const [showAll, setShowAll] = useState(false);
  const list = showAll ? impact.files : impact.files.slice(0, 12);

  const copyLink = async () => {
    const url = `${window.location.origin}/?pr=${encodeURIComponent(`${pr.repo}/pull/${pr.number}`)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('Review link copied: paste it into the PR or your team chat');
    } catch {
      toast(url);
    }
  };

  return (
    <aside className={`review${embedded ? ' review--embedded' : ' panel'}`} aria-label="Pull request review">
      <div className="panel__head">
        <div className="review__head">
          <div className="eyebrow">
            {pr.repo} · #{pr.number}
          </div>
          <h2 className="review__title">{pr.title || `Pull request #${pr.number}`}</h2>
          <div className="review__meta">
            <StateBadge pr={pr} />
            <span>
              {pr.author && <>by @{pr.author} · </>}
              {pr.headRef} → {pr.baseRef}
            </span>
          </div>
        </div>
        {/* On phones the sheet has its own close button; exiting the review is in the actions below. */}
        {!embedded && (
          <button className="btn btn--icon" onClick={onClose} aria-label="Close review">
            <X size={18} />
          </button>
        )}
      </div>

      <dl className="review__stats">
        <div>
          <dt>Files</dt>
          <dd>{pr.changedFiles}</dd>
        </div>
        <div>
          <dt>Lines</dt>
          <dd>
            <span className="add">+{pr.additions}</span> <span className="del">−{pr.deletions}</span>
          </dd>
        </div>
        <div>
          <dt>Blast radius</dt>
          <dd title="Unchanged files on the map that import a changed file">{impact.impacted.size}</dd>
        </div>
        <div>
          <dt>Folders</dt>
          <dd title="Folders touched directly or through the blast radius">{impact.groupsTouched}</dd>
        </div>
      </dl>

      {impact.hotspots > 0 && (
        <p className="review__callout">
          <AlertTriangle size={14} />
          {impact.hotspots === 1 ? '1 change touches a hotspot' : `${impact.hotspots} changes touch hotspots`}: complex or
          widely imported files. Review those first.
        </p>
      )}

      <div className="review__legend">
        {LEGEND.map(([key, label]) => (
          <span key={key} className="review__key">
            <i style={{ background: CHANGE_COLORS[key] }} aria-hidden /> {label}
          </span>
        ))}
      </div>

      <h3 className="panel__title">Changed files, riskiest first</h3>
      <ul className="review__files">
        {list.map((f) => (
          <li key={`${f.status}:${f.path}`}>
            <button
              className="review__file"
              disabled={!f.mapped}
              onClick={() => onSelect(f.path)}
              title={f.mapped ? `Show ${f.path} on the map` : f.status === 'removed' ? 'Removed in this PR' : 'Not on the map (beyond the sampling limit)'}
            >
              <i
                className="review__dot"
                style={{ background: f.status === 'removed' ? 'transparent' : CHANGE_COLORS[changeColorKey(f.status)] }}
                aria-hidden
              />
              <span className="review__path">
                <span className="review__name">{f.path.split('/').pop()}</span>
                <span className="review__dir">{f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '/'}</span>
              </span>
              <span className="review__nums">
                {f.hotspot && <span className="tag tag--warn">hotspot</span>}
                {f.dependents > 0 && <span className="tag" title="Files on the map that import this one">{f.dependents} deps</span>}
                {f.status === 'removed' && <span className="tag">removed</span>}
                <span className="add">+{f.additions}</span>
                <span className="del">−{f.deletions}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {impact.files.length > list.length && (
        <button className="link review__more" onClick={() => setShowAll(true)}>
          Show all {impact.files.length} files
        </button>
      )}
      {impact.unmapped > 0 && (
        <p className="note">
          {impact.unmapped} changed {impact.unmapped === 1 ? 'file isn’t' : 'files aren’t'} on the map (removed, or past the sampling
          limit).
        </p>
      )}

      <div className="review__actions">
        <button className="btn btn--ghost btn--sm" onClick={() => reviewStore.set({ highlight: !highlight })} aria-pressed={highlight}>
          {highlight ? <EyeOff size={14} /> : <Eye size={14} />} {highlight ? 'Show metrics' : 'Show changes'}
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => void copyLink()}>
          <Link2 size={14} /> Copy review link
        </button>
        {embedded && (
          <button className="btn btn--ghost btn--sm" onClick={onClose}>
            <X size={14} /> Exit review
          </button>
        )}
        {pr.url && (
          <a className="btn btn--ghost btn--sm" href={pr.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} /> GitHub
          </a>
        )}
      </div>
    </aside>
  );
}
