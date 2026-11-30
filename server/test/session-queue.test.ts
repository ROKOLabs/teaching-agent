// The queue of work sessions: append, read and fold by session id.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  appendSessionEvent,
  foldSessions,
  PENDING_SESSIONS_FILE,
  readSessionEvents,
  SESSION_ID,
  type SessionEvent,
} from '../src/home/session-queue';

let minute = 0;
const at = () => new Date(Date.UTC(2026, 10, 23, 9, minute++)).toISOString();
const started = (sessionId: string, extra: Partial<SessionEvent> = {}): SessionEvent => ({
  event: 'started',
  sessionId,
  transcriptPath: `/t/${sessionId}.jsonl`,
  cwd: '/repo',
  source: 'startup',
  reminded: true,
  at: at(),
  ...(extra as object),
});
const ended = (sessionId: string, reason = 'prompt_input_exit'): SessionEvent => ({
  event: 'ended',
  sessionId,
  reason,
  at: at(),
});

describe('foldSessions', () => {
  it('opens a session on start and closes it on end', () => {
    const s1 = started('a');
    const e1 = ended('a');
    expect(foldSessions([s1, e1])).toEqual([
      {
        sessionId: 'a',
        firstStartedAt: s1.at,
        transcriptPath: '/t/a.jsonl',
        cwd: '/repo',
        starts: 1,
        endedAt: e1.at,
        endReason: 'prompt_input_exit',
        reminded: true,
        consolidatedThrough: null,
        consolidated: false,
        consolidatedAt: null,
        handoffIds: [],
      },
    ]);
  });

  it('records consolidations with their latest watermark, and a resume keeps them', () => {
    const consolidated = (handoffId: string | null, through: string | null): SessionEvent => ({
      event: 'consolidated',
      sessionId: 'a',
      handoffId,
      through,
      at: at(),
    });
    const [s] = foldSessions([
      started('a'),
      ended('a'),
      consolidated('h-1', '2026-11-23T09:30:00.000Z'),
      started('a', { source: 'resume' }),
      consolidated(null, '2026-11-25T10:00:00.000Z'),
      consolidated('h-3', '2026-11-24T10:00:00.000Z'),
    ]);
    expect(s).toMatchObject({
      consolidated: true,
      consolidatedThrough: '2026-11-25T10:00:00.000Z',
      handoffIds: ['h-1', 'h-3'],
      starts: 2,
      endedAt: null,
    });
  });

  it('reopens a session that /resume starts again, and keeps its first start', () => {
    const first = started('a');
    const [s] = foldSessions([first, ended('a', 'other'), ended('b', 'resume'), started('a', { source: 'resume' })]);
    expect(s).toMatchObject({ sessionId: 'a', firstStartedAt: first.at, starts: 2, endedAt: null, endReason: null });
  });

  it('gives /clear a new entry and counts a compact as another start of the same session', () => {
    const sessions = foldSessions([
      started('a'),
      started('a', { source: 'compact' }),
      ended('a', 'clear'),
      started('b', { source: 'clear' }),
    ]);
    expect(sessions.map((s) => [s.sessionId, s.starts, s.endReason])).toEqual([
      ['a', 2, 'clear'],
      ['b', 1, null],
    ]);
  });

  it('keeps an end without a start, and reminded when any start was reminded', () => {
    const [only, mixed] = foldSessions([
      ended('x'),
      started('y', { reminded: false }),
      started('y', { source: 'compact', reminded: true }),
    ]);
    expect(only).toMatchObject({ sessionId: 'x', firstStartedAt: null, starts: 0, endReason: 'prompt_input_exit' });
    expect(mixed?.reminded).toBe(true);
  });

  it('keeps the last transcript path given', () => {
    const [s] = foldSessions([
      started('a', { transcriptPath: null }),
      started('a', { transcriptPath: '/t/new.jsonl' }),
    ]);
    expect(s?.transcriptPath).toBe('/t/new.jsonl');
  });
});

describe('the queue file', () => {
  it('appends events and reads them back, skipping bad lines', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-queue-'));
    expect(readSessionEvents(dir)).toEqual({ events: [], skipped: 0 });
    const s = started('a');
    appendSessionEvent(dir, s);
    const bad = [
      'not json',
      '{"event":"started","sessionId":"../x"}',
      '{"event":"consolidated","sessionId":"a","handoffId":"../h","through":null,"at":"2026-11-23T09:00:00Z"}',
      '{"event":"consolidated","sessionId":"a","handoffId":null,"through":"soon","at":"2026-11-23T09:00:00Z"}',
    ];
    fs.appendFileSync(path.join(dir, PENDING_SESSIONS_FILE), `${bad.join('\n')}\n`);
    const e = ended('a');
    appendSessionEvent(dir, e);
    const c: SessionEvent = { event: 'consolidated', sessionId: 'a', handoffId: 'h-1', through: null, at: at() };
    appendSessionEvent(dir, c);
    expect(readSessionEvents(dir)).toEqual({ events: [s, e, c], skipped: 4 });
  });
});

describe('SESSION_ID', () => {
  it('accepts uuids and rejects path characters', () => {
    expect(SESSION_ID.test('3f2a9c1b-0d4e-4c1a-9b7e-2f1d0c3b4a5e')).toBe(true);
    for (const bad of ['', '../x', 'a/b', 'a\\b', 'a.b', 'x'.repeat(101)])
      expect(SESSION_ID.test(bad), bad).toBe(false);
  });
});
