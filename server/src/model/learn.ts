// Which work sessions a learning session takes next, and which concepts it checks first
// (docs/design.md §5, §6). Pure functions over the queue, the moments and the evidence.
import type { QueuedSession } from '../home/session-queue';
import type { Moment, OfferDecline } from '../home/work-store';
import type { Band } from './confidence';
import { MODEL } from './config';

export type TranscriptState = 'present' | 'gone' | 'none';

export type SessionState =
  /** Has moments that no handoff covers yet, and is over. */
  | 'ready'
  /** Has new moments but may still be running. */
  | 'running'
  /** Never recorded a moment: no capture, or nothing to teach. */
  | 'no-moments'
  /** Every moment is in a handoff. */
  | 'done'
  /** The learning session that asks. */
  | 'current';

export interface SessionView {
  session: QueuedSession;
  state: SessionState;
  /** The moments after the session's watermark, oldest first. */
  newMoments: Moment[];
  transcript: TranscriptState;
}

/** Moments after the session's last consolidation, oldest first. */
export const momentsAfter = (moments: readonly Moment[], through: string | null): Moment[] =>
  moments.filter((m) => through === null || m.at > through).sort((a, b) => a.at.localeCompare(b.at));

/**
 * The state of one queued session. A session is over when it ended, or when its transcript (or,
 * without one, its last moment) has not changed for the quiet period: SessionEnd does not fire on
 * a hard kill (docs/design.md §1).
 */
export function sessionState(input: {
  session: QueuedSession;
  moments: readonly Moment[];
  /** The transcript's last change in ms, or null when there is no file. */
  transcriptChangedAt: number | null;
  now: Date;
  currentSessionId: string | null;
}): SessionView {
  const { session, moments, transcriptChangedAt, now } = input;
  const transcript: TranscriptState =
    session.transcriptPath === null ? 'none' : transcriptChangedAt === null ? 'gone' : 'present';
  const newMoments = momentsAfter(moments, session.consolidatedThrough);
  const view = (state: SessionState): SessionView => ({ session, state, newMoments, transcript });
  if (session.sessionId === input.currentSessionId) return view('current');
  if (moments.length === 0) return view('no-moments');
  if (newMoments.length === 0) return view('done');
  if (session.endedAt !== null) return view('ready');
  const lastMoment = Date.parse(newMoments.at(-1)?.at ?? '');
  const lastChange = transcriptChangedAt ?? lastMoment;
  const quietMs = MODEL.learn.sessionQuietMinutes * 60_000;
  return view(now.getTime() - lastChange >= quietMs ? 'ready' : 'running');
}

export interface CheckCandidate {
  conceptId: string;
  why: string;
}

/**
 * The concepts to check at the start of a learning session: not assessed, declined with
 * "later" first (oldest decline first), then the concepts of the oldest open work, in order.
 */
export function checkFirst(input: {
  declines: readonly OfferDecline[];
  touched: readonly { conceptId: string; workItem: string | null }[];
  bandOf: (conceptId: string) => Band;
  known: (conceptId: string) => boolean;
  max: number;
}): CheckCandidate[] {
  const picked = new Map<string, string>();
  const add = (conceptId: string, why: string) => {
    if (picked.size >= input.max || picked.has(conceptId)) return;
    if (!input.known(conceptId) || input.bandOf(conceptId) !== 'not-assessed') return;
    picked.set(conceptId, why);
  };
  const declines = [...input.declines].sort((a, b) => a.at.localeCompare(b.at));
  for (const d of declines) add(d.conceptId, `you chose "later" on ${d.day}`);
  for (const t of input.touched) add(t.conceptId, t.workItem ? `came up in ${t.workItem}` : 'came up in your work');
  return [...picked].map(([conceptId, why]) => ({ conceptId, why }));
}
