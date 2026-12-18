import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardCopy,
  ExternalLink,
  Eye,
  EyeOff,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  Link2,
  QrCode,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { CHANGE_COLORS, changeColorKey, type PullRequest, type ReviewFile, type ReviewImpact } from '../model/review';
import { computeReviewBrief } from '../model/reviewBrief';
import { parseCodeowners, suggestReviewers } from '../model/codeowners';
import { minutesLabel, reviewSummaryMarkdown } from '../model/reviewSummary';
import type { RepoModel } from '../model/repoModel';
import { reviewStore } from '../state/review';
import { toast } from '../state/account';
import { useStoreSelector } from '../state/store';
import { QrDialog } from './QrDialog';

const LEGEND: [keyof typeof CHANGE_COLORS, string][] = [
  ['added', 'Added'],
  ['modified', 'Modified'],
  ['renamed', 'Renamed'],
  ['impacted', 'Depends on a change'],
];

const RISK = {
  low: { label: 'Low risk', icon: ShieldCheck },
  medium: { label: 'Medium risk', icon: AlertTriangle },
  high: { label: 'High risk', icon: ShieldAlert },
} as const;

type Order = 'reading' | 'risk';

function StateBadge({ pr }: { pr: PullRequest }) {
  if (pr.merged) return <span className="pr-state pr-state--merged"><GitMerge size={13} /> Merged</span>;
  if (pr.state === 'closed') return <span className="pr-state pr-state--closed"><GitPullRequestClosed size={13} /> Closed</span>;
  return <span className="pr-state pr-state--open"><GitPullRequest size={13} /> {pr.draft ? 'Draft' : 'Open'}</span>;
}

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast("Couldn't copy: your browser blocked the clipboard");
  }
}

/**
 * Pull request review: how big and risky the PR is, the order to read it in, who should review it,
 * what depends on the changes (the blast radius), and whether it should be split.
 * Clicking a file flies the camera to it.
 */
export function ReviewPanel({
  pr,
  impact,
  model,
  onSelect,
  onClose,
  embedded = false,
}: {
  pr: PullRequest;
  impact: ReviewImpact;
  model: RepoModel;
  onSelect: (id: string) => void;
  onClose: () => void;
  embedded?: boolean;
}) {
  const highlight = useStoreSelector(reviewStore, (s) => s.highlight);
  const [showAll, setShowAll] = useState(false);
  const [order, setOrder] = useState<Order>('reading');
  const [qrOpen, setQrOpen] = useState(false);

  const brief = useMemo(() => computeReviewBrief(model, impact), [model, impact]);
  const owners = useMemo(() => {
    if (!pr.codeowners) return null;
    const rules = parseCodeowners(pr.codeowners);
    const changed = impact.files.filter((f) => f.status !== 'removed').map((f) => f.path);
    return suggestReviewers(rules, changed, impact.impacted, pr.author);
  }, [pr, impact]);

  const byPath = useMemo(() => new Map(impact.files.map((f) => [f.path, f])), [impact]);
  const ordered: ReviewFile[] = order === 'risk' ? impact.files : brief.readingOrder.map((p) => byPath.get(p)!).filter(Boolean);
  const list = showAll ? ordered : ordered.slice(0, 12);
  const link = `${window.location.origin}/?pr=${encodeURIComponent(`${pr.repo}/pull/${pr.number}`).replace(/%2F/g, '/')}`;
  const Risk = RISK[brief.risk];

  return (
    <aside className={`review${embedded ? ' review--embedded' : ' panel'}`} aria-label="Pull request review">
      <div className="panel__head">
        <div className="review__head">
          <h2 className="review__title">{pr.title || `Pull request ${pr.number}`}</h2>
          <div className="review__meta">
            <StateBadge pr={pr} />
          </div>
          {/* A drawing title block: what this sheet is, and where it comes from. */}
          <dl className="review__block">
            <div>
              <dt>Pull request</dt>
              <dd>
                {pr.repo} #{pr.number}
              </dd>
            </div>
            <div>
              <dt>Author</dt>
              <dd>{pr.author ? `@${pr.author}` : 'Unknown'}</dd>
            </div>
            <div className="review__block-wide">
              <dt>Merging</dt>
              <dd>
                {pr.headRef} into {pr.baseRef}
              </dd>
            </div>
          </dl>
        </div>
        {/* On phones the sheet has its own close button; exiting the review is in the actions below. */}
        {!embedded && (
          <button className="btn btn--icon" onClick={onClose} aria-label="Close review">
            <X size={18} />
          </button>
        )}
      </div>

      <section className={`brief brief--${brief.risk}`} aria-label="Review brief">
        <div className="brief__top">
          <span className="brief__risk">
            <Risk.icon size={15} /> {Risk.label}
          </span>
          <span className="brief__effort" title="Focused review at 300–500 lines an hour (lockfiles and generated files left out)">
            {minutesLabel(brief.minutes)} for {brief.lines.toLocaleString()} lines
          </span>
        </div>
        <ul className="brief__reasons">
          {brief.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        {brief.generatedLines > 0 && (
          <p className="brief__note">{brief.generatedLines.toLocaleString()} lines in lockfiles and generated files not counted.</p>
        )}
      </section>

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
          <dt>Blast</dt>
          <dd title="Unchanged files on the map that import a changed file">{impact.impacted.size}</dd>
        </div>
        <div>
          <dt>Folders</dt>
          <dd title="Folders touched directly or through the blast radius">{impact.groupsTouched}</dd>
        </div>
      </dl>

      {brief.suggestSplit && (
        <div className="review__callout review__callout--split">
          <Scissors size={14} />
          <div>
            <strong>Could be {brief.parts.length} smaller PRs.</strong> These groups of changes don't import each other:
            <ul>
              {brief.parts.slice(0, 5).map((p) => (
                <li key={p.label + p.paths[0]}>
                  <code>{p.label}</code>: {p.paths.length} {p.paths.length === 1 ? 'file' : 'files'}, {p.lines} lines
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <h3 className="panel__title review__section">
        <Users size={13} /> Who should review
      </h3>
      {owners && owners.reviewers.length > 0 ? (
        <>
          <ul className="review__owners">
            {owners.reviewers.slice(0, 6).map((r) => (
              <li key={r.owner} className={r.changed > 0 ? '' : 'is-affected'}>
                <span className="review__owner">{r.owner}</span>
                <span className="review__why">
                  {r.changed > 0
                    ? `owns ${r.changed} changed ${r.changed === 1 ? 'file' : 'files'}`
                    : `owns ${r.affected} ${r.affected === 1 ? 'file' : 'files'} that could break`}
                </span>
              </li>
            ))}
          </ul>
          {owners.reviewers.some((r) => r.changed === 0) && (
            <p className="note">Lavender owners aren't requested by CODEOWNERS, but their code imports what this PR changes.</p>
          )}
          {owners.unowned > 0 && (
            <p className="note">
              {owners.unowned} changed {owners.unowned === 1 ? 'file has' : 'files have'} no owner in <code>{pr.codeownersPath}</code>.
            </p>
          )}
        </>
      ) : (
        <p className="note">
          {pr.codeowners
            ? 'No owners match these files.'
            : 'Add a CODEOWNERS file to the repo to get reviewer suggestions, including owners of the code this PR could break.'}
        </p>
      )}

      <div className="review__legend">
        {LEGEND.map(([key, label]) => (
          <span key={key} className="review__key">
            <i style={{ background: CHANGE_COLORS[key] }} aria-hidden /> {label}
          </span>
        ))}
      </div>

      <div className="review__listhead">
        <h3 className="panel__title">Changed files</h3>
        <div className="segmented segmented--sm" role="radiogroup" aria-label="Order">
          {(
            [
              ['reading', 'Reading order'],
              ['risk', 'Riskiest first'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="radio"
              aria-checked={order === id}
              className={`segmented__item${order === id ? ' is-on' : ''}`}
              onClick={() => setOrder(id)}
              title={id === 'reading' ? 'Files the other changes build on come first' : 'Hotspots and widely imported files first'}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <ol className="review__files">
        {list.map((f, i) => (
          <li key={`${f.status}:${f.path}`}>
            <button
              className="review__file"
              disabled={!f.mapped}
              onClick={() => onSelect(f.path)}
              title={f.mapped ? `Show ${f.path} on the map` : f.status === 'removed' ? 'Removed in this PR' : 'Not on the map (beyond the sampling limit)'}
            >
              {order === 'reading' && <span className="review__step">{i + 1}</span>}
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
      </ol>
      {ordered.length > list.length && (
        <button className="link review__more" onClick={() => setShowAll(true)}>
          Show all {ordered.length} files
        </button>
      )}
      {impact.unmapped > 0 && (
        <p className="note">
          {impact.unmapped} changed {impact.unmapped === 1 ? 'file isn’t' : 'files aren’t'} on the map (removed, or past the sampling
          limit).
        </p>
      )}

      <div className="review__actions">
        <button
          className="btn btn--primary btn--sm"
          onClick={() =>
            void copy(
              reviewSummaryMarkdown(pr, impact, brief, owners?.reviewers ?? [], link),
              'Review brief copied as Markdown: paste it as a PR comment',
            )
          }
        >
          <ClipboardCopy size={14} /> Copy brief
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => void copy(link, 'Review link copied')}>
          <Link2 size={14} /> Copy link
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => setQrOpen(true)}>
          <QrCode size={14} /> QR code
        </button>
        {qrOpen && (
          <QrDialog
            url={link}
            title={`${pr.repo} #${pr.number}`}
            subtitle={`Scan to review "${pr.title}" on the map.`}
            onClose={() => setQrOpen(false)}
          />
        )}
        <button className="btn btn--ghost btn--sm" onClick={() => reviewStore.set({ highlight: !highlight })} aria-pressed={highlight}>
          {highlight ? <EyeOff size={14} /> : <Eye size={14} />} {highlight ? 'Show metrics' : 'Show changes'}
        </button>
        {pr.url && (
          <a className="btn btn--ghost btn--sm" href={pr.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} /> GitHub
          </a>
        )}
        {embedded && (
          <button className="btn btn--ghost btn--sm" onClick={onClose}>
            <X size={14} /> Exit review
          </button>
        )}
      </div>
    </aside>
  );
}
