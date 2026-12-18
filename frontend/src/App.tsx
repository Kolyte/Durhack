import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Route, Volume2, X } from 'lucide-react';
import { LogoMark } from './components/Logo';
import { submitRanking } from './api/rankings';
import { PRESETS, type PresetId } from './audio/presets';
import { audioEngine, engineStore } from './audio/AudioEngine';
import { FileInspector } from './components/FileInspector';
import { HoverTooltip } from './components/HoverTooltip';
import { hoverStore } from './state/hover';
import { MetricsPanel } from './components/MetricsPanel';
import { PlaybackControls } from './components/PlaybackControls';
import { EmbedBar, IS_EMBED } from './components/EmbedBar';
import { Landing } from './components/HeroPicks';
import { FileFinder } from './components/FileFinder';
import { FirstVisitHint } from './components/FirstVisitHint';
import { ShortcutsHelp } from './components/ShortcutsHelp';
import { rememberRepo } from './state/recent';
import { sonyxScore } from './model/codeDna';
import { SiteHeader } from './components/SiteHeader';
import { PricingModal } from './components/PricingModal';
import { normalizeRepoUrl, RepoInput } from './components/RepoInput';
import { ReviewPanel } from './components/ReviewPanel';
import { computeReviewImpact, parsePullRequestUrl } from './model/review';
import { clearReview, loadPullRequest, reviewStore } from './state/review';
import { Toast } from './components/Toast';
import { HistoryPanel } from './components/HistoryPanel';
import { closeHistory, openHistory } from './state/history';
import { initAccount } from './state/account';
import { TourGuide } from './components/TourGuide';
import { ViewControls } from './components/ViewControls';
import { computeCodeDna } from './model/codeDna';
import { buildRepoModel } from './model/repoModel';
import { useStoreSelector } from './state/store';
import { COMPACT_QUERY, useMediaQuery } from './state/useMediaQuery';
import { useComposeStream } from './state/useComposeStream';
import type { MetricOverlay, ViewMode } from './types';
import type { TourState } from './visualization/CameraRig';
import { CodeSculpture } from './visualization/CodeSculpture';
import { computeLayout } from './visualization/layouts';
import { HubLabelLayer } from './visualization/HubLabels';

/** Keeps the address bar shareable: ?repo=owner/name or ?pr=owner/name/pull/123. */
function setQuery(params: Record<string, string>) {
  const next = new URLSearchParams(params);
  // Embedded maps keep their embed flag.
  const embed = new URLSearchParams(window.location.search).get('embed');
  if (embed) next.set('embed', embed);
  window.history.replaceState(null, '', `${window.location.pathname}?${next.toString().replace(/%2F/g, '/')}`);
}

export default function App() {
  const { nodes, edges, meta, phase, status, compose, fail, preparing } = useComposeStream();
  const [mode, setMode] = useState<ViewMode>('city');
  const [overlay, setOverlay] = useState<MetricOverlay>('complexity');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tour, setTour] = useState<TourState>('off');
  const compact = useMediaQuery(COMPACT_QUERY);
  /** Phones: which control sheet is open above the bottom bar. */
  const [sheet, setSheet] = useState<'review' | 'view' | 'music' | 'dna' | null>(null);
  const playing = useStoreSelector(engineStore, (e) => e.playing);
  const muted = useStoreSelector(engineStore, (e) => e.muted);
  const chord = useStoreSelector(engineStore, (e) => e.chord);
  const sectionTitle = useStoreSelector(engineStore, (e) =>
    e.mode === 'analysing' ? 'Mapping…' : (e.sections[e.sectionIndex]?.title ?? ''),
  );
  // Only re-render App when the active directory changes, not on every bar/chord (that blocked audio).
  const activeGroup = useStoreSelector(engineStore, (e) =>
    e.mode === 'composition' ? (e.sections[e.sectionIndex]?.groupKey ?? null) : null,
  );

  const model = useMemo(() => buildRepoModel(nodes, edges), [nodes, edges]);
  const dna = useMemo(() => computeCodeDna(model, meta), [model, meta]);
  // Layout only reacts to modularity in coarse steps so clusters don't shuffle while edges stream in.
  const modularityStep = Math.round(dna.modularity * 4) / 4;
  // The city plan is always computed (cheap) so its scenery can stay mounted while other views show.
  const cityLayout = useMemo(() => computeLayout(model, 'city', null), [model]);
  const otherLayout = useMemo(
    () => (mode === 'city' ? null : computeLayout(model, mode, { ...dna, modularity: modularityStep })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, mode, modularityStep],
  );
  const layout = otherLayout ?? cityLayout;

  // Pull request review: the PR laid over the map (changed files, blast radius, riskiest changes).
  const pr = useStoreSelector(reviewStore, (s) => s.pr);
  const highlightChanges = useStoreSelector(reviewStore, (s) => s.highlight);
  const impact = useMemo(() => (pr && model.files.size > 0 ? computeReviewImpact(model, pr) : null), [pr, model]);

  useEffect(() => void initAccount(), []);
  useEffect(() => audioEngine.setModel(model, dna), [model, dna]);

  // When analysis finishes, load the tour (and its optional soundtrack).
  const composedFor = useRef<string | null>(null);
  useEffect(() => {
    if (phase === 'ready' && meta && composedFor.current !== meta.repoName && model.files.size > 0) {
      composedFor.current = meta.repoName;
      audioEngine.loadComposition(model, dna);
      // A pull request's head commit isn't the repo's own state, so it doesn't update the badge.
      if (!meta.privateRepo && !reviewStore.get().pr) {
        void submitRanking(meta, dna);
        rememberRepo(meta.repoName, sonyxScore(dna));
      }
    }
  }, [phase, meta, model, dna]);

  /** Opens a repository ("owner/name", a GitHub URL) or a pull request link, and keeps the address shareable. */
  const onCompose = useCallback(
    async (input: string, fromGesture = true) => {
      composedFor.current = null;
      setSelectedId(null);
      setTour('off');
      setSheet(null);
      const prRef = parsePullRequestUrl(input);
      if (!prRef) {
        clearReview();
        const url = normalizeRepoUrl(input);
        setQuery({ repo: url.replace(/^https?:\/\/(www\.)?github\.com\//, '').replace(/\.git$|\/+$/g, '') });
        void compose(url, fromGesture);
        return;
      }
      setQuery({ pr: `${prRef.repo}/pull/${prRef.number}` });
      // Unlock audio now, while we're still inside the click (loading the PR first would lose the gesture).
      if (fromGesture) void audioEngine.unlock().catch(() => undefined);
      preparing(`Loading pull request #${prRef.number}…`);
      try {
        const loaded = await loadPullRequest(prRef);
        setMode('city');
        void compose(`https://github.com/${prRef.repo}`, false, {
          ref: loaded.headSha || undefined,
          focus: loaded.files.filter((f) => f.status !== 'removed').map((f) => f.path),
        });
      } catch (e) {
        fail(e instanceof Error ? e.message : "Couldn't load the pull request");
      }
    },
    [compose, fail, preparing],
  );

  const onCloseReview = useCallback(() => {
    clearReview();
    setSheet(null);
    if (meta) setQuery({ repo: meta.repoName });
  }, [meta]);

  // The tab title names the open repository or pull request (useful with several tabs, and in browser history).
  useEffect(() => {
    document.title = pr
      ? `#${pr.number} ${pr.title} | Sonyx`
      : meta?.repoName
        ? `${meta.repoName} | Sonyx`
        : 'Sonyx: architecture maps and pull request review';
  }, [meta?.repoName, pr]);

  // Time-lapse: watch the city grow through the repo's history (closes when another repo is composed).
  const onHistory = useCallback(() => {
    if (!meta) return;
    setMode('city');
    setSheet(null);
    void openHistory(meta, [...model.files.keys()]);
  }, [meta, model]);
  useEffect(() => closeHistory, [meta?.repoName]);

  // Opened from a shared link (?repo=owner/name or ?pr=owner/name/pull/123): open it straight away.
  // Browsers only allow sound after a user gesture, so audio (off by default) unlocks on the first click.
  const [needsSound, setNeedsSound] = useState(false);
  const autoComposed = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const target = params.get('pr') ?? params.get('repo');
    if (!target || autoComposed.current) return;
    autoComposed.current = true;
    // Links from Wrapped pick a music style (?preset=techno): those people came for the sound, so it starts on.
    const preset = params.get('preset');
    if (preset && preset in PRESETS) {
      audioEngine.setPreset(preset as PresetId);
      audioEngine.setMuted(false);
    }
    void onCompose(target, false);
    // Some browsers allow audio here (e.g. after interacting with the site); only hint if they don't.
    audioEngine.unlock().then(() => setNeedsSound(false), () => {});
    setTimeout(() => setNeedsSound(!engineStore.get().ready), 400);
  }, [onCompose]);

  useEffect(() => {
    if (!needsSound) return;
    const enable = async () => {
      await audioEngine.unlock();
      if (engineStore.get().mode === 'composition') audioEngine.start();
      setNeedsSound(false);
    };
    window.addEventListener('pointerdown', enable, { once: true });
    window.addEventListener('keydown', enable, { once: true });
    return () => {
      window.removeEventListener('pointerdown', enable);
      window.removeEventListener('keydown', enable);
    };
  }, [needsSound]);

  const onTour = useCallback(
    async (action: 'start' | 'pause' | 'resume' | 'exit') => {
      if (action === 'start') {
        await audioEngine.unlock();
        if (engineStore.get().mode !== 'composition') audioEngine.loadComposition(model, dna);
        else audioEngine.restartArrangement();
        audioEngine.start();
        setSelectedId(null);
        setSheet(null);
        setTour('running');
      } else if (action === 'pause') setTour('paused');
      else if (action === 'resume') {
        // The tour follows the music, so resuming it also restarts the music if it was paused.
        await audioEngine.unlock();
        audioEngine.start();
        setSelectedId(null);
        setTour('running');
      } else setTour('off');
    },
    [model, dna],
  );
  const onTourInterrupt = useCallback(() => setTour((t) => (t === 'running' ? 'paused' : t)), []);

  // Pausing the music freezes the tour on its current stop, so show the tour as paused too.
  useEffect(() => {
    const unsubscribe = engineStore.subscribe(() => {
      if (!engineStore.get().playing) setTour((t) => (t === 'running' ? 'paused' : t));
    });
    return () => void unsubscribe();
  }, []);

  // Inspecting a building mid-tour pauses the tour, so the camera doesn't fly away from it.
  const onSelect = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) {
      setTour((t) => (t === 'running' ? 'paused' : t));
      setSheet(null);
    }
  }, []);
  const onHover = useCallback((id: string | null, x: number, y: number) => hoverStore.set({ id, x, y }), []);

  // Keyboard shortcuts: Ctrl/Cmd+K find · ? help · Space play/pause · 1/2/3 views · T tour · ←/→ sections · Esc.
  const [finder, setFinder] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && model.files.size > 0) {
        e.preventDefault();
        setFinder((v) => !v);
        return;
      }
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') {
        setHelp((v) => !v);
        return;
      }
      if (model.files.size === 0 || finder || help) return;
      const views: Record<string, ViewMode> = { '1': 'city', '2': 'galaxy', '3': 'tree' };
      if (e.key === ' ' && el.tagName !== 'BUTTON') {
        e.preventDefault();
        void audioEngine.togglePlay();
      } else if (views[e.key]) setMode(views[e.key]);
      else if (e.key === 't' || e.key === 'T') {
        if (tour === 'off') void onTour('start');
        else onTour(tour === 'running' ? 'pause' : 'resume');
      } else if (e.key === 'ArrowRight' && tour !== 'off') audioEngine.jumpToSection(engineStore.get().sectionIndex + 1);
      else if (e.key === 'ArrowLeft' && tour !== 'off') audioEngine.jumpToSection(engineStore.get().sectionIndex - 1);
      else if (e.key === 'Escape') {
        if (selectedId) setSelectedId(null);
        else if (tour !== 'off') void onTour('exit');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [model.files.size, tour, onTour, selectedId, finder, help]);

  const selected = selectedId ? model.files.get(selectedId) : undefined;
  const analysed = nodes.filter((n) => n.analyzed).length;
  const hasRepo = model.files.size > 0;

  if (IS_EMBED) {
    return (
      <div className="app app--embed">
        {hasRepo ? (
          <CodeSculpture
            model={model}
            layout={layout}
            mode={mode}
            overlay={overlay}
            selectedId={selectedId}
            activeGroup={activeGroup}
            tour={tour}
            onSelect={onSelect}
            onHover={onHover}
            onTourInterrupt={onTourInterrupt}
            cityPlan={cityLayout.city}
            review={highlightChanges ? impact : null}
          />
        ) : (
          <div className="embed__loading">
            <LogoMark size={36} />
            <p>{status}</p>
          </div>
        )}
        {hasRepo && <HubLabelLayer groups={model.groups} activeKey={activeGroup ?? selected?.group ?? null} />}
        {hasRepo && <HoverTooltip model={model} />}
        {needsSound && !muted && (
          <div className="sound-hint panel" role="status">
            <Volume2 size={16} /> Tap to play
          </div>
        )}
        <EmbedBar repoName={meta?.repoName} status={status} mode={mode} onMode={setMode} />
      </div>
    );
  }

  return (
    <div className="app">
      {hasRepo ? (
        <CodeSculpture
          model={model}
          layout={layout}
          mode={mode}
          overlay={overlay}
          selectedId={selectedId}
          activeGroup={activeGroup}
          tour={tour}
          onSelect={onSelect}
          onHover={onHover}
          onTourInterrupt={onTourInterrupt}
          cityPlan={cityLayout.city}
          review={highlightChanges ? impact : null}
        />
      ) : (
        <Landing phase={phase} status={status} onOpen={onCompose} />
      )}

      {hasRepo && <HubLabelLayer groups={model.groups} activeKey={activeGroup ?? selected?.group ?? null} />}

      {needsSound && !muted && (
        <div className="sound-hint panel" role="status">
          <Volume2 size={16} /> Click anywhere to turn on the sound
        </div>
      )}

      <SiteHeader active={pr ? 'review' : 'explore'} floating>
        {/* The landing page has its own big search; the header search appears once a repo is open. */}
        {(hasRepo || phase === 'analysing') && (
          <RepoInput
            phase={phase}
            status={status}
            progress={nodes.length ? analysed / nodes.length : null}
            onCompose={onCompose}
            collapsible={compact && hasRepo}
            repoName={meta?.repoName}
            onFind={hasRepo ? () => setFinder(true) : undefined}
            onHelp={() => setHelp(true)}
          />
        )}
      </SiteHeader>
      <PricingModal />
      {finder && <FileFinder model={model} onClose={() => setFinder(false)} onPick={onSelect} />}
      <ShortcutsHelp open={help} onClose={() => setHelp(false)} />
      <HistoryPanel />
      {hasRepo && phase === 'ready' && !selected && <FirstVisitHint />}
      <Toast />

      {/* One FileInspector for both layouts (on phones the CSS turns it into a bottom sheet). */}
      {hasRepo && (
        <>
          {!compact &&
            (pr && impact ? (
              <ReviewPanel pr={pr} impact={impact} model={model} onSelect={onSelect} onClose={onCloseReview} />
            ) : (
              <MetricsPanel dna={dna} meta={meta} />
            ))}
          <HoverTooltip model={model} />
          {selected && (
            <FileInspector
              file={selected}
              model={model}
              meta={meta}
              onSelect={setSelectedId}
              onClose={() => setSelectedId(null)}
              change={impact ? { file: impact.files.find((f) => f.mapped && f.path === selected.id), impacted: impact.impacted.has(selected.id) } : null}
            />
          )}
        </>
      )}

      {hasRepo && !compact && (
        <>
          {!selected && <TourGuide tour={tour} onTour={onTour} />}
          <div className="bottom">
            <ViewControls
              mode={mode}
              overlay={overlay}
              tour={tour}
              canTour={phase === 'ready'}
              onMode={setMode}
              onOverlay={setOverlay}
              onTour={onTour}
              onHistory={onHistory}
            />
            <PlaybackControls canPlay={hasRepo} />
          </div>
        </>
      )}

      {hasRepo && compact && (
        <>
          {selected ? null : sheet ? (
            <div className="sheet panel" role="dialog" aria-label={`${sheet} controls`}>
              <button className="btn btn--icon sheet__close" onClick={() => setSheet(null)} aria-label="Close">
                <X size={18} />
              </button>
              {sheet === 'view' && (
                <ViewControls
                  embedded
                  mode={mode}
                  overlay={overlay}
                  tour={tour}
                  canTour={phase === 'ready'}
                  onMode={setMode}
                  onOverlay={setOverlay}
                  onTour={onTour}
                  onHistory={onHistory}
                />
              )}
              {sheet === 'music' && <PlaybackControls embedded canPlay={hasRepo} />}
              {sheet === 'dna' && <MetricsPanel embedded dna={dna} meta={meta} />}
              {sheet === 'review' && pr && impact && (
                <ReviewPanel embedded pr={pr} impact={impact} model={model} onSelect={onSelect} onClose={onCloseReview} />
              )}
            </div>
          ) : null}
          <nav className="mobile-bar panel" aria-label="Controls">
            <div className="mobile-bar__row">
              <button
                className="btn btn--round"
                onClick={() => audioEngine.togglePlay()}
                aria-label={playing ? 'Pause the tour' : 'Play the tour'}
              >
                {playing ? <Pause size={18} /> : <Play size={18} />}
              </button>
              <div className="now-playing">
                <span className="now-playing__chord">{muted ? 'Tour' : chord || '—'}</span>
                <span className="now-playing__section">{sectionTitle || 'Idle'}</span>
              </div>
              {tour === 'off' ? (
                <button className="btn btn--accent" disabled={phase !== 'ready'} onClick={() => onTour('start')}>
                  <Route size={16} /> Tour
                </button>
              ) : (
                <>
                  <button className="btn" onClick={() => onTour(tour === 'running' ? 'pause' : 'resume')}>
                    {tour === 'running' ? 'Pause tour' : 'Resume tour'}
                  </button>
                  <button className="btn btn--icon" onClick={() => onTour('exit')} aria-label="Exit tour">
                    <X size={18} />
                  </button>
                </>
              )}
            </div>
            <div className="segmented mobile-bar__tabs" role="tablist" aria-label="Panels">
              {(
                [
                  ...(pr ? ([['review', 'Review']] as const) : []),
                  ['view', 'View'],
                  ['dna', 'Code DNA'],
                  ['music', 'Sound'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={sheet === id}
                  className={`segmented__item${sheet === id ? ' is-on' : ''}`}
                  onClick={() => {
                    setSelectedId(null);
                    setSheet(sheet === id ? null : id);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </nav>
        </>
      )}
    </div>
  );
}
