/** Role as sent by the backend. The frontend may upgrade "source" to "module" (see model/repoModel.ts). */
export type BackendRole = 'source' | 'test' | 'config' | 'docs';
export type FileRole = BackendRole | 'module';

export interface FileNode {
  id: string;
  path: string;
  directory: string;
  depth: number;
  loc: number;
  complexity: number;
  concurrency: number;
  imports: number;
  role: BackendRole;
  analyzed: boolean;
}

export interface DependencyEdge {
  sourceId: string;
  targetId: string;
}

export interface RepoMeta {
  repoName: string;
  /** Default branch the files were read from (used to fetch code for Gemini explanations). */
  branch: string;
  bpm: number;
  stars: number;
  totalCodeFiles: number;
  sampledCodeFiles: number;
  treeTruncated: boolean;
  /** Private repository (analysed with the user's own GitHub token): never ranked or shared. */
  privateRepo?: boolean;
}

/** The libraries a manifest file (package.json, pom.xml…) declares: moons in the galaxy. */
export interface Manifest {
  fileId: string;
  ecosystem: 'npm' | 'maven' | 'gradle' | 'pip' | 'go' | 'cargo' | string;
  dependencies: string[];
  devDependencies: string[];
}

export type ComposeEvent =
  | ({ type: 'REPO_TREE'; nodes: FileNode[] } & RepoMeta)
  | { type: 'MORE_FILES'; nodes: FileNode[]; sampledCodeFiles: number }
  | { type: 'NODE_METRICS'; node: FileNode }
  | { type: 'EDGE_FOUND'; sourceId: string; targetId: string }
  | ({ type: 'DEPENDENCIES' } & Manifest)
  | { type: 'COMPOSITION_READY'; totalAnalyzed: number }
  | { type: 'ERROR'; message: string; reason?: 'sign_in' | null };

export type ViewMode = 'city' | 'galaxy' | 'tree';
/** risk: complex files that change often (needs churn from GitHub); change: what an open pull request touches. */
export type MetricOverlay = 'complexity' | 'size' | 'dependencies' | 'concurrency' | 'risk' | 'change';
