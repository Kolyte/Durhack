import { Compass, Keyboard, Route, X } from 'lucide-react';
import { useEffect } from 'react';
import { markSeen } from '../state/howto';
import type { ViewMode } from '../types';

/**
 * "How to read this": a one-card legend for the current view, with tiny drawings. Opens by itself
 * the first time someone opens a repo, and from the "?" button any time after.
 */

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Small drawings for the legend (24 × 24). */
const ICONS = {
  height: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <rect x="3" y="13" width="5" height="8" {...stroke} />
      <rect x="10" y="7" width="5" height="14" {...stroke} />
      <rect x="17" y="2" width="4" height="19" {...stroke} />
    </svg>
  ),
  shape: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <rect x="2" y="12" width="6" height="9" {...stroke} />
      <path d="M11 21V10h5v11M12 10V7h3v3" {...stroke} />
      <path d="M18 21V9l2-2 2 2v12M20 7V2" {...stroke} />
    </svg>
  ),
  cable: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <rect x="2" y="14" width="5" height="7" {...stroke} />
      <rect x="17" y="12" width="5" height="9" {...stroke} />
      <path d="M4.5 14C6 4 18 3 19.5 12" {...stroke} strokeDasharray="2 2" />
      <circle cx="12" cy="6.4" r="1.6" fill="currentColor" />
    </svg>
  ),
  color: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <rect x="2" y="9" width="20" height="6" rx="3" {...stroke} />
      <circle cx="6" cy="12" r="1.5" fill="#2dd4bf" />
      <circle cx="12" cy="12" r="1.5" fill="#a78bfa" />
      <circle cx="18" cy="12" r="1.5" fill="#f472b6" />
    </svg>
  ),
  beacon: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <rect x="7" y="10" width="10" height="11" {...stroke} />
      <path d="M12 10V5" {...stroke} />
      <circle cx="12" cy="4" r="2" fill="currentColor" />
    </svg>
  ),
  folder: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M2 18l10 4 10-4-10-4z" {...stroke} />
      <rect x="7" y="10" width="3" height="7" {...stroke} />
      <rect x="13" y="8" width="3" height="9" {...stroke} />
    </svg>
  ),
  music: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M9 18V5l11-2v13" {...stroke} />
      <circle cx="6.5" cy="18" r="2.5" {...stroke} />
      <circle cx="17.5" cy="16" r="2.5" {...stroke} />
    </svg>
  ),
  planet: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="5" {...stroke} />
      <ellipse cx="12" cy="12" rx="10" ry="3" {...stroke} />
    </svg>
  ),
  sun: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="4" fill="currentColor" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" {...stroke} />
    </svg>
  ),
  moons: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="4" {...stroke} />
      <circle cx="12" cy="12" r="8.5" {...stroke} strokeDasharray="1.5 3" />
      <circle cx="20.5" cy="12" r="1.6" fill="currentColor" />
      <circle cx="6" cy="6" r="1.2" fill="currentColor" />
    </svg>
  ),
  branch: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M12 22V12M12 14l-6-6M12 12l5-7" {...stroke} />
      <circle cx="6" cy="7" r="2" fill="currentColor" />
      <circle cx="17" cy="4" r="2" fill="currentColor" />
    </svg>
  ),
};

type Row = [keyof typeof ICONS, string, string];
const ROWS: Record<ViewMode, Row[]> = {
  city: [
    ['height', 'Height', 'Taller buildings are bigger files: more lines of code.'],
    ['shape', 'Architecture', 'Simple code is a low brick block; complex code a glass tower; the most complex an Art Deco skyscraper with a spire.'],
    ['folder', 'Districts', 'Each folder is a district with its own colour.'],
    ['cable', 'Cables', 'A cable joins two files when one uses the other. The moving light follows the melody from file to file.'],
    ['color', 'Glowing windows', 'Window colour is the overlay you pick (complexity, size, links, concurrency): see the scale under "Colour by".'],
    ['beacon', 'Rooftop beacon', 'The file runs code in parallel (async, threads, workers).'],
  ],
  galaxy: [
    ['sun', 'Stars', 'Each folder is a star with its files in orbit.'],
    ['planet', 'Planets', 'Each file is a planet: bigger means more code. Rings, moons and gas giants show complexity.'],
    ['cable', 'Light trails', 'A trail joins two files when one uses the other. The moving light follows the melody.'],
    ['moons', 'Library moons', 'Small moons around package.json, pom.xml and friends are the libraries the project uses (hover one for its name).'],
    ['color', 'Colour', 'Planet glow is the overlay you pick under "Colour by".'],
  ],
  tree: [
    ['branch', 'Branches', 'Each folder is a branch, thicker for more code.'],
    ['planet', 'Fruits', 'Each file is a fruit hanging from its folder: bigger fruit, more code. Plums are simple code, apples moderate, pears complex, pomegranates very complex; modules are big oranges, tests lemons, docs figs, config acorns.'],
    ['cable', 'Threads', 'A thread joins two files when one uses the other. The moving light follows the melody.'],
    ['color', 'Colour', 'Fruit colour is the overlay you pick under "Colour by".'],
  ],
};

export function HowToRead({
  open,
  mode,
  onClose,
  onTour,
  onWalk,
  onShortcuts,
}: {
  open: boolean;
  mode: ViewMode;
  onClose: () => void;
  onTour?: () => void;
  /** Replays the walkthrough (camera flies to each thing it explains). */
  onWalk?: () => void;
  onShortcuts?: () => void;
}) {
  // Marked as seen when it's closed (not when it opens): the page can re-mount while a repo loads.
  const close = () => {
    markSeen();
    onClose();
  };
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      markSeen();
      onClose();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="howto-title" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal__card panel howto">
        <button className="btn btn--icon modal__close" onClick={close} aria-label="Close">
          <X size={18} />
        </button>
        <h2 id="howto-title" className="modal__title">
          How to read this
        </h2>
        <p className="howto__lead">Your repository, drawn as a {mode === 'city' ? 'city' : mode === 'galaxy' ? 'galaxy' : 'tree'} and played as music.</p>
        <ul className="howto__rows">
          {[...ROWS[mode], ['music', 'Music', 'Every file plays its own notes: bigger files hold longer notes, complex files jump around more, each folder has its own instrument.'] as Row].map(
            ([icon, title, text]) => (
              <li key={title}>
                <span className="howto__icon">{ICONS[icon]}</span>
                <span>
                  <strong>{title}</strong> {text}
                </span>
              </li>
            ),
          )}
        </ul>
        <div className="howto__actions">
          {onWalk && (
            <button
              className="btn btn--primary"
              onClick={() => {
                close();
                onWalk();
              }}
            >
              <Compass size={16} /> Show me around
            </button>
          )}
          {onTour && (
            <button
              className={onWalk ? 'btn btn--ghost' : 'btn btn--primary'}
              onClick={() => {
                close();
                onTour();
              }}
            >
              <Route size={16} /> Take the guided tour
            </button>
          )}
          {onShortcuts && (
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => {
                markSeen();
                onShortcuts();
              }}
            >
              <Keyboard size={14} /> Keyboard shortcuts
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
