// The developer's own layer of the learning path (docs/design.md §3.5, §4): path.json in the
// project's data folder, with pins, skips and moves. Written whole through a temp file.
import fs from 'node:fs';
import path from 'node:path';
import * as z from 'zod/v4';
import { PathOverrides } from '../graph/schema';
import { EMPTY_PERSONAL_PATH, type PersonalPath } from '../model/path';

export const PATH_FILE = 'path.json';

const id = z.string().min(1).max(200);
export const PathState = z.object({
  version: z.literal(1),
  pins: z.array(id).default([]),
  skips: z.array(id).default([]),
  moves: PathOverrides.default({}),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type PathState = z.infer<typeof PathState>;

export function readPersonalPath(
  projectDir: string,
): { ok: true; path: PersonalPath } | { ok: false; message: string } {
  const file = path.join(projectDir, PATH_FILE);
  if (!fs.existsSync(file)) return { ok: true, path: EMPTY_PERSONAL_PATH };
  try {
    const parsed = PathState.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (!parsed.success) return { ok: false, message: `${PATH_FILE} is invalid: ${z.prettifyError(parsed.error)}` };
    const { pins, skips, moves } = parsed.data;
    return { ok: true, path: { pins, skips, moves } };
  } catch (error) {
    return { ok: false, message: `${PATH_FILE} is not valid JSON: ${(error as Error).message}` };
  }
}

export function writePersonalPath(projectDir: string, personal: PersonalPath, now: Date): void {
  const file = path.join(projectDir, PATH_FILE);
  const state: PathState = { version: 1, ...personal, updatedAt: now.toISOString() };
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(PathState.parse(state), null, 2)}\n`);
  fs.renameSync(temp, file);
}
