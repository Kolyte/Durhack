import { Code2, ExternalLink, Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { complexityLevel } from '../audio/composer';
import type { FileInfo } from '../model/repoModel';
import { insightStore, riskOf } from '../state/insight';
import { useStoreSelector } from '../state/store';
import type { RepoMeta } from '../types';

interface Author {
  login: string | null;
  name: string;
  avatar: string | null;
  commits: number;
}

interface FileFacts {
  authors: Author[];
  commits: number;
  moreCommits: boolean;
  lastChange?: { date: string | null; author: string; message: string; url: string | null };
  code: { text: string | null; lines?: number; truncated?: boolean; url?: string | null };
}

const cache = new Map<string, FileFacts>();

/** "3 days ago", "in March 2024". */
function ago(iso: string | null | undefined): string {
  if (!iso) return 'unknown';
  const then = new Date(iso);
  const days = Math.floor((Date.now() - then.getTime()) / 86_400_000);
  if (days < 1) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  return `in ${then.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}`;
}

function riskLabel(r: number): string {
  if (r >= 0.55) return 'High: complex and changed often. A good place for tests and a second reviewer.';
  if (r >= 0.3) return 'Medium: worth keeping an eye on.';
  return 'Low.';
}

/** Who wrote a file, when it last changed and how risky it is, from GitHub; plus its code. */
export function FileHistory({ file, meta }: { file: FileInfo; meta: RepoMeta }) {
  const key = `${meta.repoName}:${file.path}`;
  const [facts, setFacts] = useState<FileFacts | null>(() => cache.get(key) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [codeOpen, setCodeOpen] = useState(false);
  const churn = useStoreSelector(insightStore, (s) => s.churn?.[file.path]);
  const churnReady = useStoreSelector(insightStore, (s) => s.churnState === 'ready');

  useEffect(() => {
    if (cache.has(key)) return;
    let alive = true;
    const q = new URLSearchParams({ repo: meta.repoName, path: file.path, privateRepo: String(!!meta.privateRepo) });
    fetch(`/api/insight/file?${q}`, { credentials: 'same-origin' })
      .then(async (r) => {
        const body = await r.json().catch(() => null);
        if (!r.ok) throw new Error(body?.message ?? 'GitHub is busy right now.');
        if (body?.error === 'sign_in') throw new Error(body.message);
        return body as FileFacts;
      })
      .then((f) => {
        cache.set(key, f);
        if (alive) setFacts(f);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [key, meta.repoName, meta.privateRepo, file.path]);

  const risk = churnReady ? riskOf(file.path, complexityLevel(file.complexity)) : null;
  const top = facts?.authors[0];

  return (
    <>
      <h3 className="panel__title">Who and when</h3>
      {!facts && !error && (
        <p className="note">
          <Loader2 size={13} className="spin" /> Asking GitHub…
        </p>
      )}
      {error && <p className="note">{error}</p>}
      {facts && (
        <div className="facts">
          {top && (
            <p className="facts__row">
              {top.avatar && <img className="facts__avatar" src={`${top.avatar}&s=48`} alt="" width={24} height={24} />}
              <span>
                Mostly written by <b>{top.login ? `@${top.login}` : top.name}</b> ({top.commits} of the last {facts.commits}
                {facts.moreCommits ? '+' : ''} commits)
              </span>
            </p>
          )}
          {facts.authors.length > 1 && (
            <p className="facts__more">Also: {facts.authors.slice(1, 4).map((a) => (a.login ? `@${a.login}` : a.name)).join(', ')}</p>
          )}
          {facts.lastChange && (
            <p className="facts__row">
              <span>
                Last changed <b>{ago(facts.lastChange.date)}</b>
                {facts.lastChange.author && <> by @{facts.lastChange.author}</>}:{' '}
                {facts.lastChange.url ? (
                  <a href={facts.lastChange.url} target="_blank" rel="noopener noreferrer">
                    {facts.lastChange.message}
                  </a>
                ) : (
                  facts.lastChange.message
                )}
              </span>
            </p>
          )}
        </div>
      )}
      {churnReady && (
        <p className="facts__row">
          <span>
            Changed <b>{churn ?? 0}</b> {churn === 1 ? 'time' : 'times'} in the last year. Risk: {riskLabel(risk ?? 0)}
          </span>
        </p>
      )}
      {facts?.code.text != null && (
        <button className="btn btn--ghost btn--block" onClick={() => setCodeOpen(true)}>
          <Code2 size={15} /> Read the code ({facts.code.lines} lines)
        </button>
      )}
      {codeOpen && facts?.code.text != null && (
        <CodeViewer path={file.path} text={facts.code.text} truncated={!!facts.code.truncated} url={facts.code.url ?? null} onClose={() => setCodeOpen(false)} />
      )}
    </>
  );
}

function CodeViewer({ path, text, truncated, url, onClose }: { path: string; text: string; truncated: boolean; url: string | null; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const lines = text.split('\n');
  // Rendered on <body>: inside the inspector (its own layer, with scrolling) the viewer was trapped behind
  // the header and the deck, and clicks around it went to the inspector instead.
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="code-viewer panel" role="dialog" aria-label={`Code of ${path}`} onClick={(e) => e.stopPropagation()}>
        <div className="code-viewer__head">
          <span className="code-viewer__path">{path}</span>
          {url && (
            <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn--ghost">
              GitHub <ExternalLink size={13} />
            </a>
          )}
          <button className="btn btn--icon" onClick={onClose} aria-label="Close code">
            <X size={18} />
          </button>
        </div>
        <pre className="code-viewer__code">
          {lines.map((l, i) => (
            <div key={i} className="code-viewer__line">
              <span className="code-viewer__n" aria-hidden>
                {i + 1}
              </span>
              <span>{l || ' '}</span>
            </div>
          ))}
        </pre>
        {truncated && <p className="note">Only the first {lines.length} lines are shown.</p>}
      </div>
    </div>,
    document.body,
  );
}
