import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { appendMoment, type Moment, MomentFields } from '../home/work-store';
import { personalForTool } from './personal';
import { CAPTURE_OFF, fail, graphForTool, ok, projectForTool, projectRootInput } from './shared';

export function registerMomentsRecord(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'moments_record',
    {
      description:
        'Record a learning moment from the work session, for a later learning session. type: decision (the ' +
        'developer agreed to or made one), concept (a concept came up), pattern (a project pattern was used), gap ' +
        '(the developer did not know something), agent_fix (the agent fixed its own mistake). stable: true only ' +
        'for an agreed decision or a verified step; unverified code is a raw note with stable: false. Pass the ' +
        'session id from the capture skill or the session reminder. Works only in an enabled project.',
      inputSchema: MomentFields.extend({
        projectRoot: projectRootInput,
        sessionId: MomentFields.shape.sessionId.describe('The id of this agent session.'),
        summary: MomentFields.shape.summary.describe('One or two sentences: what happened and why it matters.'),
        conceptIds: MomentFields.shape.conceptIds.describe('Graph concept ids it touches (work_concepts lists them).'),
        codeRefs: MomentFields.shape.codeRefs.describe('Code locations, for example src/orders/service.ts:88.'),
        developerReasoning: MomentFields.shape.developerReasoning.describe(
          "The developer's reasoning, summarized, when they gave one.",
        ),
      }),
      outputSchema: z.object({ id: z.string(), at: z.string(), warnings: z.array(z.string()) }),
    },
    async ({ projectRoot, ...fields }) => {
      const found = projectForTool(ctx, projectRoot);
      if (!found.ok) return fail(found.message);
      if (!found.value.enabled) return fail(CAPTURE_OFF);
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);

      const warnings: string[] = [];
      const loaded = graphForTool(ctx, { projectRoot });
      if (loaded.ok) {
        const known = new Set([
          ...loaded.value.graph.concepts.map((c) => c.id),
          ...personal.value.graph.discovered.map((d) => d.id),
        ]);
        const unknown = fields.conceptIds.filter((id) => !known.has(id));
        if (unknown.length > 0) warnings.push(`Not in the graph, kept anyway: ${unknown.join(', ')}.`);
      }

      const moment: Moment = { id: randomUUID(), at: ctx.now().toISOString(), ...fields };
      appendMoment(personal.value.dir, moment);
      return ok({ id: moment.id, at: moment.at, warnings });
    },
  );
}
