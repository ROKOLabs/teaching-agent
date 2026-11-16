import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findRepoRoot, noRepoMessage, resolveProject } from '../src/project/resolve';

// A fake file system: the repos are folders that contain a .git entry.
const base = path.resolve('/work');
const repoA = path.join(base, 'a');
const repoB = path.join(base, 'b');
const repoC = path.join(base, 'c');
const repoD = path.join(base, 'd');
const gitEntries = new Set([repoA, repoB, repoC, repoD].map((r) => path.join(r, '.git')));
const exists = (p: string) => gitEntries.has(p);

describe('findRepoRoot', () => {
  it('walks up to the nearest .git', () => {
    expect(findRepoRoot(path.join(repoA, 'src/orders'), exists)).toBe(repoA);
    expect(findRepoRoot(repoA, exists)).toBe(repoA);
  });

  it('returns null outside a repo', () => {
    expect(findRepoRoot(path.join(base, 'loose'), exists)).toBeNull();
  });

  it('accepts a .git file, as in a git worktree', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worktree-'));
    try {
      fs.writeFileSync(path.join(dir, '.git'), 'gitdir: /somewhere/.git/worktrees/x\n');
      fs.mkdirSync(path.join(dir, 'src'));
      expect(findRepoRoot(path.join(dir, 'src'))).toBe(dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('resolveProject', () => {
  const env = { ROKO_LEARNING_PROJECT_DIR: repoB, CLAUDE_PROJECT_DIR: repoC };

  it.each([
    ['projectRoot first', { projectRoot: path.join(repoA, 'src'), env, cwd: repoD }, repoA, 'projectRoot'],
    ['then ROKO_LEARNING_PROJECT_DIR', { env, cwd: repoD }, repoB, 'ROKO_LEARNING_PROJECT_DIR'],
    ['then CLAUDE_PROJECT_DIR', { env: { CLAUDE_PROJECT_DIR: repoC }, cwd: repoD }, repoC, 'CLAUDE_PROJECT_DIR'],
    ['then cwd', { env: {}, cwd: path.join(repoD, 'lib') }, repoD, 'cwd'],
    [
      'skips a candidate outside a repo',
      { projectRoot: path.join(base, 'loose'), env, cwd: repoD },
      repoB,
      'ROKO_LEARNING_PROJECT_DIR',
    ],
    ['resolves a relative projectRoot against cwd', { projectRoot: '../a', env: {}, cwd: repoD }, repoA, 'projectRoot'],
  ])('%s', (_name, input, repoRoot, source) => {
    expect(resolveProject({ ...input, exists })).toMatchObject({ ok: true, repoRoot, source });
  });

  it('fails with every candidate it tried, and the message asks for projectRoot', () => {
    const result = resolveProject({ env: { CLAUDE_PROJECT_DIR: path.join(base, 'x') }, cwd: os.homedir(), exists });
    expect(result.ok).toBe(false);
    expect(result.tried.map((c) => c.source)).toEqual(['CLAUDE_PROJECT_DIR', 'cwd']);
    expect(noRepoMessage(result.tried)).toMatch(/Pass projectRoot/);
  });
});
