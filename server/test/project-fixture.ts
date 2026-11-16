// Copies the fixture project to a temp folder and makes it a repo, so the walk-up to .git stops
// there and not at this repo's root.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ServerOptions } from '../src/context';

const root = path.resolve(import.meta.dirname, '../..');
export const graphsDir = path.join(root, 'plugins/learning/graphs');

export interface TempProject {
  repo: string;
  /** A folder outside any repo, used as the server's cwd. */
  outside: string;
  /** Server options with an empty env and cwd outside the repo. */
  options: ServerOptions;
  cleanup: () => void;
}

export function tempProject(): TempProject {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'learning-test-'));
  const repo = path.join(base, 'orders-service');
  const outside = path.join(base, 'outside');
  fs.cpSync(path.join(root, 'fixtures/orders-service'), repo, { recursive: true });
  fs.mkdirSync(path.join(repo, '.git'));
  fs.mkdirSync(outside);
  return {
    repo,
    outside,
    options: { graphsDir, env: {}, cwd: outside },
    cleanup: () => fs.rmSync(base, { recursive: true, force: true }),
  };
}
