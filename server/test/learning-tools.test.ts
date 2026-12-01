// The learning session tools against the payments-api fixture and a synthetic transcript, in both
// protocol eras: handoffs_pending, session_digest, handoffs_save, handoffs_mark_done and
// feedback_record.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectDirOf } from '../src/home/data-home';
import { readFeedback, readHandoff } from '../src/home/handoff-store';
import { appendSessionEvent, foldSessions, readSessionEvents } from '../src/home/session-queue';
import { appendMoment, type Moment } from '../src/home/work-store';
import { checkFirst, sessionState } from '../src/model/learn';
import { projectIdOf } from '../src/project/project-id';
import { NOT_ENABLED } from '../src/tools/shared';
import { type Connected, connect, type Era, textOf } from './helpers';
import { FIXED_NOW, openPathFor, type TempProject, tempProject } from './project-fixture';

type Result = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };
const ids = { a: 'aaaa-1', b: 'bbbb-2', c: 'cccc-3', d: 'dddd-4', learn: 'eeee-5' };
const MIN = 60_000;
const at = (minutesBeforeNow: number) => new Date(Date.parse(FIXED_NOW) - minutesBeforeNow * MIN).toISOString();

const moment = (sessionId: string, minutesBeforeNow: number, extra: Partial<Moment> = {}): Moment => ({
  id: `${sessionId}-${minutesBeforeNow}`,
  at: at(minutesBeforeNow),
  sessionId,
  type: 'decision',
  summary: 'Kept the key insert and the payment insert in one transaction.',
  conceptIds: [],
  codeRefs: [],
  stable: true,
  workItem: 'PAY-7',
  ...extra,
});

describe.each<Era>(['legacy', 'modern'])('learning session tools (%s era)', (era) => {
  let project: TempProject;
  let conn: Connected;

  beforeAll(async () => {
    project = tempProject('payments-api');
    conn = await connect(era, project.options);
  });
  afterAll(async () => {
    await conn.close();
    project.cleanup();
  });

  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await conn.client.callTool({ name, arguments: { projectRoot: project.repo, ...args } })) as Result;
  const okCall = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await call(name, args);
    expect(result.isError, textOf(result)).toBeFalsy();
    // biome-ignore lint/suspicious/noExplicitAny: tests read nested tool output freely
    return result.structuredContent as Record<string, any>;
  };
  const dir = () => projectDirOf(project.dataHome, projectIdOf(project.repo).id);
  const pending = () => okCall('handoffs_pending', { sessionId: ids.learn });

  /** A transcript in the temp folder, changed `minutesBeforeNow` ago. */
  const transcript = (name: string, lines: object[], minutesBeforeNow: number) => {
    const file = path.join(project.outside, `${name}.jsonl`);
    fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
    const time = new Date(Date.parse(FIXED_NOW) - minutesBeforeNow * MIN);
    fs.utimesSync(file, time, time);
    return file;
  };
  const started = (sessionId: string, minutesBeforeNow: number, transcriptPath: string | null) =>
    appendSessionEvent(dir(), {
      event: 'started',
      sessionId,
      transcriptPath,
      cwd: project.repo,
      source: 'startup',
      reminded: true,
      at: at(minutesBeforeNow),
    });
  const ended = (sessionId: string, minutesBeforeNow: number) =>
    appendSessionEvent(dir(), { event: 'ended', sessionId, reason: 'other', at: at(minutesBeforeNow) });

  it('needs an enabled project', async () => {
    const result = await call('handoffs_pending', { sessionId: ids.learn });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(NOT_ENABLED);
  });

  it('lists ready sessions oldest first, leaves out running and empty ones, and picks checks', async () => {
    await okCall('project_enable');
    openPathFor(dir(), ['data.transactions.basics', 'api.http.idempotency', 'project.payments.idempotency-keys']);
    const aPath = transcript(
      'a',
      [
        { type: 'user', timestamp: at(300), message: { content: 'Add refunds to PaymentService.' } },
        {
          type: 'assistant',
          timestamp: at(290),
          message: {
            content: [
              { type: 'text', text: 'Editing the service.' },
              {
                type: 'tool_use',
                id: 't1',
                name: 'Edit',
                input: { file_path: path.join(project.repo, 'src', 'Payments', 'PaymentService.cs') },
              },
            ],
          },
        },
        { type: 'user', timestamp: at(100), message: { content: 'Why not two transactions?' } },
      ],
      100,
    );
    started(ids.a, 300, aPath);
    appendMoment(dir(), moment(ids.a, 290, { conceptIds: ['data.transactions.basics'] }));
    appendMoment(dir(), moment(ids.a, 280));
    ended(ids.a, 100);

    started(ids.b, 60, transcript('b', [], 5));
    appendMoment(dir(), moment(ids.b, 10));

    started(ids.c, 200, null);
    ended(ids.c, 190);

    started(ids.d, 250, path.join(project.outside, 'deleted.jsonl'));
    appendMoment(dir(), moment(ids.d, 240, { workItem: 'PAY-9' }));
    ended(ids.d, 230);

    started(ids.learn, 1, null);
    appendMoment(dir(), moment(ids.learn, 1));

    await okCall('offer_decline', { conceptId: 'project.payments.idempotency-keys', sessionId: ids.b });

    const result = await pending();
    expect(result.openHandoffs).toEqual([]);
    expect(result.readySessions).toEqual([
      { sessionId: ids.a, startedAt: at(300), newMoments: 2, workItems: ['PAY-7'], transcript: 'present' },
      { sessionId: ids.d, startedAt: at(250), newMoments: 1, workItems: ['PAY-9'], transcript: 'gone' },
    ]);
    expect(result.runningSessions).toBe(1);
    expect(result.sessionsWithoutMoments).toBe(1);
    expect(result.checkFirst.map((c: { id: string; why: string }) => [c.id, c.why])).toEqual([
      ['project.payments.idempotency-keys', 'you chose "later" on 2026-11-02'],
      ['data.transactions.basics', 'came up in PAY-7'],
    ]);
    expect(result.projectGraph).toBe('valid');
  });

  it('digests a ready session: moments, edited files and the transcript page', async () => {
    const a = await okCall('session_digest', { sessionId: ids.a });
    expect(a.transcript).toBe('present');
    expect(a.moments.map((m: { id: string }) => m.id)).toEqual([`${ids.a}-290`, `${ids.a}-280`]);
    expect(a.editedFiles).toEqual(['src/Payments/PaymentService.cs']);
    expect(a.page).toContain('developer: Add refunds to PaymentService.');
    expect(a.nextCursor).toBeNull();

    const d = await okCall('session_digest', { sessionId: ids.d });
    expect([d.transcript, d.moments.length, d.page]).toEqual(['gone', 1, '']);

    const unknown = await call('session_digest', { sessionId: 'nope-0' });
    expect(textOf(unknown)).toMatch(/not in the queue/);
  });

  const lesson = (conceptIds: string[]) => ({
    kind: 'decision',
    title: 'One transaction for both inserts',
    conceptIds,
    whatHappened: 'You kept the key insert and the payment insert in one transaction.',
    keyPoint: 'Both writes succeed or fail together, so a retry cannot charge twice.',
  });

  it('saves a handoff, closes the session up to its last moment, and refuses unknown ids', async () => {
    const bad = await call('handoffs_save', { sessionId: ids.a, lessons: [lesson(['data.transactions.basic'])] });
    expect(textOf(bad)).toMatch(/Unknown concept id\(s\): data\.transactions\.basic \(similar: .*basics/);

    const saved = await okCall('handoffs_save', {
      sessionId: ids.a,
      lessons: [lesson(['data.transactions.basics']), lesson(['project.payments.idempotency-keys'])],
    });
    expect(saved.lessons).toBe(2);
    expect(saved.through).toBe(at(280));
    const read = readHandoff(dir(), saved.handoffId);
    expect(read.ok && [read.handoff.workItem, read.handoff.source, read.handoff.lessons.map((l) => l.id)]).toEqual([
      'PAY-7',
      'transcript',
      ['L1', 'L2'],
    ]);

    const empty = await okCall('handoffs_save', { sessionId: ids.d, lessons: [] });
    expect(empty).toEqual({ handoffId: null, lessons: 0, through: at(240) });

    const again = await call('handoffs_save', { sessionId: ids.a, lessons: [] });
    expect(textOf(again)).toMatch(/no moments that a handoff does not cover/);

    const result = await pending();
    expect(result.readySessions).toEqual([]);
    expect(result.openHandoffs).toEqual([
      {
        id: saved.handoffId,
        workItem: 'PAY-7',
        createdAt: FIXED_NOW,
        source: 'transcript',
        lessonsLeft: 2,
        lessonsOpen: 2,
      },
    ]);
    expect(result.next.id).toBe(saved.handoffId);
    expect(result.next.lessons.map((l: { id: string; title: string }) => [l.id, l.title])).toEqual([
      ['L1', 'One transaction for both inserts'],
      ['L2', 'One transaction for both inserts'],
    ]);
  });

  it('brings a session back with only its newer moments, and digests from the watermark', async () => {
    appendMoment(dir(), moment(ids.a, 50, { summary: 'Agreed to return 409 on a reused key.' }));
    const result = await pending();
    expect(
      result.readySessions.map((s: { sessionId: string; newMoments: number }) => [s.sessionId, s.newMoments]),
    ).toEqual([[ids.a, 1]]);
    const a = await okCall('session_digest', { sessionId: ids.a });
    expect(a.moments.map((m: { id: string }) => m.id)).toEqual([`${ids.a}-50`]);
    expect(a.page).toContain('Why not two transactions?');
    expect(a.page).not.toContain('Add refunds');
  });

  it('after a later consolidation, digests only the transcript written since that run', async () => {
    await okCall('handoffs_save', { sessionId: ids.a, lessons: [] });
    const later = new Date(Date.parse(FIXED_NOW) + 10 * MIN).toISOString();
    fs.appendFileSync(
      path.join(project.outside, 'a.jsonl'),
      `${JSON.stringify({ type: 'user', timestamp: later, message: { content: 'Now add partial refunds.' } })}\n`,
    );
    appendMoment(dir(), { ...moment(ids.a, 0), id: `${ids.a}-later`, at: later });
    const a = await okCall('session_digest', { sessionId: ids.a });
    expect(a.moments.map((m: { id: string }) => m.id)).toEqual([`${ids.a}-later`]);
    expect(a.page).toContain('Now add partial refunds.');
    expect(a.page).not.toContain('Why not two transactions?');
    await okCall('handoffs_save', { sessionId: ids.a, lessons: [] });
  });

  it('marks lessons done one at a time, and records feedback', async () => {
    const [open] = (await pending()).openHandoffs;
    expect(await okCall('handoffs_mark_done', { handoffId: open.id, lessonId: 'L1' })).toEqual({
      handoffId: open.id,
      lessonsLeft: 1,
    });
    expect((await pending()).next.lessons.map((l: { id: string }) => l.id)).toEqual(['L2']);
    expect(textOf(await call('handoffs_mark_done', { handoffId: open.id, lessonId: 'L7' }))).toMatch(/no lesson L7/);

    await okCall('feedback_record', { handoffId: open.id, lessonId: 'L1', rating: 'useful', sessionId: ids.learn });
    await okCall('feedback_record', {
      handoffId: open.id,
      lessonId: 'L2',
      rating: 'not_useful',
      wrong: true,
      note: 'The key is checked before the transaction.',
    });
    expect(textOf(await call('feedback_record', { handoffId: open.id, lessonId: 'L9', rating: 'ok' }))).toMatch(
      /no lesson L9/,
    );
    expect(readFeedback(dir()).feedback.map((f) => [f.lessonId, f.rating, f.wrong])).toEqual([
      ['L1', 'useful', false],
      ['L2', 'not_useful', true],
    ]);

    await okCall('handoffs_mark_done', { handoffId: open.id });
    const after = await pending();
    expect([after.openHandoffs, after.next]).toEqual([[], null]);
    expect(foldSessions(readSessionEvents(dir()).events).find((s) => s.sessionId === ids.a)?.handoffIds).toHaveLength(
      1,
    );
  });
});

describe('sessionState', () => {
  const session = {
    sessionId: 's',
    firstStartedAt: at(100),
    transcriptPath: '/t/s.jsonl',
    cwd: null,
    starts: 1,
    endedAt: null,
    endReason: null,
    reminded: true,
    consolidatedThrough: null,
    consolidated: false,
    consolidatedAt: null,
    handoffIds: [],
  };
  const now = new Date(FIXED_NOW);
  const state = (changedMinutesAgo: number | null, moments = [moment('s', 40)]) =>
    sessionState({
      session,
      moments,
      transcriptChangedAt: changedMinutesAgo === null ? null : Date.parse(FIXED_NOW) - changedMinutesAgo * MIN,
      now,
      currentSessionId: 'other',
    });

  it('waits 30 quiet minutes for a session without an end', () => {
    expect(state(29).state).toBe('running');
    expect(state(30).state).toBe('ready');
    expect(state(null).transcript).toBe('gone');
    expect(state(null).state).toBe('ready');
    expect(state(5, []).state).toBe('no-moments');
  });
});

describe('checkFirst', () => {
  it('takes declines oldest first, then touched concepts, only known and not assessed, up to the limit', () => {
    const decline = (conceptId: string, day: string) => ({ conceptId, day, at: `${day}T10:00:00.000Z` });
    const picks = checkFirst({
      declines: [decline('b', '2026-11-03'), decline('a', '2026-11-01'), decline('x', '2026-11-01')],
      touched: [
        { conceptId: 'b', workItem: null },
        { conceptId: 'c', workItem: 'PAY-1' },
        { conceptId: 'known-band', workItem: null },
        { conceptId: 'd', workItem: null },
      ],
      bandOf: (id) => (id === 'known-band' ? 'familiar' : 'not-assessed'),
      known: (id) => id !== 'x',
      max: 3,
    });
    expect(picks).toEqual([
      { conceptId: 'a', why: 'you chose "later" on 2026-11-01' },
      { conceptId: 'b', why: 'you chose "later" on 2026-11-03' },
      { conceptId: 'c', why: 'came up in PAY-1' },
    ]);
  });
});
