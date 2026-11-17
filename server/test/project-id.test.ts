import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  normalizeRemoteUrl,
  parseGitRemotes,
  pickRemote,
  projectIdFromPath,
  projectIdFromRemote,
  projectIdOf,
  repoNameOf,
} from '../src/project/project-id';

describe('normalizeRemoteUrl', () => {
  it.each([
    ['https://github.com/ROKOLabs/teaching-agent.git', 'github.com/rokolabs/teaching-agent'],
    ['https://user:token@bitbucket.org/Org/Repo.git', 'bitbucket.org/org/repo'],
    ['https://x-token-auth:abc@bitbucket.org/org/repo', 'bitbucket.org/org/repo'],
    ['git@github.com:ROKOLabs/teaching-agent.git', 'github.com/rokolabs/teaching-agent'],
    ['ssh://git@github.com:22/ROKOLabs/teaching-agent.git', 'github.com/rokolabs/teaching-agent'],
    ['github.com:org/repo', 'github.com/org/repo'],
    ['https://github.com/org/repo/', 'github.com/org/repo'],
  ])('%s → %s', (url, expected) => {
    expect(normalizeRemoteUrl(url)).toBe(expected);
  });

  it('gives https and scp-style URLs of one repo the same id', () => {
    const https = projectIdFromRemote('https://github.com/ROKOLabs/teaching-agent.git');
    const scp = projectIdFromRemote('git@github.com:rokolabs/teaching-agent');
    expect(https).toEqual(scp);
    expect(https).toMatchObject({
      name: 'teaching-agent',
      source: 'remote',
      remote: 'github.com/rokolabs/teaching-agent',
    });
    expect(https.id).toMatch(/^teaching-agent-[0-9a-f]{8}$/);
  });

  it('never keeps credentials', () => {
    const info = projectIdFromRemote('https://me:secret-token@bitbucket.org/org/repo.git');
    expect(JSON.stringify(info)).not.toMatch(/secret|me:/);
  });

  it('gives a new id for a new host', () => {
    expect(projectIdFromRemote('git@github.com:org/repo').id).not.toBe(
      projectIdFromRemote('git@gitlab.com:org/repo').id,
    );
  });
});

describe('parseGitRemotes', () => {
  const config = [
    '[core]',
    '\trepositoryformatversion = 0',
    '[remote "upstream"]',
    '\turl = https://github.com/upstream/repo.git',
    '[remote "origin"]',
    '\turl = git@github.com:me/repo.git',
    '\tfetch = +refs/heads/*:refs/remotes/origin/*',
    '[branch "main"]',
    '\tremote = origin',
  ].join('\n');

  it('reads remotes in order and prefers origin', () => {
    expect(parseGitRemotes(config).map((r) => r.name)).toEqual(['upstream', 'origin']);
    expect(pickRemote(parseGitRemotes(config))?.url).toBe('git@github.com:me/repo.git');
  });

  it('falls back to the first remote', () => {
    expect(pickRemote(parseGitRemotes('[remote "a"]\nurl = x:y/a\n[remote "b"]\nurl = x:y/b'))?.name).toBe('a');
    expect(pickRemote(parseGitRemotes('[core]\nbare = false'))).toBeUndefined();
  });
});

describe('repoNameOf and projectIdFromPath', () => {
  it('makes a folder-safe name', () => {
    expect(repoNameOf('github.com/org/My Repo!')).toBe('my-repo');
    expect(repoNameOf('')).toBe('repo');
  });

  it('ignores the case of a Windows path', () => {
    expect(projectIdFromPath('C:\\Work\\Repo', 'win32').id).toBe(projectIdFromPath('c:\\work\\repo', 'win32').id);
  });
});

describe('projectIdOf on disk', () => {
  const dirs: string[] = [];
  const temp = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-id-'));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('uses the remote in .git/config', () => {
    const repo = temp();
    fs.mkdirSync(path.join(repo, '.git'));
    fs.writeFileSync(path.join(repo, '.git/config'), '[remote "origin"]\n\turl = git@github.com:org/payments.git\n');
    expect(projectIdOf(repo)).toEqual(projectIdFromRemote('https://github.com/org/payments'));
  });

  it('uses the repo path without a remote', () => {
    const repo = temp();
    fs.mkdirSync(path.join(repo, '.git'));
    expect(projectIdOf(repo)).toEqual(projectIdFromPath(repo));
  });

  it('maps a worktree to the main repo, with and without a remote', () => {
    const base = temp();
    const main = path.join(base, 'main');
    const wt = path.join(base, 'feature-x');
    const worktreeGitDir = path.join(main, '.git/worktrees/feature-x');
    fs.mkdirSync(worktreeGitDir, { recursive: true });
    fs.writeFileSync(path.join(worktreeGitDir, 'commondir'), '../..\n');
    fs.mkdirSync(wt);
    fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${worktreeGitDir}\n`);
    expect(projectIdOf(wt)).toEqual(projectIdOf(main));
    expect(projectIdOf(wt).source).toBe('path');

    fs.writeFileSync(path.join(main, '.git/config'), '[remote "origin"]\n\turl = https://github.com/org/main.git\n');
    expect(projectIdOf(wt)).toEqual(projectIdFromRemote('git@github.com:org/main'));
  });
});
