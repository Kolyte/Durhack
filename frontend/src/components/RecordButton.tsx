/** The on-screen REC indicator while a clip or the music is being recorded (started from the deck's Share drawer). */
import { recorderStore, stopRecording } from '../state/recorder';
import { useStore } from '../state/store';

export function RecordingIndicator() {
  const { state, elapsed, length } = useStore(recorderStore);
  if (state === 'idle') return null;
  return (
    <div className="rec panel" role="status">
      {state === 'recording' ? (
        <>
          <span className="rec__dot" aria-hidden />
          REC {Math.max(0, Math.ceil(length - elapsed))}s
          <button className="btn btn--ghost btn--sm" onClick={stopRecording}>
            Stop
          </button>
        </>
      ) : (
        'Saving clip…'
      )}
    </div>
  );
}
