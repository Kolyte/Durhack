import { Clapperboard } from 'lucide-react';
import { accountStore } from '../state/account';
import { CLIP, canRecord, recordClip, recorderStore, stopRecording } from '../state/recorder';
import { useStore } from '../state/store';

/** "Record clip" button and the on-screen REC indicator. Free clips carry a watermark; Pro clips don't. */
export function RecordButton({ repoName }: { repoName: string }) {
  const { state } = useStore(recorderStore);
  const { me } = useStore(accountStore);
  if (!canRecord()) return null;
  // canUsePro is also true when billing isn't set up (everything is free then): no watermark either.
  const pro = me.canUsePro;
  const plan = pro ? CLIP.pro : CLIP.free;
  return (
    <button
      className="btn btn--ghost btn--sm"
      disabled={state !== 'idle'}
      onClick={() => void recordClip(repoName, pro)}
      title={`Record a ${plan.seconds}-second video of the scene with its music${pro ? '' : ' (720p, with a Sonyx watermark)'}`}
    >
      <Clapperboard size={14} /> Record clip
    </button>
  );
}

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
