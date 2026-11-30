import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { Lesson, lessonsLeft, readHandoffs } from '../home/handoff-store';
import { SESSION_ID } from '../home/session-queue';
import { readDeclines } from '../home/work-store';
import { MODEL } from '../model/config';
import { checkFirst } from '../model/learn';
import { assessAll, NOT_ASSESSED } from '../model/profile';
import { sessionViews } from './learning-session';
import { personalForTool, skippedWarning } from './personal';
import { fail, graphForTool, ok, ProjectGraphState, projectRootInput } from './shared';

const Transcript = z.enum(['present', 'gone', 'none']);

export function registerHandoffsPending(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'handoffs_pending',
    {
      description:
        'Start of a learning session: the open handoffs (lessons not taught yet) and the work sessions ready to ' +
        'consolidate, both oldest first, the lessons left in the oldest open handoff (next), and up to 3 concepts ' +
        'to check first. Pass your own session id, so this session is left out. Works only in an enabled project.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        sessionId: z.string().regex(SESSION_ID).describe('The id of this learning session.'),
      }),
      outputSchema: z.object({
        openHandoffs: z.array(
          z.object({
            id: z.string(),
            workItem: z.string().nullable(),
            createdAt: z.string(),
            source: z.enum(['transcript', 'moments']),
            lessonsLeft: z.number(),
          }),
        ),
        next: z
          .object({
            id: z.string(),
            workItem: z.string().nullable(),
            source: z.enum(['transcript', 'moments']),
            lessons: z.array(Lesson),
          })
          .nullable(),
        readySessions: z.array(
          z.object({
            sessionId: z.string(),
            startedAt: z.string().nullable(),
            newMoments: z.number(),
            workItems: z.array(z.string()),
            transcript: Transcript,
          }),
        ),
        runningSessions: z.number(),
        sessionsWithoutMoments: z.number(),
        checkFirst: z.array(
          z.object({ id: z.string(), name: z.string(), nextCheckLevel: z.number(), why: z.string() }),
        ),
        projectGraph: ProjectGraphState,
        warnings: z.array(z.string()),
      }),
    },
    async ({ projectRoot, sessionId }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const { dir, records, skipped } = personal.value;
      const loaded = graphForTool(ctx, { projectRoot });
      if (!loaded.ok) return fail(loaded.message);
      const { graph, projectGraph } = loaded.value;
      const warnings = [...loaded.value.warnings, ...skippedWarning(skipped)];
      if (projectGraph === 'missing' || projectGraph === 'unreadable') {
        warnings.push(
          'This checkout has no readable project graph, so lessons cannot find the project concepts. ' +
            'Run the learning session in the checkout that has .learning.',
        );
      }

      const { handoffs, invalid } = readHandoffs(dir);
      if (invalid.length > 0) warnings.push(`Handoff file(s) that could not be read: ${invalid.join(', ')}.`);
      const open = handoffs.filter((h) => lessonsLeft(h).length > 0);

      const { views, warnings: queueWarnings } = sessionViews(ctx, dir, sessionId);
      warnings.push(...queueWarnings);
      const byStart = (a: { session: { firstStartedAt: string | null } }, b: typeof a) =>
        (a.session.firstStartedAt ?? '').localeCompare(b.session.firstStartedAt ?? '');
      const ready = views.filter((v) => v.state === 'ready').sort(byStart);

      const assessments = assessAll(records);
      const byId = new Map(graph.concepts.map((c) => [c.id, c]));
      const discovered = new Map(personal.value.graph.discovered.map((d) => [d.id, d]));
      const touched = [
        ...open.flatMap((h) => lessonsLeft(h).flatMap((l) => l.conceptIds.map((id) => ({ id, item: h.workItem })))),
        ...ready.flatMap((v) => v.newMoments.flatMap((m) => m.conceptIds.map((id) => ({ id, item: m.workItem })))),
      ].map(({ id, item }) => ({ conceptId: id, workItem: item ?? null }));
      const { declines, skipped: badDeclines } = readDeclines(dir);
      if (badDeclines > 0) warnings.push(`${badDeclines} line(s) of offers.jsonl could not be read and were skipped.`);
      const checks = checkFirst({
        declines,
        touched,
        bandOf: (id) => (assessments.get(id) ?? NOT_ASSESSED).band,
        known: (id) => byId.has(id) || discovered.has(id),
        max: MODEL.learn.checksFirst,
      });

      return ok(
        {
          openHandoffs: open.map((h) => ({
            id: h.id,
            workItem: h.workItem,
            createdAt: h.createdAt,
            source: h.source,
            lessonsLeft: lessonsLeft(h).length,
          })),
          next: open[0]
            ? { id: open[0].id, workItem: open[0].workItem, source: open[0].source, lessons: lessonsLeft(open[0]) }
            : null,
          readySessions: ready.map((v) => ({
            sessionId: v.session.sessionId,
            startedAt: v.session.firstStartedAt,
            newMoments: v.newMoments.length,
            workItems: [...new Set(v.newMoments.flatMap((m) => (m.workItem ? [m.workItem] : [])))],
            transcript: v.transcript,
          })),
          runningSessions: views.filter((v) => v.state === 'running').length,
          sessionsWithoutMoments: views.filter((v) => v.state === 'no-moments').length,
          checkFirst: checks.map((c) => ({
            id: c.conceptId,
            name: byId.get(c.conceptId)?.name ?? discovered.get(c.conceptId)?.name ?? c.conceptId,
            nextCheckLevel: (assessments.get(c.conceptId) ?? NOT_ASSESSED).nextCheckLevel,
            why: c.why,
          })),
          projectGraph,
          warnings,
        },
        true,
      );
    },
  );
}
