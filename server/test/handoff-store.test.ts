// Handoffs and lesson feedback in the data home.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  appendFeedback,
  FEEDBACK_FILE,
  HANDOFFS_DIR,
  type Handoff,
  handoffFileOf,
  type Lesson,
  lessonsLeft,
  readFeedback,
  readHandoff,
  readHandoffs,
  writeHandoff,
} from '../src/home/handoff-store';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-store-'));

const lesson = (n: number): Lesson => ({
  id: `L${n}`,
  kind: 'decision',
  title: `Lesson ${n}`,
  conceptIds: ['data.transactions.basics'],
  whatHappened: 'Kept the two inserts in one transaction.',
  keyPoint: 'A transaction makes both writes succeed or fail together.',
  codeRefs: [],
  momentIds: [],
});

const handoff = (id: string, createdAt: string, lessons = [lesson(1), lesson(2)]): Handoff => ({
  id,
  createdAt,
  sessionIds: ['3f2a9c1b-0d4e-4c1a-9b7e-2f1d0c3b4a5e'],
  workItem: 'PROJ-1',
  source: 'transcript',
  lessons,
  done: {},
});

describe('handoffs', () => {
  it('writes, reads back, and lists oldest first', () => {
    const dir = tempDir();
    writeHandoff(dir, handoff('b', '2026-11-25T10:00:00.000Z'));
    writeHandoff(dir, handoff('a', '2026-11-24T10:00:00.000Z'));
    fs.writeFileSync(path.join(dir, HANDOFFS_DIR, 'broken.json'), '{');
    const read = readHandoff(dir, 'a');
    expect(read.ok && read.handoff.workItem).toBe('PROJ-1');
    const { handoffs, invalid } = readHandoffs(dir);
    expect(handoffs.map((h) => h.id)).toEqual(['a', 'b']);
    expect(invalid).toEqual(['broken.json']);
    expect(fs.readdirSync(path.join(dir, HANDOFFS_DIR)).some((f) => f.endsWith('.tmp'))).toBe(false);
  });

  it('keeps done lessons, so a stop resumes at the next one', () => {
    const dir = tempDir();
    const h = handoff('a', '2026-11-24T10:00:00.000Z');
    writeHandoff(dir, { ...h, done: { L1: '2026-11-30T10:00:00.000Z' } });
    const read = readHandoff(dir, 'a');
    expect(read.ok && lessonsLeft(read.handoff).map((l) => l.id)).toEqual(['L2']);
  });

  it('refuses more than 8 lessons, no lessons, and ids that are not file names', () => {
    const dir = tempDir();
    const nine = Array.from({ length: 9 }, (_, i) => lesson(i + 1));
    expect(() => writeHandoff(dir, handoff('a', '2026-11-24T10:00:00.000Z', nine))).toThrow();
    expect(() => writeHandoff(dir, handoff('a', '2026-11-24T10:00:00.000Z', []))).toThrow();
    expect(() => handoffFileOf(dir, '../x')).toThrow(/Invalid handoff id/);
    expect(readHandoff(dir, 'missing')).toEqual({ ok: false, message: 'No handoff missing.' });
  });
});

describe('feedback', () => {
  it('appends lines and reads them back, skipping bad ones', () => {
    const dir = tempDir();
    const f = {
      handoffId: 'a',
      lessonId: 'L1',
      rating: 'useful' as const,
      wrong: false,
      at: '2026-11-30T10:00:00.000Z',
    };
    appendFeedback(dir, f);
    fs.appendFileSync(path.join(dir, FEEDBACK_FILE), '{"rating":"great"}\n');
    appendFeedback(dir, { ...f, lessonId: 'L2', rating: 'not_useful', wrong: true, note: 'The id is not unique.' });
    const { feedback, skipped } = readFeedback(dir);
    expect(feedback.map((x) => [x.lessonId, x.rating, x.wrong])).toEqual([
      ['L1', 'useful', false],
      ['L2', 'not_useful', true],
    ]);
    expect(skipped).toBe(1);
  });
});
