import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { LESSON_ID, lessonsLeft, readHandoff, writeHandoff } from '../home/handoff-store';
import { SESSION_ID } from '../home/session-queue';
import { personalForTool } from './personal';
import { fail, ok, projectRootInput } from './shared';

export function registerHandoffsMarkDone(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'handoffs_mark_done',
    {
      description:
        'Mark one lesson of a handoff as taught, or the whole handoff without lessonId. A stopped learning ' +
        'session resumes at the first lesson that is not done.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        handoffId: z.string().regex(SESSION_ID),
        lessonId: z.string().regex(LESSON_ID).optional().describe('L1, L2…; omit to mark every lesson.'),
      }),
      outputSchema: z.object({ handoffId: z.string(), lessonsLeft: z.number() }),
    },
    async ({ projectRoot, handoffId, lessonId }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const read = readHandoff(personal.value.dir, handoffId);
      if (!read.ok) return fail(read.message);
      const { handoff } = read;
      const ids = lessonId ? [lessonId] : handoff.lessons.map((l) => l.id);
      if (lessonId && !handoff.lessons.some((l) => l.id === lessonId)) {
        return fail(`Handoff ${handoffId} has no lesson ${lessonId}.`);
      }
      const at = ctx.now().toISOString();
      const done = { ...handoff.done };
      for (const id of ids) done[id] ??= at;
      const updated = { ...handoff, done };
      writeHandoff(personal.value.dir, updated);
      return ok({ handoffId, lessonsLeft: lessonsLeft(updated).length });
    },
  );
}
