import { useEffect, useState } from 'react';
import { audioEngine, engineStore } from '../../audio/AudioEngine';
import { complexityLevel, voiceForGroup } from '../../audio/composer';
import { LAYERS, PRESETS, voiceName, type LayerId, type PresetId } from '../../audio/presets';
import { DNA_LABELS, sonyxScore, type CodeDna } from '../../model/codeDna';
import type { RepoModel } from '../../model/repoModel';
import { accountStore, openPricing, toast } from '../../state/account';
import { closeHistory, openHistory, historyStore } from '../../state/history';
import { insightStore, loadChurn, loadPulls, openPull, topRisks } from '../../state/insight';
import { CLIP, canRecord, recordAudio, recordClip, recorderStore } from '../../state/recorder';
import { useStore, useStoreSelector } from '../../state/store';
import { track } from '../../state/track';
import type { MetricOverlay, RepoMeta, ViewMode } from '../../types';
import type { TourState } from '../../visualization/CameraRig';
import { OVERLAY_INFO } from '../../visualization/palette';
import { Knob } from './Knob';

export type Drawer = 'sound' | 'share' | 'repo' | 'view';

const LAYER_LABELS: Record<LayerId, string> = { pad: 'Pad', lead: 'Lead', arp: 'Arp', bass: 'Bass', drums: 'Drums' };
const VIEWS: [ViewMode, string][] = [
  ['city', 'City'],
  ['galaxy', 'Galaxy'],
  ['tree', 'Tree'],
];

interface DeckProps {
  model: RepoModel;
  meta: RepoMeta | null;
  dna: CodeDna;
  mode: ViewMode;
  overlay: MetricOverlay;
  tour: TourState;
  canTour: boolean;
  analysing: boolean;
  status: string;
  progress: number | null;
  compact: boolean;
  drawer: Drawer | null;
  onDrawer: (d: Drawer | null) => void;
  onMode: (m: ViewMode) => void;
  onOverlay: (o: MetricOverlay) => void;
  onTour: (a: 'start' | 'pause' | 'resume' | 'exit') => void;
  onHistory: () => void;
  onHowTo: () => void;
  onLoadMore: () => void;
  onSelect: (id: string) => void;
}

/**
 * The player, built like a piece of music gear: a big play key, a small screen with what's playing, keys for
 * the view and the tour, and three function keys (Sound, Share, Repo) that open a drawer above the deck.
 * On phones the same deck shrinks to the play key, the screen and the function keys.
 */
export function Deck(p: DeckProps) {
  const s = useStore(engineStore);
  const section = s.sections[s.sectionIndex];
  const pull = useStoreSelector(insightStore, (x) => x.pull);
  const overlays = (Object.keys(OVERLAY_INFO) as MetricOverlay[]).filter((o) => o !== 'change' || pull);
  const keys: [Drawer, string][] = p.compact
    ? [
        ['view', 'View'],
        ['sound', 'Sound'],
        ['share', 'Share'],
        ['repo', 'Repo'],
      ]
    : [
        ['sound', 'Sound'],
        ['share', 'Share'],
        ['repo', 'Repo'],
      ];

  return (
    <div className={`deck-wrap${p.compact ? ' deck-wrap--compact' : ''}`}>
      {p.drawer && (
        <div className="drawer" role="dialog" aria-label={`${p.drawer} controls`}>
          {p.drawer === 'view' && <ViewDrawer {...p} overlays={overlays} />}
          {p.drawer === 'sound' && <SoundDrawer model={p.model} />}
          {p.drawer === 'share' && <ShareDrawer meta={p.meta} dna={p.dna} model={p.model} />}
          {p.drawer === 'repo' && <RepoDrawer {...p} />}
        </div>
      )}
      <section className="deck" aria-label="Player">
        <div className="deck__transport">
          <button
            className="deck-key deck-key--play"
            onClick={() => {
              if (!s.playing) track('play', undefined, true);
              void audioEngine.togglePlay();
            }}
            aria-label={s.playing ? 'Pause' : 'Play'}
          >
            {s.playing ? (
              <svg width="22" height="24" viewBox="0 0 22 24" aria-hidden>
                <rect x="2" y="2" width="6" height="20" fill="currentColor" />
                <rect x="14" y="2" width="6" height="20" fill="currentColor" />
              </svg>
            ) : (
              <svg width="24" height="26" viewBox="0 0 24 26" aria-hidden>
                <path d="M5 2 L22 13 L5 24 Z" fill="currentColor" />
              </svg>
            )}
          </button>
          {!p.compact && (
            <button className="deck-key deck-key--small" onClick={() => audioEngine.setMuted(!s.muted)} aria-pressed={s.muted}>
              {s.muted ? 'Unmute' : 'Mute'}
            </button>
          )}
        </div>

        <div className="lcd" aria-live="polite">
          <div className="lcd__chord">
            {s.chord || '—'}
            {s.phase !== 'normal' && <span className="lcd__tag">{s.phase === 'drop' ? 'drop' : 'breakdown'}</span>}
          </div>
          <div className="lcd__line">
            {p.analysing
              ? `${p.status}${p.progress != null ? ` ${Math.round(p.progress * 100)}%` : ''}`
              : section
                ? section.title
                : s.playing
                  ? PRESETS[s.preset].label
                  : 'Press play'}
          </div>
          {!p.compact && <div className="lcd__sub">{PRESETS[s.preset].label}, {s.tempo} bpm</div>}
        </div>

        {!p.compact && (
          <>
            <div className="deck__group" role="radiogroup" aria-label="View">
              {VIEWS.map(([id, label]) => (
                <button
                  key={id}
                  role="radio"
                  aria-checked={p.mode === id}
                  className={`deck-key${p.mode === id ? ' is-lit' : ''}`}
                  onClick={() => {
                    track(`view_${id}` as const);
                    p.onMode(id);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <label className="deck__select">
              <span>Colour</span>
              <select
                value={p.overlay}
                onChange={(e) => {
                  const o = e.target.value as MetricOverlay;
                  if (o === 'risk' && p.meta) {
                    track('risk_on');
                    void loadChurn(p.meta, [...p.model.files.values()].map((f) => f.path));
                  }
                  p.onOverlay(o);
                }}
              >
                {overlays.map((o) => (
                  <option key={o} value={o}>
                    {OVERLAY_INFO[o].label}
                  </option>
                ))}
              </select>
            </label>

            <div className="deck__group">
              {p.tour === 'off' ? (
                <button className="deck-key" disabled={!p.canTour} onClick={() => p.onTour('start')}>
                  Tour
                </button>
              ) : (
                <>
                  <button className="deck-key is-lit" onClick={() => p.onTour(p.tour === 'running' ? 'pause' : 'resume')}>
                    {p.tour === 'running' ? 'Pause tour' : 'Resume'}
                  </button>
                  <button className="deck-key" onClick={() => p.onTour('exit')}>
                    End tour
                  </button>
                </>
              )}
            </div>
          </>
        )}

        <div className="deck__group deck__group--fn">
          {keys.map(([id, label]) => (
            <button
              key={id}
              className={`deck-key${p.drawer === id ? ' is-lit' : ''}`}
              aria-expanded={p.drawer === id}
              onClick={() => {
                if (id === 'share') track('share', undefined, true);
                p.onDrawer(p.drawer === id ? null : id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/** Phones: the view, colour and tour keys that don't fit on the deck. */
function ViewDrawer(p: DeckProps & { overlays: MetricOverlay[] }) {
  return (
    <div className="drawer__body">
      <div className="drawer__row" role="radiogroup" aria-label="View">
        {VIEWS.map(([id, label]) => (
          <button key={id} role="radio" aria-checked={p.mode === id} className={`deck-key${p.mode === id ? ' is-lit' : ''}`} onClick={() => p.onMode(id)}>
            {label}
          </button>
        ))}
      </div>
      <label className="drawer__field">
        Colour
        <select value={p.overlay} onChange={(e) => p.onOverlay(e.target.value as MetricOverlay)}>
          {p.overlays.map((o) => (
            <option key={o} value={o}>
              {OVERLAY_INFO[o].label}
            </option>
          ))}
        </select>
      </label>
      <Legend overlay={p.overlay} />
      <div className="drawer__row">
        {p.tour === 'off' ? (
          <button className="deck-key" disabled={!p.canTour} onClick={() => p.onTour('start')}>
            Start the tour
          </button>
        ) : (
          <>
            <button className="deck-key is-lit" onClick={() => p.onTour(p.tour === 'running' ? 'pause' : 'resume')}>
              {p.tour === 'running' ? 'Pause tour' : 'Resume'}
            </button>
            <button className="deck-key" onClick={() => p.onTour('exit')}>
              End tour
            </button>
          </>
        )}
        <button className="deck-key" onClick={p.onHowTo}>
          How to read it
        </button>
      </div>
    </div>
  );
}

function Legend({ overlay }: { overlay: MetricOverlay }) {
  const info = OVERLAY_INFO[overlay];
  return (
    <div className="legend" aria-hidden>
      <span>{info.low}</span>
      <span className="legend__ramp" />
      <span>{info.high}</span>
    </div>
  );
}

function SoundDrawer({ model }: { model: RepoModel }) {
  const s = useStore(engineStore);
  const section = s.sections[s.sectionIndex];
  return (
    <div className="drawer__body drawer__body--sound">
      <div>
        <h3 className="drawer__title">Style</h3>
        <div className="drawer__keys" role="radiogroup" aria-label="Music style">
          {(Object.keys(PRESETS) as PresetId[]).map((id) => (
            <button
              key={id}
              role="radio"
              aria-checked={s.preset === id}
              title={PRESETS[id].description}
              className={`deck-key${s.preset === id ? ' is-lit' : ''}`}
              onClick={() => {
                track('genre', id);
                audioEngine.setPreset(id);
              }}
            >
              {PRESETS[id].label}
            </button>
          ))}
        </div>
      </div>
      <div className="drawer__knobs">
        <Knob label="Volume" value={s.volume} min={0} max={1} step={0.01} display={`${Math.round(s.volume * 100)}%`} onChange={(v) => audioEngine.setVolume(v)} />
        <Knob label="Tempo" value={s.tempo} min={60} max={130} step={1} display={`${s.tempo} bpm`} onChange={(v) => audioEngine.setTempo(v)} />
        <Knob label="Reverb" value={s.reverb} min={0} max={1} step={0.01} display={`${Math.round(s.reverb * 100)}%`} onChange={(v) => audioEngine.setReverb(v)} />
        <Knob label="Energy" value={s.energy} min={0} max={1} step={0.01} display={`${Math.round(s.energy * 100)}%`} onChange={(v) => audioEngine.setEnergy(v)} />
      </div>
      <div>
        <h3 className="drawer__title">Instruments</h3>
        <div className="drawer__keys">
          {LAYERS.map((l) => (
            <button
              key={l}
              aria-pressed={s.layers[l]}
              className={`deck-key deck-key--led${s.layers[l] ? ' is-on' : ''}${s.activeLayers.includes(l) ? ' is-live' : ''}`}
              onClick={() => audioEngine.setLayer(l, !s.layers[l])}
            >
              {LAYER_LABELS[l]}
            </button>
          ))}
        </div>
      </div>
      {model.groups.length > 0 && (
        <div className="drawer__wide">
          <h3 className="drawer__title">Who plays what</h3>
          <ul className="voices">
            {model.groups.slice(0, 8).map((g) => (
              <li key={g.key} className={section?.groupKey === g.key ? 'is-on' : ''}>
                <span>{g.label}</span> {voiceName(s.preset, voiceForGroup(PRESETS[s.preset], g.index, s.variant, s.rotation))}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function copy(text: string, done: string) {
  void navigator.clipboard
    .writeText(text)
    .then(() => toast(done))
    .catch(() => toast('Select the text and copy it'));
}

function ShareDrawer({ meta, dna, model }: { meta: RepoMeta | null; dna: CodeDna; model: RepoModel }) {
  const { me } = useStore(accountStore);
  const rec = useStore(recorderStore);
  const pro = me.canUsePro;
  if (!meta) return null;
  const origin = window.location.origin;
  const link = `${origin}/r/${meta.repoName}`;
  const badge = `[![Listen to ${meta.repoName} on Sonyx](${origin}/badge/${meta.repoName}/city.svg)](${link})`;
  const embed = `<iframe src="${origin}/?repo=${meta.repoName}&embed=1" width="720" height="420" style="border:0;border-radius:8px" allow="autoplay; fullscreen" loading="lazy" title="${meta.repoName} on Sonyx"></iframe>`;
  const idle = rec.state === 'idle';
  const proOnly = (go: () => void) => () => (pro ? go() : openPricing());

  const weekly = async () => {
    track('weekly_clip');
    const seconds = await openHistory(meta, [...model.files.keys()], 7);
    if (seconds <= 0) return;
    await recordClip(meta.repoName, true, { seconds: seconds + 1.5, label: 'this-week' });
    closeHistory();
  };

  return (
    <div className="drawer__body drawer__body--share">
      <div>
        <h3 className="drawer__title">Record</h3>
        {canRecord() ? (
          <div className="drawer__keys">
            <button className="deck-key" disabled={!idle} onClick={() => (track('record', 'clip'), void recordClip(meta.repoName, pro))}>
              Clip, {pro ? `1080p ${CLIP.pro.seconds}s` : `720p ${CLIP.free.seconds}s`}
            </button>
            <button className="deck-key" disabled={!idle} onClick={proOnly(() => (track('record', '4k'), void recordClip(meta.repoName, true, { quality: '4k' })))}>
              4K clip {!pro && <span className="pro-tag">Pro</span>}
            </button>
            <button className="deck-key" disabled={!idle} onClick={proOnly(() => (track('record', 'audio'), void recordAudio(meta.repoName, 60)))}>
              Music only {!pro && <span className="pro-tag">Pro</span>}
            </button>
            <button className="deck-key" disabled={!idle} onClick={proOnly(() => void weekly())}>
              This week's changes {!pro && <span className="pro-tag">Pro</span>}
            </button>
          </div>
        ) : (
          <p className="note">This browser can't record. Try Chrome, Edge or Safari.</p>
        )}
        {!pro && <p className="note">Free clips carry a small Sonyx watermark.</p>}
      </div>

      {meta.privateRepo ? (
        <p className="note">Private repo: links, badges and embeds are off, and it never appears on the leaderboard.</p>
      ) : (
        <>
          <div>
            <h3 className="drawer__title">Link</h3>
            <div className="drawer__keys">
              <button
                className="deck-key is-lit"
                onClick={async () => {
                  track('link_copy');
                  const text = `What ${meta.repoName} sounds like (Code DNA ${sonyxScore(dna).toFixed(1)}):`;
                  try {
                    if (navigator.share && matchMedia('(pointer: coarse)').matches) return void (await navigator.share({ title: `${meta.repoName} on Sonyx`, text, url: link }));
                  } catch {
                    return;
                  }
                  copy(link, 'Link copied. It shows a picture of the city wherever you paste it.');
                }}
              >
                Copy link
              </button>
              <a className="deck-key" href={`/battle.html?a=${encodeURIComponent(meta.repoName)}`}>
                Battle another repo
              </a>
            </div>
            <img className="share-preview" src={`/og/r/${meta.repoName}.png`} alt={`The preview people see when you share ${meta.repoName}`} loading="lazy" />
          </div>
          <div>
            <h3 className="drawer__title">README badge</h3>
            <img className="badge-preview" src={`/badge/${meta.repoName}/city.svg`} alt={`Badge with a picture of ${meta.repoName}'s city`} width={330} height={105} loading="lazy" />
            <div className="drawer__keys">
              <button className="deck-key" onClick={() => (track('badge_copy'), copy(badge, 'Badge copied. Paste it into your README.'))}>
                Copy badge
              </button>
              <button className="deck-key" onClick={() => copy(embed, 'Embed code copied.')}>
                Copy embed code
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function RepoDrawer(p: DeckProps) {
  const { meta, model, dna } = p;
  const insight = useStore(insightStore);
  const history = useStoreSelector(historyStore, (h) => h.open);
  const [prNumber, setPrNumber] = useState('');

  useEffect(() => {
    if (meta && insight.pulls === null) void loadPulls(meta);
  }, [meta, insight.pulls]);

  if (!meta) return null;
  const files = [...model.files.values()];
  const risks = topRisks(files.map((f) => ({ id: f.id, path: f.path, level: complexityLevel(f.complexity) })));
  const more = meta.totalCodeFiles > meta.sampledCodeFiles;
  const open = (n: number) => {
    track('pr_open');
    void openPull(meta, n);
    p.onDrawer(null);
  };

  return (
    <div className="drawer__body drawer__body--repo">
      <div>
        <h3 className="drawer__title">{meta.repoName}</h3>
        <p className="drawer__score">
          <b>{sonyxScore(dna).toFixed(1)}</b> Code DNA score
        </p>
        <ul className="dna-bars">
          {(Object.keys(DNA_LABELS) as (keyof typeof DNA_LABELS)[]).map((k) => (
            <li key={k}>
              <span>{DNA_LABELS[k]}</span>
              <span className="dna-bars__bar">
                <span style={{ width: `${Math.round(dna[k] * 100)}%` }} />
              </span>
              <span className="dna-bars__n">{Math.round(dna[k] * 100)}</span>
            </li>
          ))}
        </ul>
        <p className="note">
          {meta.sampledCodeFiles} of {meta.totalCodeFiles} source files shown, {meta.stars.toLocaleString()} stars.
        </p>
        {more && (
          <button
            className="deck-key"
            disabled={p.analysing}
            onClick={() => {
              track('load_more');
              p.onLoadMore();
            }}
          >
            Load more files
          </button>
        )}
      </div>

      <div>
        <h3 className="drawer__title">Risky spots</h3>
        {insight.churnState === 'idle' && (
          <>
            <p className="note">Complex files that change often are where bugs tend to live.</p>
            <button
              className="deck-key"
              onClick={() => {
                track('risk_on');
                p.onOverlay('risk');
                void loadChurn(meta, files.map((f) => f.path));
              }}
            >
              Find risky spots
            </button>
          </>
        )}
        {insight.churnState === 'loading' && <p className="note">Counting changes on GitHub…</p>}
        {insight.churnState === 'error' && <p className="note">{insight.churnError}</p>}
        {insight.churnState === 'ready' && (
          <ol className="risk-list">
            {risks.map((r) => (
              <li key={r.id}>
                <button className="link" onClick={() => p.onSelect(r.id)}>
                  {r.path.split('/').pop()}
                </button>
                <span>{r.changes} changes this year</span>
              </li>
            ))}
            {risks.length === 0 && <li>Nothing stands out.</li>}
          </ol>
        )}
      </div>

      <div>
        <h3 className="drawer__title">Pull requests</h3>
        {insight.pulls && insight.pulls.length > 0 ? (
          <ul className="pr-list">
            {insight.pulls.slice(0, 6).map((pr) => (
              <li key={pr.number}>
                <button className="link" onClick={() => open(pr.number)}>
                  #{pr.number} {pr.title}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="note">{insight.pulls ? 'No open pull requests.' : 'Looking for pull requests…'}</p>
        )}
        <form
          className="drawer__row"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(prNumber.replace('#', ''));
            if (n > 0) open(n);
          }}
        >
          <label className="drawer__field drawer__field--inline">
            Number
            <input inputMode="numeric" value={prNumber} onChange={(e) => setPrNumber(e.target.value)} placeholder="#123" />
          </label>
          <button className="deck-key" type="submit">
            Show
          </button>
        </form>
      </div>

      <div>
        <h3 className="drawer__title">Time</h3>
        <div className="drawer__keys">
          <button className="deck-key" disabled={history} onClick={() => (track('timelapse'), p.onHistory())}>
            Watch it grow
          </button>
          <button className="deck-key" onClick={p.onHowTo}>
            How to read it
          </button>
        </div>
      </div>
    </div>
  );
}
