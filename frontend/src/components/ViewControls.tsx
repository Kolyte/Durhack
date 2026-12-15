import { CircleHelp, History, Route } from 'lucide-react';
import type { MetricOverlay, ViewMode } from '../types';
import { OVERLAY_INFO } from '../visualization/palette';
import type { TourState } from '../visualization/CameraRig';

export function ViewControls({
  mode,
  overlay,
  tour,
  canTour,
  onMode,
  onOverlay,
  onTour,
  onHistory,
  onHowTo,
  embedded = false,
}: {
  mode: ViewMode;
  overlay: MetricOverlay;
  tour: TourState;
  canTour: boolean;
  onMode: (m: ViewMode) => void;
  onOverlay: (o: MetricOverlay) => void;
  onTour: (action: 'start' | 'pause' | 'resume' | 'exit') => void;
  /** Opens the history time-lapse. */
  onHistory?: () => void;
  onHowTo?: () => void;
  /** Rendered inside the mobile sheet rather than as its own floating panel. */
  embedded?: boolean;
}) {
  const info = OVERLAY_INFO[overlay];
  return (
    <section className={`view-controls${embedded ? '' : ' panel'}`} aria-label="View controls">
      <div className="segmented" role="radiogroup" aria-label="Visualisation">
        {(
          [
            ['city', 'Code City'],
            ['galaxy', 'Galaxy'],
            ['tree', 'Code Tree'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="radio" aria-checked={mode === id} className={`segmented__item${mode === id ? ' is-on' : ''}`} onClick={() => onMode(id)}>
            {label}
          </button>
        ))}
      </div>

      <div className="overlay">
        <span className="dock__label">Colour by</span>
        <div className="chips">
          {(Object.keys(OVERLAY_INFO) as MetricOverlay[]).map((o) => (
            <button key={o} className={`chip${overlay === o ? ' is-on' : ''}`} aria-pressed={overlay === o} onClick={() => onOverlay(o)}>
              {OVERLAY_INFO[o].label}
            </button>
          ))}
        </div>
        <div className="legend" aria-hidden>
          <span>{info.low}</span>
          <span className="legend__ramp" />
          <span>{info.high}</span>
        </div>
      </div>

      <div className="tour">
        <span className="dock__label">Guided tour</span>
        {tour === 'off' ? (
          <button className="btn btn--accent" disabled={!canTour} onClick={() => onTour('start')}>
            <Route size={15} /> Start guided tour
          </button>
        ) : (
          <div className="chips">
            <button className={`chip${tour === 'paused' ? ' is-on' : ''}`} onClick={() => onTour(tour === 'running' ? 'pause' : 'resume')}>
              {tour === 'running' ? 'Pause' : 'Resume'}
            </button>
            <button className="chip" onClick={() => onTour('exit')}>
              Exit tour
            </button>
          </div>
        )}
        {onHistory && (
          <button className="btn btn--ghost" disabled={!canTour} onClick={onHistory} title="Watch the codebase grow through its history">
            <History size={15} /> Time-lapse
          </button>
        )}
        {onHowTo && (
          <button className="btn btn--ghost" onClick={onHowTo}>
            <CircleHelp size={15} /> How to read this
          </button>
        )}
      </div>
    </section>
  );
}
