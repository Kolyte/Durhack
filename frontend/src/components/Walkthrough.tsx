import { useEffect } from 'react';
import { endWalkthrough, walkStore, walkTo } from '../state/walkthrough';
import { useStore } from '../state/store';

/**
 * The walkthrough's card: one short step at a time while the camera flies to what it describes.
 * Arrow keys step through, Esc closes. Closing at any point counts as seen.
 */
export function Walkthrough({ onTour }: { onTour?: () => void }) {
  const { step, steps, free } = useStore(walkStore);
  const current = steps[step];
  const last = step === steps.length - 1;

  useEffect(() => {
    if (step < 0) return;
    const onKey = (e: KeyboardEvent) => {
      // Leave typing alone (the search box uses the arrow keys too).
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (e.key === 'Escape') endWalkthrough();
      else if (e.key === 'ArrowRight') walkTo(step + 1);
      else if (e.key === 'ArrowLeft' && step > 0) walkTo(step - 1);
      else return;
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [step]);

  if (step < 0 || !current) return null;
  return (
    <section className="walk" role="dialog" aria-label="A quick look around" aria-live="polite">
      <div className="walk__screen" aria-hidden>
        {String(step + 1).padStart(2, '0')}
        <span>/{String(steps.length).padStart(2, '0')}</span>
      </div>
      <div className="walk__text">
        <h2>{current.title}</h2>
        <p>{current.body}</p>
        {free && (
          <button type="button" className="walk__refocus" onClick={() => walkTo(step)}>
            Show me again
          </button>
        )}
      </div>
      <div className="walk__keys">
        <button type="button" className="walk__skip" onClick={endWalkthrough}>
          {last ? 'Close' : 'Skip'}
        </button>
        {step > 0 && (
          <button type="button" className="deck-key" onClick={() => walkTo(step - 1)}>
            Back
          </button>
        )}
        {last && onTour ? (
          <button
            type="button"
            className="deck-key walk__next"
            onClick={() => {
              endWalkthrough();
              onTour();
            }}
          >
            Start the tour
          </button>
        ) : (
          <button type="button" className="deck-key walk__next" onClick={() => walkTo(step + 1)} autoFocus>
            {last ? 'Done' : 'Next'}
          </button>
        )}
      </div>
    </section>
  );
}
