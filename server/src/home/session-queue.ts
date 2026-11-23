// The queue of work sessions (docs/design.md §1, §4): pending-sessions.jsonl in a project's data
// folder. The session hooks append one event per line and never rewrite the file, so two
// sessions can write at once. Readers fold the events by session id.
import fs from 'node:fs';
import path from 'node:path';

export const PENDING_SESSIONS_FILE = 'pending-sessions.jsonl';

/** A session id becomes a file name (moments/<id>.jsonl), so only these characters. */
export const SESSION_ID = /^[A-Za-z0-9_-]{1,100}$/;

export interface SessionStarted {
  event: 'started';
  sessionId: string;
  /** Null when the agent gives none. The file may not exist yet, or ever. */
  transcriptPath: string | null;
  cwd: string | null;
  /** startup, resume, clear, compact or fork in Claude Code. */
  source: string | null;
  /** Whether the capture reminder was injected. */
  reminded: boolean;
  at: string;
}

export interface SessionEnded {
  event: 'ended';
  sessionId: string;
  reason: string | null;
  at: string;
}

export type SessionEvent = SessionStarted | SessionEnded;

// Checked by hand, not with zod: the hook CLI bundles this file and must start fast.
const isText = (v: unknown): v is string => typeof v === 'string';
const isTextOrNull = (v: unknown) => v === null || isText(v);
const isTime = (v: unknown) => isText(v) && !Number.isNaN(Date.parse(v));

/** The event, or null when the value is not a valid event. */
export function parseSessionEvent(value: unknown): SessionEvent | null {
  if (typeof value !== 'object' || value === null) return null;
  const e = value as Record<string, unknown>;
  if (!isText(e.sessionId) || !SESSION_ID.test(e.sessionId) || !isTime(e.at)) return null;
  if (e.event === 'started') {
    const fields = [e.transcriptPath, e.cwd, e.source];
    if (!fields.every(isTextOrNull) || typeof e.reminded !== 'boolean') return null;
    return {
      event: 'started',
      sessionId: e.sessionId,
      transcriptPath: e.transcriptPath as string | null,
      cwd: e.cwd as string | null,
      source: e.source as string | null,
      reminded: e.reminded,
      at: e.at as string,
    };
  }
  if (e.event === 'ended' && isTextOrNull(e.reason)) {
    return { event: 'ended', sessionId: e.sessionId, reason: e.reason as string | null, at: e.at as string };
  }
  return null;
}

export function appendSessionEvent(projectDir: string, event: SessionEvent): void {
  fs.appendFileSync(path.join(projectDir, PENDING_SESSIONS_FILE), `${JSON.stringify(event)}\n`);
}

/** Every valid event, in file order. Lines that don't parse are skipped and counted. */
export function readSessionEvents(projectDir: string): { events: SessionEvent[]; skipped: number } {
  const file = path.join(projectDir, PENDING_SESSIONS_FILE);
  if (!fs.existsSync(file)) return { events: [], skipped: 0 };
  const events: SessionEvent[] = [];
  let skipped = 0;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    try {
      const event = parseSessionEvent(JSON.parse(line));
      if (event) events.push(event);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { events, skipped };
}

export interface QueuedSession {
  sessionId: string;
  /** Null when only an ended event was seen (the start was lost or came from before the queue). */
  firstStartedAt: string | null;
  /** The latest transcript path given. */
  transcriptPath: string | null;
  cwd: string | null;
  /** How many times the session started: resume, clear and compact start it again. */
  starts: number;
  /** Null while the session is open: no end, or a start after the last end. */
  endedAt: string | null;
  endReason: string | null;
  /** True when any start injected the capture reminder. */
  reminded: boolean;
}

/** One entry per session id, in order of first appearance. */
export function foldSessions(events: readonly SessionEvent[]): QueuedSession[] {
  const sessions = new Map<string, QueuedSession>();
  for (const e of events) {
    let s = sessions.get(e.sessionId);
    if (!s) {
      s = {
        sessionId: e.sessionId,
        firstStartedAt: null,
        transcriptPath: null,
        cwd: null,
        starts: 0,
        endedAt: null,
        endReason: null,
        reminded: false,
      };
      sessions.set(e.sessionId, s);
    }
    if (e.event === 'started') {
      s.firstStartedAt ??= e.at;
      s.transcriptPath = e.transcriptPath ?? s.transcriptPath;
      s.cwd = e.cwd ?? s.cwd;
      s.starts++;
      s.reminded ||= e.reminded;
      s.endedAt = null;
      s.endReason = null;
    } else {
      s.endedAt = e.at;
      s.endReason = e.reason;
    }
  }
  return [...sessions.values()];
}
