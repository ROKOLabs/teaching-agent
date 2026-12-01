// Copies a fixture project to a temp folder and makes it a repo, so the walk-up to .git stops
// there and not at this repo's root.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ServerOptions } from '../src/context';
import { writePersonalPath } from '../src/home/path-store';

const root = path.resolve(import.meta.dirname, '../..');
export const graphsDir = path.join(root, 'plugins/learning/graphs');

/** The clock of the tests. */
export const FIXED_NOW = '2026-11-02T10:00:00.000Z';

export interface TempProject {
  repo: string;
  /** A folder outside any repo, used as the server's cwd. */
  outside: string;
  /** A data home in the temp folder; it starts empty, so the project is not enabled. */
  dataHome: string;
  /** Server options with an empty env, cwd outside the repo, a temp data home and a fixed clock. */
  options: ServerOptions;
  cleanup: () => void;
}

export function tempProject(name = 'orders-service'): TempProject {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'learning-test-'));
  const repo = path.join(base, name);
  const outside = path.join(base, 'outside');
  const dataHome = path.join(base, 'data-home');
  fs.cpSync(path.join(root, 'fixtures', name), repo, { recursive: true });
  fs.mkdirSync(path.join(repo, '.git'));
  fs.mkdirSync(outside);
  return {
    repo,
    outside,
    dataHome,
    options: { graphsDir, env: {}, cwd: outside, dataHome, now: () => new Date(FIXED_NOW) },
    cleanup: () => fs.rmSync(base, { recursive: true, force: true }),
  };
}

/**
 * Opens the learning path for tests that are about something else: skips the orientation
 * concepts and moves the given concepts to foundations, so they are open and lessons on them can
 * be taught (docs/design.md §3.5).
 */
export function openPathFor(projectDataDir: string, conceptIds: readonly string[]): void {
  writePersonalPath(
    projectDataDir,
    {
      pins: [],
      skips: [
        'architecture.web.request-lifecycle',
        'architecture.app.layers',
        'architecture.system.services',
        'architecture.work.background-work',
        'architecture.data.state',
      ],
      moves: Object.fromEntries(conceptIds.map((id) => [id, 'foundations' as const])),
    },
    new Date(FIXED_NOW),
  );
}
