// limits.jsonl in the data home (docs/design.md §4): where a soft limit of the teaching preferences
// cut a tool answer. It shows how often the limits bind, for tuning them later. One line per
// project, file, list, kind and day, because capture reads preferences on every task.
import fs from 'node:fs';
import path from 'node:path';
import type { PreferenceCut } from '../model/preferences';
import { localDay } from './data-home';

export const LIMITS_LOG = 'limits.jsonl';
/** A log larger than this is not read for duplicates; new cuts are still appended. */
const MAX_READ_BYTES = 5 * 1024 * 1024;

const keyOf = (l: { day: string; project: string; file: string; list: string; kind: string }) =>
  [l.day, l.project, l.file, l.list, l.kind].join('|');

/** Appends the cuts not logged yet today. Never throws: a failed log must not fail a tool. */
export function logPreferenceCuts(dataHome: string, project: string, cuts: readonly PreferenceCut[], now: Date): void {
  if (cuts.length === 0) return;
  try {
    const file = path.join(dataHome, LIMITS_LOG);
    const day = localDay(now);
    const seen = new Set<string>();
    if (fs.existsSync(file) && fs.statSync(file).size <= MAX_READ_BYTES) {
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line.includes(day)) continue;
        try {
          seen.add(keyOf(JSON.parse(line)));
        } catch {
          // A broken line is skipped.
        }
      }
    }
    const lines = cuts
      .map((c) => ({ day, project, file: c.file, list: c.list, kind: c.kind, count: c.count, limit: c.limit }))
      .filter((l) => {
        const key = keyOf(l);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((l) => `${JSON.stringify(l)}\n`);
    if (lines.length === 0) return;
    fs.mkdirSync(dataHome, { recursive: true });
    fs.appendFileSync(file, lines.join(''));
  } catch (error) {
    process.stderr.write(`roko-learning: could not write ${LIMITS_LOG}: ${(error as Error).message}\n`);
  }
}
