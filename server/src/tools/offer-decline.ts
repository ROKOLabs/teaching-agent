import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { localDay } from '../home/data-home';
import { SESSION_ID } from '../home/session-queue';
import { appendDecline } from '../home/work-store';
import { offerAgainOn } from '../model/offer';
import { personalForTool, similarIds } from './personal';
import { CAPTURE_OFF, fail, graphForTool, ok, projectForTool, projectRootInput } from './shared';

export function registerOfferDecline(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'offer_decline',
    {
      description:
        'Record that the developer answered "later, in a learning session" to an offer or a check question. It ' +
        'writes no evidence. The offer for this concept comes back in work after a few days, and the next ' +
        'learning session checks it first. Works only in an enabled project.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        conceptId: z.string().min(1).max(200).describe('The concept that was offered.'),
        sessionId: z.string().regex(SESSION_ID).describe('The id of this agent session.'),
      }),
      outputSchema: z.object({ conceptId: z.string(), day: z.string(), offerAgainOn: z.string() }),
    },
    async ({ projectRoot, conceptId, sessionId }) => {
      const found = projectForTool(ctx, projectRoot);
      if (!found.ok) return fail(found.message);
      if (!found.value.enabled) return fail(CAPTURE_OFF);
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);

      const known = new Set(personal.value.graph.discovered.map((d) => d.id));
      const loaded = graphForTool(ctx, { projectRoot });
      if (loaded.ok) for (const c of loaded.value.graph.concepts) known.add(c.id);
      if (!known.has(conceptId)) {
        const similar = similarIds(known, conceptId);
        const hint = similar.length > 0 ? ` Similar ids: ${similar.join(', ')}.` : '';
        return fail(`Unknown concept id ${conceptId}.${hint}`);
      }

      const now = ctx.now();
      const day = localDay(now);
      appendDecline(personal.value.dir, { conceptId, at: now.toISOString(), day, sessionId });
      return ok({ conceptId, day, offerAgainOn: offerAgainOn(day) });
    },
  );
}
