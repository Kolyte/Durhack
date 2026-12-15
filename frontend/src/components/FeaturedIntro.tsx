import { X } from 'lucide-react';
import { useState } from 'react';
import { audioEngine, engineStore } from '../audio/AudioEngine';
import { useStoreSelector } from '../state/store';
import { track } from '../state/track';

/** Featured repos open on the first visit, best known first (the backend keeps them analysed). */
export interface Featured {
  repo: string;
  ready: boolean;
}

/**
 * First visit: Sonyx opens on a famous repo that is already analysed, so there's a city on screen straight away.
 * This card says what you're looking at and offers the two next steps: listen, or open your own repo.
 */
export function FeaturedIntro({ repo, others, onOpen, onClose }: { repo: string; others: string[]; onOpen: (repo: string) => void; onClose: () => void }) {
  const [value, setValue] = useState('');
  const playing = useStoreSelector(engineStore, (e) => e.playing);

  return (
    <section className="intro panel" aria-label="Welcome">
      <button className="btn btn--icon intro__close" onClick={onClose} aria-label="Close">
        <X size={18} />
      </button>
      <p className="intro__kicker">This is {repo}, as a city.</p>
      <h1 className="intro__title">Every building is a file. Every folder plays an instrument.</h1>
      {!playing && (
        <button
          className="deck-key deck-key--play deck-key--wide"
          onClick={async () => {
            track('play', 'intro', true);
            await audioEngine.unlock();
            if (engineStore.get().mode === 'composition') audioEngine.start();
          }}
        >
          <svg width="18" height="20" viewBox="0 0 24 26" aria-hidden>
            <path d="M5 2 L22 13 L5 24 Z" fill="currentColor" />
          </svg>
          Press play
        </button>
      )}
      <form
        className="intro__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onOpen(value.trim());
        }}
      >
        <label htmlFor="intro-repo">Or hear your own repo</label>
        <div className="intro__row">
          <input id="intro-repo" value={value} onChange={(e) => setValue(e.target.value)} placeholder="owner/name or a GitHub link" autoComplete="off" spellCheck={false} />
          <button className="btn btn--accent" type="submit" disabled={!value.trim()}>
            Open
          </button>
        </div>
      </form>
      {others.length > 0 && (
        <p className="intro__others">
          Or try{' '}
          {others.slice(0, 4).map((r, i) => (
            <span key={r}>
              {i > 0 && ', '}
              <button
                className="link"
                onClick={() => {
                  track('featured_open', r);
                  onOpen(r);
                }}
              >
                {r}
              </button>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
