import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { type Handoff, LessonFields, writeHandoff } from '../home/handoff-store';
import { appendSessionEvent, SESSION_ID } from '../home/session-queue';
import { MODEL } from '../model/config';
import { knownConcepts, sessionViews } from './learning-session';
import { personalForTool, similarIds } from './personal';
import { fail, ok, projectRootInput } from './shared';

export function registerHandoffsSave(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'handoffs_save',
    {
      description:
        "Save the lessons consolidated from one work session's digest and moments, and close the session for " +
        'learning sessions up to its last moment. An empty lessons list closes it with no handoff (nothing ' +
        'backend to teach). Concept ids must exist in the graph or be discovered concepts.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        sessionId: z.string().regex(SESSION_ID).describe('The work session the lessons come from.'),
        workItem: z.string().max(200).optional().describe('The ticket or CR id, when there is one.'),
        lessons: z
          .array(
            LessonFields.extend({
              title: LessonFields.shape.title.describe('A short name for the lesson.'),
              whatHappened: LessonFields.shape.whatHappened.describe(
                "What happened in the developer's work, concretely, with the file or decision.",
              ),
              keyPoint: LessonFields.shape.keyPoint.describe('What the developer should take away.'),
              developerReasoning: LessonFields.shape.developerReasoning.describe(
                "The developer's own reasoning, in their words, when they gave one.",
              ),
            }),
          )
          .max(MODEL.handoffMaxLessons),
      }),
      outputSchema: z.object({ handoffId: z.string().nullable(), lessons: z.number(), through: z.string().nullable() }),
    },
    async ({ projectRoot, sessionId, workItem, lessons }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const { dir } = personal.value;
      const { views } = sessionViews(ctx, dir, null);
      const view = views.find((v) => v.session.sessionId === sessionId);
      if (!view) return fail(`Session ${sessionId} is not in the queue. Take a session id from handoffs_pending.`);
      if (view.newMoments.length === 0) {
        return fail(`Session ${sessionId} has no moments that a handoff does not cover already.`);
      }

      const known = knownConcepts(ctx, projectRoot, personal.value);
      const unknown = [...new Set(lessons.flatMap((l) => l.conceptIds))].filter((id) => !known.has(id));
      if (unknown.length > 0) {
        const hints = unknown.map((id) => {
          const similar = similarIds(known, id);
          return similar.length > 0 ? `${id} (similar: ${similar.join(', ')})` : id;
        });
        return fail(`Unknown concept id(s): ${hints.join('; ')}. Use work_concepts or graph_get_concept ids.`);
      }

      const now = ctx.now().toISOString();
      const through = view.newMoments.at(-1)?.at ?? null;
      let handoffId: string | null = null;
      if (lessons.length > 0) {
        const handoff: Handoff = {
          id: randomUUID(),
          createdAt: now,
          sessionIds: [sessionId],
          workItem: workItem ?? view.newMoments.find((m) => m.workItem)?.workItem ?? null,
          source: view.transcript === 'present' ? 'transcript' : 'moments',
          lessons: lessons.map((l, i) => ({ ...l, id: `L${i + 1}` })),
          done: {},
        };
        writeHandoff(dir, handoff);
        handoffId = handoff.id;
      }
      appendSessionEvent(dir, { event: 'consolidated', sessionId, handoffId, through, at: now });
      return ok({ handoffId, lessons: lessons.length, through });
    },
  );
}
