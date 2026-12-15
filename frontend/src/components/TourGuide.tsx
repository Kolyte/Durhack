import { Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import * as Tone from 'tone';
import { audioEngine, engineStore } from '../audio/AudioEngine';
import { voiceForGroup } from '../audio/composer';
import { PRESETS, voiceName } from '../audio/presets';
import { sectionCaption, type Caption } from '../model/narration';
import type { RepoModel } from '../model/repoModel';
import { useStore } from '../state/store';
import type { ViewMode } from '../types';
import type { TourState } from '../visualization/CameraRig';

type Action = 'pause' | 'resume' | 'exit';

const NARRATE_KEY = 'sonyx.narrate';
const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
const readNarrate = () => {
  try {
    return localStorage.getItem(NARRATE_KEY) === '1';
  } catch {
    return false;
  }
};

/** Reads a caption aloud, turning the music down while it speaks. */
function speak(c: Caption) {
  if (!canSpeak) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance([c.headline, ...c.body].join('. ').replace(/\.\./g, '.'));
  u.rate = 1.02;
  u.lang = 'en-GB';
  const dest = Tone.getDestination().volume;
  const restore = () => dest.rampTo(0, 0.6);
  u.onstart = () => dest.rampTo(-9, 0.4);
  u.onend = restore;
  u.onerror = restore;
  synth.speak(u);
}

/**
 * On-screen guide for the tour: which stop you are on, what it shows in plain words, how far
 * through it the music is, and touch-friendly controls (prev / next / jump to any stop), so the tour
 * does not depend on a keyboard. Optionally reads each stop aloud.
 */
export function TourGuide({
  tour,
  onTour,
  model,
  mode,
  compact = false,
}: {
  tour: TourState;
  onTour: (a: Action) => void;
  model: RepoModel;
  mode: ViewMode;
  compact?: boolean;
}) {
  const s = useStore(engineStore);
  const section = s.sections[s.sectionIndex];
  const [narrate, setNarrate] = useState(readNarrate);
  const [expanded, setExpanded] = useState(!compact);

  const caption = useMemo(() => {
    if (!section) return null;
    const preset = PRESETS[s.preset];
    const group = section.groupKey ? model.groupIndex.get(section.groupKey) : undefined;
    const instrument = group ? voiceName(s.preset, voiceForGroup(preset, group.index, s.variant, s.rotation)) : undefined;
    return sectionCaption(section, model, mode, instrument);
  }, [section, model, mode, s.preset, s.variant, s.rotation]);

  // Read each new stop aloud (when switched on and the tour is moving).
  useEffect(() => {
    if (narrate && tour === 'running' && caption) speak(caption);
  }, [narrate, tour, caption]);
  useEffect(() => {
    if (tour === 'off' && canSpeak) window.speechSynthesis.cancel();
  }, [tour]);
  useEffect(() => () => void (canSpeak && window.speechSynthesis.cancel()), []);

  if (tour === 'off' || !section || !caption) return null;

  const n = s.sections.length;
  const progress = Math.min(1, (s.barInSection + 1) / Math.max(1, section.bars));
  // Picking a stop while paused means "take me there", so the tour carries on from it.
  const go = (i: number) => {
    audioEngine.jumpToSection(i);
    if (tour === 'paused') onTour('resume');
  };
  const toggleNarrate = () => {
    const next = !narrate;
    setNarrate(next);
    try {
      localStorage.setItem(NARRATE_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (!next && canSpeak) window.speechSynthesis.cancel();
    else if (next) speak(caption);
  };

  return (
    <section className={`tour-guide panel${compact ? ' tour-guide--compact' : ''}`} aria-label="Guided tour" aria-live="polite">
      <div className="tour-guide__head">
        <span className="eyebrow">
          Tour · stop {s.sectionIndex + 1} of {n}
          {tour === 'paused' && <span className="tour-guide__paused"> · paused</span>}
        </span>
        <span className="tour-guide__tools">
          {canSpeak && (
            <button
              className={`btn btn--icon${narrate ? ' is-on' : ''}`}
              onClick={toggleNarrate}
              aria-pressed={narrate}
              aria-label={narrate ? 'Stop reading aloud' : 'Read each stop aloud'}
              title={narrate ? 'Stop reading aloud' : 'Read each stop aloud'}
            >
              {narrate ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
          )}
          {!compact && (
            <button className="btn btn--icon" onClick={() => onTour('exit')} aria-label="Exit tour">
              <X size={18} />
            </button>
          )}
        </span>
      </div>
      <h2 className="tour-guide__title">{caption.headline}</h2>
      <div className="tour-guide__progress" aria-hidden>
        <div className="tour-guide__progress-bar" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      {expanded ? (
        <div className="tour-guide__caption">
          {caption.body.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : (
        <button className="tour-guide__more" onClick={() => setExpanded(true)}>
          {caption.body[0]} <span>More</span>
        </button>
      )}
      {!compact && (
        <div className="tour-guide__nav">
          <button className="btn btn--nav" onClick={() => go(s.sectionIndex - 1)} aria-label="Previous stop">
            ‹
          </button>
          <div className="tour-guide__dots" role="tablist" aria-label="Tour stops">
            {s.sections.map((sec, i) => (
              <button
                key={`${sec.kind}-${sec.groupKey ?? i}`}
                role="tab"
                aria-selected={i === s.sectionIndex}
                aria-label={`Stop ${i + 1}: ${sec.title}`}
                title={sec.title}
                className={`tour-dot${i === s.sectionIndex ? ' is-on' : ''}${sec.kind !== 'directory' ? ' tour-dot--special' : ''}`}
                onClick={() => go(i)}
              />
            ))}
          </div>
          <button className="btn btn--nav" onClick={() => go(s.sectionIndex + 1)} aria-label="Next stop">
            ›
          </button>
          {tour === 'running' ? (
            <button className="chip" onClick={() => onTour('pause')}>
              Pause
            </button>
          ) : (
            <button className="chip is-on" onClick={() => onTour('resume')}>
              Resume
            </button>
          )}
        </div>
      )}
      {compact && (
        <div className="tour-guide__nav">
          <button className="btn btn--nav" onClick={() => go(s.sectionIndex - 1)} aria-label="Previous stop">
            ‹
          </button>
          <span className="tour-guide__count">{s.sections[s.sectionIndex]?.title}</span>
          <button className="btn btn--nav" onClick={() => go(s.sectionIndex + 1)} aria-label="Next stop">
            ›
          </button>
        </div>
      )}
    </section>
  );
}
