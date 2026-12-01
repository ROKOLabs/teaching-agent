// SessionStart and SessionEnd hooks (docs/design.md §1, §6). In an enabled project they queue
// the session for the learn skill, and SessionStart injects the capture reminder. In any other
// repo they write nothing and say nothing (per-project opt-in, §4). Both must stay fast: the
// SessionEnd budget is 1.5 s in total.
import type { ToolContext } from '../context';
import { isEnabled, projectDirOf } from '../home/data-home';
import { appendSessionEvent, SESSION_ID } from '../home/session-queue';
import { projectIdOf } from '../project/project-id';
import { resolveProject } from '../project/resolve';

/** The fields the session hooks read. Claude Code sends more. */
interface SessionHookInput {
  session_id?: unknown;
  transcript_path?: unknown;
  cwd?: unknown;
  source?: unknown;
  reason?: unknown;
}

export interface SessionStartOutput {
  hookSpecificOutput: { hookEventName: 'SessionStart'; additionalContext: string };
}

/** Turns the reminder off, so its effect can be measured (docs/design.md §6). */
export const REMINDER_ENV = 'ROKO_LEARNING_CAPTURE_REMINDER';

export function captureReminder(sessionId: string): string {
  return (
    'Learning mode is on in this project (Roko learning harness). Before you read or change code for a ' +
    'task in this session, invoke the learning:capture skill with the Skill tool and follow it while you ' +
    `work. It records learning moments with moments_record and sessionId ${sessionId}, explains only ` +
    'decisions the developer agreed to and steps that were verified, and offers a short check when the ' +
    'task touches a concept the developer has not been assessed on. Learning never blocks or slows the task. ' +
    'While learning:onboard, learning:learn, learning:project-graph or learning:walkthrough runs, it records its own evidence, or none: skip capture until it ends.'
  );
}

const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** The session id and the project's data folder, or null when the hook should do nothing. */
function enabledSession(
  input: unknown,
  ctx: ToolContext,
): { sessionId: string; dir: string; cwd: string | null } | null {
  if (typeof input !== 'object' || input === null) return null;
  const fields = input as SessionHookInput;
  const sessionId = text(fields.session_id);
  if (sessionId === null || !SESSION_ID.test(sessionId)) return null;
  const cwd = text(fields.cwd);
  const resolution = resolveProject({ projectRoot: cwd ?? undefined, env: ctx.env, cwd: ctx.cwd });
  if (!resolution.ok) return null;
  const { id } = projectIdOf(resolution.repoRoot);
  if (!isEnabled(ctx.dataHome, id)) return null;
  return { sessionId, dir: projectDirOf(ctx.dataHome, id), cwd };
}

export function sessionStarted(input: unknown, ctx: ToolContext): SessionStartOutput | null {
  const session = enabledSession(input, ctx);
  if (!session) return null;
  const fields = input as SessionHookInput;
  const reminded = ctx.env[REMINDER_ENV]?.toLowerCase() !== 'off';
  appendSessionEvent(session.dir, {
    event: 'started',
    sessionId: session.sessionId,
    transcriptPath: text(fields.transcript_path),
    cwd: session.cwd,
    source: text(fields.source),
    reminded,
    at: ctx.now().toISOString(),
  });
  if (!reminded) return null;
  return {
    hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: captureReminder(session.sessionId) },
  };
}

export function sessionEnded(input: unknown, ctx: ToolContext): null {
  const session = enabledSession(input, ctx);
  if (!session) return null;
  appendSessionEvent(session.dir, {
    event: 'ended',
    sessionId: session.sessionId,
    reason: text((input as SessionHookInput).reason),
    at: ctx.now().toISOString(),
  });
  return null;
}
