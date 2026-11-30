import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { appendFeedback, LESSON_ID, RATINGS, readHandoff } from '../home/handoff-store';
import { SESSION_ID } from '../home/session-queue';
import { personalForTool } from './personal';
import { fail, ok, projectRootInput } from './shared';

export function registerFeedbackRecord(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'feedback_record',
    {
      description:
        "Record the developer's feedback on a lesson: how useful it was, and whether anything in it is wrong " +
        '(with what, in their words).',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        handoffId: z.string().regex(SESSION_ID),
        lessonId: z.string().regex(LESSON_ID),
        rating: z.enum(RATINGS),
        wrong: z.boolean().default(false).describe('True when the developer says something in the lesson is wrong.'),
        note: z.string().max(1000).optional().describe("What is wrong, or other remarks, in the developer's words."),
        sessionId: z.string().regex(SESSION_ID).optional().describe('The id of this learning session.'),
      }),
      outputSchema: z.object({ handoffId: z.string(), lessonId: z.string(), at: z.string() }),
    },
    async ({ projectRoot, handoffId, lessonId, rating, wrong, note, sessionId }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const read = readHandoff(personal.value.dir, handoffId);
      if (!read.ok) return fail(read.message);
      if (!read.handoff.lessons.some((l) => l.id === lessonId)) {
        return fail(`Handoff ${handoffId} has no lesson ${lessonId}.`);
      }
      const at = ctx.now().toISOString();
      appendFeedback(personal.value.dir, { handoffId, lessonId, rating, wrong, note, sessionId, at });
      return ok({ handoffId, lessonId, at });
    },
  );
}
