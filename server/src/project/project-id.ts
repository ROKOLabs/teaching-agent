// The project id (docs/design.md §4): `<repo-name>-<hash8>` from the normalized git remote, or
// from the main repo path when there is no remote. Reads .git itself and never runs git.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ProjectInfo {
  id: string;
  name: string;
  /** The normalized remote URL, without credentials. Null when the id comes from the path. */
  remote: string | null;
  source: 'remote' | 'path';
}

export interface GitRemote {
  name: string;
  url: string;
}

/** The remotes of a .git/config file, in file order. */
export function parseGitRemotes(config: string): GitRemote[] {
  const remotes: GitRemote[] = [];
  let current: string | null = null;
  for (const raw of config.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      const match = /^\[remote\s+"([^"]+)"\s*\]$/.exec(line);
      current = match?.[1] ?? null;
      continue;
    }
    if (current === null) continue;
    const kv = /^url\s*=\s*(.+)$/i.exec(line);
    const url = kv?.[1]?.trim();
    if (url && !remotes.some((r) => r.name === current)) remotes.push({ name: current, url });
  }
  return remotes;
}

/** origin, else the first remote. */
export function pickRemote(remotes: GitRemote[]): GitRemote | undefined {
  return remotes.find((r) => r.name === 'origin') ?? remotes[0];
}

/**
 * host/path in lower case, without protocol, credentials, port or `.git`.
 * `git@github.com:Org/Repo.git` and `https://user:token@github.com/org/repo` both give
 * `github.com/org/repo`.
 */
export function normalizeRemoteUrl(url: string): string {
  const trimmed = url.trim();
  let hostAndPath: string;
  const scp = /^(?:[^@/]+@)?([^:/]+):(?!\/)(.+)$/.exec(trimmed);
  if (!trimmed.includes('://') && scp && !/^[a-zA-Z]:[\\/]/.test(trimmed)) {
    hostAndPath = `${scp[1]}/${scp[2]}`;
  } else if (trimmed.includes('://')) {
    try {
      const parsed = new URL(trimmed);
      hostAndPath = parsed.protocol === 'file:' ? parsed.pathname : `${parsed.hostname}${parsed.pathname}`;
    } catch {
      hostAndPath = trimmed.replace(/^[a-z+]+:\/\/(?:[^@/]*@)?/i, '');
    }
  } else {
    hostAndPath = trimmed; // a local path used as a remote
  }
  return hostAndPath
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+/, '')
    .toLowerCase();
}

const hash8 = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 8);

/** A readable folder-safe name: the last path segment, reduced to [a-z0-9._-]. */
export function repoNameOf(normalized: string): string {
  const last = normalized.split('/').filter(Boolean).at(-1) ?? '';
  const safe = last
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return safe || 'repo';
}

export function projectIdFromRemote(url: string): ProjectInfo {
  const remote = normalizeRemoteUrl(url);
  const name = repoNameOf(remote);
  return { id: `${name}-${hash8(remote)}`, name, remote, source: 'remote' };
}

export function projectIdFromPath(mainRepoPath: string, platform: NodeJS.Platform = process.platform): ProjectInfo {
  let normalized = path.resolve(mainRepoPath).replace(/\\/g, '/');
  if (platform === 'win32') normalized = normalized.toLowerCase();
  const name = repoNameOf(normalized);
  return { id: `${name}-${hash8(normalized)}`, name, remote: null, source: 'path' };
}

/** The repo's git dir and the common dir that holds config (they differ in a worktree). */
export function gitDirsOf(repoRoot: string): { gitDir: string; commonDir: string } {
  const dotGit = path.join(repoRoot, '.git');
  let gitDir = dotGit;
  if (fs.statSync(dotGit).isFile()) {
    const match = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'));
    const target = match?.[1]?.trim();
    if (target) gitDir = path.resolve(repoRoot, target);
  }
  const commonFile = path.join(gitDir, 'commondir');
  const commonDir = fs.existsSync(commonFile)
    ? path.resolve(gitDir, fs.readFileSync(commonFile, 'utf8').trim())
    : gitDir;
  return { gitDir, commonDir };
}

/** The project id of the repo at repoRoot. */
export function projectIdOf(repoRoot: string): ProjectInfo {
  const { commonDir } = gitDirsOf(repoRoot);
  const configFile = path.join(commonDir, 'config');
  const remote = fs.existsSync(configFile)
    ? pickRemote(parseGitRemotes(fs.readFileSync(configFile, 'utf8')))
    : undefined;
  if (remote) return projectIdFromRemote(remote.url);
  // The main working tree is the folder that holds the common .git dir.
  const mainRepo = path.basename(commonDir) === '.git' ? path.dirname(commonDir) : commonDir;
  return projectIdFromPath(mainRepo);
}
