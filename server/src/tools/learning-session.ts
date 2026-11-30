// Helpers shared by the learning session tools: the queued work sessions with their moments, and
// the known concept ids for a check of the agent's input.
import fs from 'node:fs';
import type { ToolContext } from '../context';
import { foldSessions, readSessionEvents } from '../home/session-queue';
import { readMoments } from '../home/work-store';
import { type SessionView, sessionState } from '../model/learn';
import type { Personal } from './personal';
import { graphForTool } from './shared';

/** The transcript's last change in ms, or null when the file is missing. */
export function changedAt(file: string | null): number | null {
  if (file === null) return null;
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

/** Every queued session of the project with its state, in queue order. */
export function sessionViews(
  ctx: ToolContext,
  dir: string,
  currentSessionId: string | null,
): { views: SessionView[]; warnings: string[] } {
  const { events, skipped } = readSessionEvents(dir);
  const warnings: string[] = [];
  if (skipped > 0) warnings.push(`${skipped} line(s) of pending-sessions.jsonl could not be read and were skipped.`);
  const now = ctx.now();
  const views = foldSessions(events).map((session) => {
    const { moments, skipped: badMoments } = readMoments(dir, session.sessionId);
    if (badMoments > 0) warnings.push(`${badMoments} moment line(s) of ${session.sessionId} were skipped.`);
    return sessionState({
      session,
      moments,
      transcriptChangedAt: changedAt(session.transcriptPath),
      now,
      currentSessionId,
    });
  });
  return { views, warnings };
}

/** The concept ids a lesson or a check may use: the merged graph and the discovered concepts. */
export function knownConcepts(ctx: ToolContext, projectRoot: string | undefined, personal: Personal): Set<string> {
  const known = new Set(personal.graph.discovered.map((d) => d.id));
  const loaded = graphForTool(ctx, { projectRoot });
  if (loaded.ok) for (const c of loaded.value.graph.concepts) known.add(c.id);
  return known;
}
