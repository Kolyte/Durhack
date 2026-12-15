import { useCallback, useRef, useState } from 'react';
import { audioEngine, engineStore } from '../audio/AudioEngine';
import { defaultEnergy } from '../audio/composer';
import type { ComposeEvent, DependencyEdge, FileNode, Manifest, RepoMeta } from '../types';

// Same-origin by default: works behind Caddy (wss://) in production and via the Vite proxy in dev.
const WS_URL =
  import.meta.env.VITE_WS_URL ??
  `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/compose`;

export type Phase = 'idle' | 'connecting' | 'analysing' | 'ready' | 'error';

/** Owns the WebSocket to the backend and the streamed repository data. */
export function useComposeStream() {
  const [nodes, setNodes] = useState<FileNode[]>([]);
  const [edges, setEdges] = useState<DependencyEdge[]>([]);
  const [libraries, setLibraries] = useState<Manifest[]>([]);
  const [meta, setMeta] = useState<RepoMeta | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [status, setStatus] = useState('Paste a public GitHub repo and press Compose');
  /** GitHub is busy for signed-out visitors: signing in (free) uses the person's own GitHub allowance. */
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const repoRef = useRef<string | null>(null);
  /** Big repos: how many source files are shown, so "load more" asks for the next stage. */
  const sampledRef = useRef(0);
  const nodesRef = useRef<FileNode[]>([]);

  /**
   * @param fromGesture true when called from a click. Opening a link (?repo=…) composes without one:
   *        the visuals stream in right away and the music starts on the user's first click.
   */
  const compose = useCallback(async (repoUrl: string, fromGesture = true) => {
    // Must start inside the click handler: browsers only allow audio after a user gesture.
    const unlocked = fromGesture ? audioEngine.unlock() : null;
    audioEngine.stop();
    wsRef.current?.close();
    repoRef.current = repoUrl;
    nodesRef.current = [];
    setNeedsSignIn(false);
    setNodes([]);
    setEdges([]);
    setLibraries([]);
    setMeta(null);
    setPhase('connecting');
    setStatus('Connecting to the Sonyx engine…');
    if (unlocked) await unlocked;

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;
    let latest: FileNode[] = [];

    ws.onopen = () => {
      setStatus('Fetching repository topology…');
      ws.send(JSON.stringify({ repoUrl }));
    };
    ws.onerror = () => {
      if (wsRef.current !== ws) return;
      setPhase('error');
      setStatus(`Could not reach the backend at ${WS_URL}. Is it running?`);
    };
    ws.onmessage = (ev) => {
      if (wsRef.current !== ws) return;
      const msg = JSON.parse(ev.data) as ComposeEvent;
      switch (msg.type) {
        case 'REPO_TREE': {
          const { nodes: treeNodes, type: _t, ...m } = msg;
          void _t;
          latest = treeNodes;
          setMeta(m);
          setNodes(treeNodes);
          setPhase('analysing');
          setStatus(`Analysing ${m.repoName}…`);
          // Without unlocked audio, skip the "listening" intro; the full composition loads when ready.
          if (engineStore.get().ready) void audioEngine.beginAnalysis(m.repoName, defaultEnergy(m.stars));
          break;
        }
        case 'NODE_METRICS':
          latest = latest.map((n) => (n.id === msg.node.id ? msg.node : n));
          nodesRef.current = latest;
          setNodes(latest);
          audioEngine.noteAnalysed(msg.node);
          break;
        case 'EDGE_FOUND':
          setEdges((prev) => [...prev, { sourceId: msg.sourceId, targetId: msg.targetId }]);
          break;
        case 'DEPENDENCIES': {
          const { type: _t, ...manifest } = msg;
          void _t;
          setLibraries((prev) => [...prev.filter((m) => m.fileId !== manifest.fileId), manifest]);
          break;
        }
        case 'COMPOSITION_READY':
          setPhase('ready');
          setStatus(`${msg.totalAnalyzed} files composed · click any shape to inspect it`);
          ws.close();
          break;
        case 'ERROR':
          setPhase('error');
          setStatus(msg.message);
          setNeedsSignIn(msg.reason === 'sign_in');
          audioEngine.stop();
          break;
      }
    };
  }, []);

  /** Big repos load in stages: ask for the next batch of the largest source files and add them to the city. */
  const loadMore = useCallback(() => {
    const repoUrl = repoRef.current;
    if (!repoUrl) return;
    wsRef.current?.close();
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;
    let latest = nodesRef.current;
    setPhase('analysing');
    setStatus('Loading more of the repo…');
    ws.onopen = () => ws.send(JSON.stringify({ repoUrl, offset: sampledRef.current }));
    ws.onerror = () => {
      if (wsRef.current !== ws) return;
      setPhase('ready');
      setStatus('Could not load more files. Try again.');
    };
    ws.onmessage = (ev) => {
      if (wsRef.current !== ws) return;
      const msg = JSON.parse(ev.data) as ComposeEvent;
      switch (msg.type) {
        case 'MORE_FILES': {
          const known = new Set(latest.map((n) => n.id));
          latest = [...latest, ...msg.nodes.filter((n) => !known.has(n.id))];
          nodesRef.current = latest;
          sampledRef.current = msg.sampledCodeFiles;
          setNodes(latest);
          setMeta((m) => (m ? { ...m, sampledCodeFiles: msg.sampledCodeFiles } : m));
          setStatus(`Adding ${msg.nodes.length} more files…`);
          break;
        }
        case 'NODE_METRICS':
          latest = latest.map((n) => (n.id === msg.node.id ? msg.node : n));
          nodesRef.current = latest;
          setNodes(latest);
          break;
        case 'EDGE_FOUND':
          setEdges((prev) => [...prev, { sourceId: msg.sourceId, targetId: msg.targetId }]);
          break;
        case 'COMPOSITION_READY':
          setPhase('ready');
          setStatus(`${latest.length} files composed`);
          ws.close();
          break;
        case 'ERROR':
          setPhase('ready');
          setStatus(msg.message);
          setNeedsSignIn(msg.reason === 'sign_in');
          ws.close();
          break;
        default:
          break;
      }
    };
  }, []);

  return { nodes, edges, libraries, meta, phase, status, compose, loadMore, needsSignIn };
}
