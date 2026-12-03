// What a learning session reads and writes (docs/design.md §4): handoffs, one JSON file each in
// handoffs/, and lesson feedback in feedback.jsonl. Only the learn skill writes them.
import fs from 'node:fs';
import path from 'node:path';
import * as z from 'zod/v4';
import { MODEL } from '../model/config';
import { upgradeHandoff } from './legacy';
import { SESSION_ID } from './session-queue';
import { MOMENT_TYPES } from './work-store';

export const HANDOFFS_DIR = 'handoffs';
export const FEEDBACK_FILE = 'feedback.jsonl';

export const LESSON_ID = /^L[1-9][0-9]?$/;
export const RATINGS = ['useful', 'ok', 'not_useful'] as const;
export const HANDOFF_SOURCES = ['transcript', 'moments'] as const;

const time = z.iso.datetime({ offset: true });

/** The fields the consolidator gives for one lesson. The store adds the id. */
export const LessonFields = z.object({
  kind: z.enum(MOMENT_TYPES),
  title: z.string().min(1).max(120),
  conceptIds: z.array(z.string().min(1).max(200)).min(1).max(5),
  whatHappened: z.string().min(1).max(800),
  keyPoint: z.string().min(1).max(800),
  learnerReasoning: z.string().max(1000).optional(),
  codeRefs: z.array(z.string().min(1).max(300)).max(10).default([]),
  momentIds: z.array(z.string().min(1).max(100)).max(20).default([]),
});

export const Lesson = LessonFields.extend({ id: z.string().regex(LESSON_ID) });
export type Lesson = z.infer<typeof Lesson>;

export const Handoff = z.object({
  id: z.string().regex(SESSION_ID),
  createdAt: time,
  sessionIds: z.array(z.string().regex(SESSION_ID)).min(1),
  workItem: z.string().max(200).nullable(),
  source: z.enum(HANDOFF_SOURCES),
  lessons: z.array(Lesson).min(1).max(MODEL.handoffMaxLessons),
  /** Lesson id → the time it was taught. */
  done: z.record(z.string(), time),
});
export type Handoff = z.infer<typeof Handoff>;

/** Feedback on a lesson from work (handoffId and lessonId) or on a path lesson (conceptId). */
export const Feedback = z
  .object({
    handoffId: z.string().regex(SESSION_ID).optional(),
    lessonId: z.string().regex(LESSON_ID).optional(),
    conceptId: z.string().min(1).max(200).optional(),
    walkthrough: z.string().min(1).max(200).optional(),
    rating: z.enum(RATINGS),
    wrong: z.boolean(),
    note: z.string().max(1000).optional(),
    sessionId: z.string().regex(SESSION_ID).optional(),
    at: time,
  })
  .refine(
    (f) =>
      (f.handoffId !== undefined && f.lessonId !== undefined) ||
      f.conceptId !== undefined ||
      f.walkthrough !== undefined,
    {
      message:
        'Give handoffId and lessonId for a lesson from work, conceptId for a path lesson, or walkthrough for a ' +
        'change walkthrough.',
    },
  );
export type Feedback = z.infer<typeof Feedback>;

export function handoffFileOf(projectDir: string, handoffId: string): string {
  if (!SESSION_ID.test(handoffId)) throw new Error(`Invalid handoff id: ${handoffId}`);
  return path.join(projectDir, HANDOFFS_DIR, `${handoffId}.json`);
}

/** Writes the whole file through a temp file and a rename, so a reader never sees half of it. */
export function writeHandoff(projectDir: string, handoff: Handoff): void {
  const file = handoffFileOf(projectDir, handoff.id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(Handoff.parse(handoff), null, 2)}\n`);
  fs.renameSync(temp, file);
}

export type HandoffRead = { ok: true; handoff: Handoff } | { ok: false; message: string };

export function readHandoff(projectDir: string, handoffId: string): HandoffRead {
  const file = handoffFileOf(projectDir, handoffId);
  if (!fs.existsSync(file)) return { ok: false, message: `No handoff ${handoffId}.` };
  try {
    const parsed = Handoff.safeParse(upgradeHandoff(JSON.parse(fs.readFileSync(file, 'utf8'))));
    if (parsed.success) return { ok: true, handoff: parsed.data };
    return { ok: false, message: `Handoff ${handoffId} is invalid: ${z.prettifyError(parsed.error)}` };
  } catch (error) {
    return { ok: false, message: `Handoff ${handoffId} is not valid JSON: ${(error as Error).message}` };
  }
}

/** Every handoff that parses, oldest first, and the files that don't. */
export function readHandoffs(projectDir: string): { handoffs: Handoff[]; invalid: string[] } {
  const dir = path.join(projectDir, HANDOFFS_DIR);
  if (!fs.existsSync(dir)) return { handoffs: [], invalid: [] };
  const handoffs: Handoff[] = [];
  const invalid: string[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const id = name.slice(0, -'.json'.length);
    const read = SESSION_ID.test(id) ? readHandoff(projectDir, id) : null;
    if (read?.ok) handoffs.push(read.handoff);
    else invalid.push(name);
  }
  handoffs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { handoffs, invalid };
}

export const lessonsLeft = (h: Handoff): Lesson[] => h.lessons.filter((l) => !(l.id in h.done));

export function appendFeedback(projectDir: string, feedback: Feedback): void {
  fs.appendFileSync(path.join(projectDir, FEEDBACK_FILE), `${JSON.stringify(Feedback.parse(feedback))}\n`);
}

export function readFeedback(projectDir: string): { feedback: Feedback[]; skipped: number } {
  const file = path.join(projectDir, FEEDBACK_FILE);
  if (!fs.existsSync(file)) return { feedback: [], skipped: 0 };
  const feedback: Feedback[] = [];
  let skipped = 0;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    try {
      const parsed = Feedback.safeParse(JSON.parse(line));
      if (parsed.success) feedback.push(parsed.data);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { feedback, skipped };
}
