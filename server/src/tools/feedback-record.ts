import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { appendFeedback, LESSON_ID, RATINGS, readHandoff } from '../home/handoff-store';
import { SESSION_ID } from '../home/session-queue';
import { knownConcepts } from './learning-session';
import { personalForTool, similarIds } from './personal';
import { fail, ok, projectRootInput } from './shared';

export function registerFeedbackRecord(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'feedback_record',
    {
      description:
        "Record the developer's feedback on a lesson: how useful it was, and whether anything in it is wrong " +
        '(with what, in their words). For a lesson from work pass handoffId and lessonId; for a path lesson pass ' +
        'conceptId; for a change walkthrough pass walkthrough.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        handoffId: z.string().regex(SESSION_ID).optional(),
        lessonId: z.string().regex(LESSON_ID).optional(),
        conceptId: z.string().min(1).max(200).optional().describe('The concept of a path lesson.'),
        walkthrough: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe('What a change walkthrough covered, for example a branch name or PR #32777.'),
        rating: z.enum(RATINGS),
        wrong: z.boolean().default(false).describe('True when the developer says something in the lesson is wrong.'),
        note: z.string().max(1000).optional().describe("What is wrong, or other remarks, in the developer's words."),
        sessionId: z.string().regex(SESSION_ID).optional().describe('The id of this learning session.'),
      }),
      outputSchema: z.object({ at: z.string() }),
    },
    async ({ projectRoot, handoffId, lessonId, conceptId, walkthrough, rating, wrong, note, sessionId }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      if (handoffId !== undefined && lessonId !== undefined) {
        const read = readHandoff(personal.value.dir, handoffId);
        if (!read.ok) return fail(read.message);
        if (!read.handoff.lessons.some((l) => l.id === lessonId)) {
          return fail(`Handoff ${handoffId} has no lesson ${lessonId}.`);
        }
      } else if (conceptId !== undefined) {
        const known = knownConcepts(ctx, projectRoot, personal.value);
        if (!known.has(conceptId)) {
          const similar = similarIds(known, conceptId);
          return fail(
            `Unknown concept ${conceptId}.${similar.length > 0 ? ` Similar ids: ${similar.join(', ')}.` : ''}`,
          );
        }
      } else if (walkthrough === undefined) {
        return fail(
          'Give handoffId and lessonId for a lesson from work, conceptId for a path lesson, or walkthrough for a ' +
            'change walkthrough.',
        );
      }
      const at = ctx.now().toISOString();
      appendFeedback(personal.value.dir, {
        handoffId,
        lessonId,
        conceptId,
        walkthrough,
        rating,
        wrong,
        note,
        sessionId,
        at,
      });
      return ok({ at });
    },
  );
}
