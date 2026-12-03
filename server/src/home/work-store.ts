// What the capture skill writes during work (docs/design.md §4, §5): learning moments, one file
// per session in moments/, and the declined just-in-time offers in offers.jsonl. Both are
// append-only JSON lines.
import fs from 'node:fs';
import path from 'node:path';
import * as z from 'zod/v4';
import { upgradeMoment } from './legacy';
import { SESSION_ID } from './session-queue';

export const MOMENTS_DIR = 'moments';
export const OFFERS_FILE = 'offers.jsonl';

export const MOMENT_TYPES = ['decision', 'concept', 'pattern', 'unknown', 'agent_fix'] as const;

/** The fields a caller gives. The store adds id and at. */
export const MomentFields = z.object({
  sessionId: z.string().regex(SESSION_ID),
  type: z.enum(MOMENT_TYPES),
  summary: z.string().min(1).max(500),
  conceptIds: z.array(z.string().min(1).max(200)).max(10).default([]),
  workItem: z.string().max(200).optional(),
  codeRefs: z.array(z.string().min(1).max(300)).max(10).default([]),
  stable: z.boolean(),
  learnerReasoning: z.string().max(1000).optional(),
});

export const Moment = MomentFields.extend({
  id: z.string().min(1),
  at: z.iso.datetime({ offset: true }),
});

export type Moment = z.infer<typeof Moment>;

export const OfferDecline = z.object({
  conceptId: z.string().min(1).max(200),
  at: z.iso.datetime({ offset: true }),
  day: z.iso.date(),
  sessionId: z.string().regex(SESSION_ID).optional(),
});

export type OfferDecline = z.infer<typeof OfferDecline>;

export function momentsFileOf(projectDir: string, sessionId: string): string {
  if (!SESSION_ID.test(sessionId)) throw new Error(`Invalid session id: ${sessionId}`);
  return path.join(projectDir, MOMENTS_DIR, `${sessionId}.jsonl`);
}

export function appendMoment(projectDir: string, moment: Moment): void {
  const file = momentsFileOf(projectDir, moment.sessionId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(moment)}\n`);
}

/** Valid lines of a JSON-lines file, parsed with the schema; the rest are skipped and counted. */
function readLines<T>(
  file: string,
  schema: z.ZodType<T>,
  upgrade: (raw: unknown) => unknown = (raw) => raw,
): { items: T[]; skipped: number } {
  if (!fs.existsSync(file)) return { items: [], skipped: 0 };
  const items: T[] = [];
  let skipped = 0;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    try {
      const parsed = schema.safeParse(upgrade(JSON.parse(line)));
      if (parsed.success) items.push(parsed.data);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { items, skipped };
}

export function readMoments(projectDir: string, sessionId: string): { moments: Moment[]; skipped: number } {
  const { items, skipped } = readLines(momentsFileOf(projectDir, sessionId), Moment, upgradeMoment);
  return { moments: items, skipped };
}

export function appendDecline(projectDir: string, decline: OfferDecline): void {
  fs.appendFileSync(path.join(projectDir, OFFERS_FILE), `${JSON.stringify(decline)}\n`);
}

export function readDeclines(projectDir: string): { declines: OfferDecline[]; skipped: number } {
  const { items, skipped } = readLines(path.join(projectDir, OFFERS_FILE), OfferDecline);
  return { declines: items, skipped };
}
