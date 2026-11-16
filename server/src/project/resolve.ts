// Finds the repo a tool call is about (docs/design.md §5, "Project context").
// Pure apart from the default `exists`: tests pass env, cwd and exists in.
import fs from 'node:fs';
import path from 'node:path';

export type CandidateSource = 'projectRoot' | 'ROKO_LEARNING_PROJECT_DIR' | 'CLAUDE_PROJECT_DIR' | 'cwd';

export interface ResolveInput {
  /** The tool's projectRoot argument. A relative path resolves against cwd. */
  projectRoot?: string;
  env: Record<string, string | undefined>;
  cwd: string;
  exists?: (p: string) => boolean;
}

export interface Candidate {
  source: CandidateSource;
  path: string;
}

export type Resolution =
  | { ok: true; repoRoot: string; source: CandidateSource; tried: Candidate[] }
  | { ok: false; tried: Candidate[] };

/** Walks up from start to the nearest folder with a .git entry (a directory, or a file in a worktree). */
export function findRepoRoot(start: string, exists: (p: string) => boolean = fs.existsSync): string | null {
  let dir = path.resolve(start);
  for (;;) {
    if (exists(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Tries projectRoot, ROKO_LEARNING_PROJECT_DIR, CLAUDE_PROJECT_DIR and cwd, in that order. */
export function resolveProject({ projectRoot, env, cwd, exists = fs.existsSync }: ResolveInput): Resolution {
  const raw: Array<[CandidateSource, string | undefined]> = [
    ['projectRoot', projectRoot],
    ['ROKO_LEARNING_PROJECT_DIR', env.ROKO_LEARNING_PROJECT_DIR],
    ['CLAUDE_PROJECT_DIR', env.CLAUDE_PROJECT_DIR],
    ['cwd', cwd],
  ];
  const tried: Candidate[] = [];
  for (const [source, value] of raw) {
    if (!value) continue;
    const candidate = { source, path: path.resolve(cwd, value) };
    tried.push(candidate);
    const repoRoot = findRepoRoot(candidate.path, exists);
    if (repoRoot) return { ok: true, repoRoot, source, tried };
  }
  return { ok: false, tried };
}

/** The message a tool returns when no repo was found. */
export function noRepoMessage(tried: Candidate[]): string {
  const list = tried.map((c) => `${c.source}=${c.path}`).join(', ');
  return `No git repo found (tried ${list || 'nothing'}). Pass projectRoot: the absolute path of your working directory.`;
}
