import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { LogoMark } from './components/Logo';
import { submitRanking } from './api/rankings';
import { audioEngine, engineStore } from './audio/AudioEngine';
import { PRESETS, type PresetId } from './audio/presets';
import { FileInspector } from './components/FileInspector';
import { HoverTooltip } from './components/HoverTooltip';
import { hoverStore } from './state/hover';
import { EmbedBar, IS_EMBED } from './components/EmbedBar';
import { Landing } from './components/HeroPicks';
import { FileFinder } from './components/FileFinder';
import { FirstVisitHint } from './components/FirstVisitHint';
import { ShortcutsHelp } from './components/ShortcutsHelp';
import { rememberRepo } from './state/recent';
import { sonyxScore } from './model/codeDna';
import { SiteHeader } from './components/SiteHeader';
import { PricingModal } from './components/PricingModal';
import { RepoInput } from './components/RepoInput';
import { Toast } from './components/Toast';
import { SignInPrompt } from './components/SignInPrompt';
import { ShopPanel } from './components/ShopPanel';
import { HistoryPanel } from './components/HistoryPanel';
import { closeHistory, openHistory } from './state/history';
import { RecordingIndicator } from './components/RecordButton';
import { initShop, openShop, shopStore } from './state/shop';
import { initAccount } from './state/account';
import { TourGuide } from './components/TourGuide';
import { HowToRead } from './components/HowToRead';
import { seenHowTo } from './state/howto';
import { NowPlayingCaption, NowPlayingTag } from './components/NowPlaying';
import { LibraryTag } from './visualization/shapes/LibraryMoons';
import { Deck, type Drawer } from './components/deck/Deck';
import { FeaturedIntro, type Featured } from './components/FeaturedIntro';
import { PullCard } from './components/PullCard';
import { applyPull, closePull, insightStore, openPull, resetInsight } from './state/insight';
import { track } from './state/track';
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

export default function App() {
  const { nodes, edges, libraries, meta, phase, status, compose, loadMore, needsSignIn } = useComposeStream();
  const [mode, setMode] = useState<ViewMode>('city');
  // Trying on or equipping a shop item shows Code City, where skins, buildings and worlds apply.
  const showCity = useStoreSelector(shopStore, (s) => s.showCity);
  useEffect(() => {
    if (showCity) setMode('city');
  }, [showCity]);
  const [overlay, setOverlay] = useState<MetricOverlay>('complexity');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tour, setTour] = useState<TourState>('off');
  const [howto, setHowto] = useState(false);
  const compact = useMediaQuery(COMPACT_QUERY);
  /** Which drawer is open above the deck (Sound, Share, Repo; View on phones). */
  const [sheet, setSheet] = useState<Drawer | null>(null);
  // Only re-render App when the active directory changes, not on every bar/chord (that blocked audio).
  const activeGroup = useStoreSelector(engineStore, (e) =>
    e.mode === 'composition' ? (e.sections[e.sectionIndex]?.groupKey ?? null) : null,
  );

  // An open pull request: the city as it would be after it (new floors, new buildings), or as it is now.
  const pull = useStoreSelector(insightStore, (s) => s.pull);
  const pullAfter = useStoreSelector(insightStore, (s) => s.pullAfter);
  const shownNodes = useMemo(() => (pull && pullAfter ? applyPull(nodes, pull) : nodes), [nodes, pull, pullAfter]);
  const model = useMemo(() => buildRepoModel(shownNodes, edges), [shownNodes, edges]);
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

  useEffect(() => void initAccount().then(initShop), []);
  useEffect(() => audioEngine.setModel(model, dna), [model, dna]);

  // When analysis finishes, switch from the "listening" intro to the full composition. It is composed again when
  // more files load or a pull request changes the city, so you hear the difference.
  const composedFor = useRef<string | null>(null);
  const rankedFor = useRef<string | null>(null);
  useEffect(() => {
    const key = meta ? `${meta.repoName}|${model.files.size}|${pull?.number ?? ''}|${pullAfter}` : null;
    if (phase === 'ready' && meta && key && composedFor.current !== key && model.files.size > 0) {
      const wasPlaying = engineStore.get().playing;
      composedFor.current = key;
      audioEngine.loadComposition(model, dna);
      if (wasPlaying) audioEngine.start();
      if (rankedFor.current !== meta.repoName) {
        rankedFor.current = meta.repoName;
        track('repo_ready', meta.privateRepo ? undefined : meta.repoName, true);
        if (!meta.privateRepo) {
          void submitRanking(meta, dna);
          rememberRepo(meta.repoName, sonyxScore(dna));
        }
      }
    }
  }, [phase, meta, model, dna, pull, pullAfter]);

  // A new repo: forget the last one's risk data and pull request.
  useEffect(() => resetInsight(meta?.repoName ?? null), [meta?.repoName]);
  // A pull request shows in its own colour; closing it goes back to complexity.
  useEffect(() => {
    if (pull) {
      setOverlay('change');
      setIntro(null);
    }
    else setOverlay((o) => (o === 'change' ? 'complexity' : o));
  }, [pull]);

  const onCompose = useCallback(
    (url: string, fromGesture = true) => {
      composedFor.current = null;
      setSelectedId(null);
      setTour('off');
      setSheet(null);
      closePull();
      track('repo_open', /^(https:\/\/github\.com\/)?[\w.-]+\/[\w.-]+\/?$/.test(url) ? url.replace('https://github.com/', '').replace(/\/$/, '') : undefined);
      void compose(url, fromGesture);
    },
    [compose],
  );

  // First visit (no ?repo=): open a famous repo the server keeps analysed, so a city is there at once.
  const [intro, setIntro] = useState<{ repo: string; others: string[] } | null>(null);
  useEffect(() => {
    track('visit', undefined, true);
    if (IS_EMBED || new URLSearchParams(window.location.search).get('repo')) return;
    let alive = true;
    fetch('/api/featured')
      .then((r) => (r.ok ? (r.json() as Promise<Featured[]>) : []))
      .then((list) => {
        if (!alive || !list.length || autoComposed.current) return;
        const first = list.find((f) => f.ready) ?? list[0];
        autoComposed.current = true;
        setIntro({ repo: first.repo, others: list.filter((f) => f !== first).map((f) => f.repo) });
        onCompose(`https://github.com/${first.repo}`, false);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [onCompose]);

  // Opened with ?pr=123 (the pull request bot's link): show that pull request once the city is ready.
  const prOpened = useRef(false);
  useEffect(() => {
    const n = Number(new URLSearchParams(window.location.search).get('pr'));
    if (!prOpened.current && n > 0 && phase === 'ready' && meta) {
      prOpened.current = true;
      void openPull(meta, n);
    }
  }, [phase, meta]);

  // The tab title names the open repository (useful with several tabs, and in browser history).
  useEffect(() => {
    document.title = meta?.repoName ? `${meta.repoName} · Sonyx` : 'Sonyx: see and hear any codebase';
  }, [meta?.repoName]);

  // Time-lapse: watch the city grow through the repo's history (closes when another repo is composed).
  const onHistory = useCallback(() => {
    if (!meta) return;
    setMode('city');
    setSheet(null);
    void openHistory(meta, [...model.files.keys()]);
  }, [meta, model]);
  useEffect(() => closeHistory, [meta?.repoName]);

  // Opened from the leaderboard or a shared link (?repo=owner/name): compose straight away.
  // Browsers only allow sound after a user gesture, so until the first click we show a hint
  // and the music starts on that click.
  const [needsSound, setNeedsSound] = useState(false);
  const autoComposed = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const repo = params.get('repo');
    if (!repo || autoComposed.current) return;
    autoComposed.current = true;
    // Links from Sonyx Wrapped pick the music style too (?preset=techno).
    const preset = params.get('preset');
    if (preset && preset in PRESETS) audioEngine.setPreset(preset as PresetId);
    onCompose(repo.startsWith('http') ? repo : `https://github.com/${repo}`, false);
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
        track('tour_start');
        track('explore', undefined, true);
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
  // First visit: explain how to read the scene once the first repo is ready.
  useEffect(() => {
    // The featured repo's welcome card already explains the basics, so it doesn't open on top of it.
    if (phase === 'ready' && model.files.size > 0 && !seenHowTo() && !intro) setHowto(true);
  }, [phase, model.files.size, intro]);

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
      track('inspect');
      track('explore', undefined, true);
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
        setHowto((v) => !v);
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
          />
        ) : (
          <div className="embed__loading">
            <LogoMark size={36} />
            <p>{status}</p>
          </div>
        )}
        {hasRepo && <HubLabelLayer groups={model.groups} activeKey={activeGroup ?? selected?.group ?? null} />}
        {hasRepo && <HoverTooltip model={model} />}
        {needsSound && (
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
          libraries={libraries}
          onSelect={onSelect}
          onHover={onHover}
          onTourInterrupt={onTourInterrupt}
          cityPlan={cityLayout.city}
        />
      ) : (
        <Landing phase={phase} status={status} onOpen={onCompose} />
      )}

      {hasRepo && <HubLabelLayer groups={model.groups} activeKey={activeGroup ?? selected?.group ?? null} />}
      {hasRepo && <NowPlayingTag model={model} />}
      {hasRepo && <LibraryTag />}
      {hasRepo && !selected && !(compact && sheet) && <NowPlayingCaption model={model} />}

      {needsSound && (
        <div className="sound-hint panel" role="status">
          <Volume2 size={16} /> Click anywhere to turn on the sound
        </div>
      )}

      {needsSignIn && <SignInPrompt message={status} />}

      <SiteHeader active="explore" floating onShop={openShop}>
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
            onHelp={() => setHowto(true)}
          />
        )}
      </SiteHeader>
      <PricingModal />
      {finder && <FileFinder model={model} onClose={() => setFinder(false)} onPick={onSelect} />}
      <ShortcutsHelp open={help} onClose={() => setHelp(false)} />
      <HowToRead
        open={howto}
        mode={mode}
        onClose={() => setHowto(false)}
        onTour={phase === 'ready' && tour === 'off' ? () => onTour('start') : undefined}
        onShortcuts={
          compact
            ? undefined
            : () => {
                setHowto(false);
                setHelp(true);
              }
        }
      />
      <ShopPanel />
      <HistoryPanel />
      {hasRepo && phase === 'ready' && !selected && !howto && tour === 'off' && <FirstVisitHint />}
      <RecordingIndicator />
      <Toast />

      {/* One FileInspector for both layouts (on phones the CSS turns it into a bottom sheet). */}
      {hasRepo && (
        <>
          <HoverTooltip model={model} />
          {selected && (
            <FileInspector file={selected} model={model} meta={meta} manifest={libraries.find((l) => l.fileId === selected.id)} onSelect={setSelectedId} onClose={() => setSelectedId(null)} />
          )}
          <PullCard onSelect={onSelect} />
        </>
      )}

      {intro && hasRepo && !selected && tour === 'off' && meta?.repoName.toLowerCase() === intro.repo.toLowerCase() && (
        <FeaturedIntro
          repo={intro.repo}
          others={intro.others}
          onOpen={(r) => {
            setIntro(null);
            onCompose(r.startsWith('http') ? r : `https://github.com/${r}`);
          }}
          onClose={() => setIntro(null)}
        />
      )}

      {hasRepo && !selected && !(compact && sheet) && <TourGuide compact={compact} tour={tour} onTour={onTour} model={model} mode={mode} />}
      {hasRepo && !(compact && selected) && (
        <Deck
          model={model}
          meta={meta}
          dna={dna}
          mode={mode}
          overlay={overlay}
          tour={tour}
          canTour={phase === 'ready'}
          analysing={phase === 'analysing' || phase === 'connecting'}
          status={status}
          progress={nodes.length ? analysed / nodes.length : null}
          compact={compact}
          drawer={sheet}
          onDrawer={(d) => {
            if (d) setSelectedId(null);
            setSheet(d);
          }}
          onMode={(m) => {
            track('explore', undefined, true);
            setMode(m);
          }}
          onOverlay={setOverlay}
          onTour={onTour}
          onHistory={() => {
            setSheet(null);
            onHistory();
          }}
          onHowTo={() => {
            setSheet(null);
            setHowto(true);
          }}
          onLoadMore={() => {
            setSheet(null);
            composedFor.current = null;
            loadMore();
          }}
          onSelect={(id) => {
            setSheet(null);
            onSelect(id);
          }}
        />
      )}
    </div>
  );
}
