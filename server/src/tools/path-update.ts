import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { AREA_KEY, StageId } from '../graph/schema';
import { writePersonalPath } from '../home/path-store';
import type { PersonalPath } from '../model/path';
import { pathForTool } from './learning-path';
import { personalForTool, similarIds } from './personal';
import { fail, graphForTool, ok, projectRootInput } from './shared';

const ACTIONS = ['pin', 'unpin', 'skip', 'unskip', 'move', 'unmove'] as const;

export const NextConcept = z.object({
  id: z.string(),
  name: z.string(),
  stage: StageId,
  status: z.enum(['passed', 'open', 'locked', 'skipped']),
  pinned: z.boolean(),
});

export function registerPathUpdate(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'path_update',
    {
      description:
        "Change the developer's own learning path: pin a concept (taught next, past the gate), skip one (out of " +
        'their path; it no longer blocks the next stage), or move a concept or a whole area (area:<id>) to another ' +
        'stage. The undo actions are unpin, unskip and unmove. Returns the next concepts of the path.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        action: z.enum(ACTIONS),
        target: z.string().min(1).max(200).describe('A concept id, or area:<area id> for move and unmove.'),
        stage: StageId.optional().describe('The stage to move to: orientation, foundations, core or advanced.'),
      }),
      outputSchema: z.object({
        pins: z.array(z.string()),
        skips: z.array(z.string()),
        moves: z.record(z.string(), StageId),
        current: StageId,
        next: z.array(NextConcept),
      }),
    },
    async ({ projectRoot, action, target, stage }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const loaded = graphForTool(ctx, { projectRoot });
      if (!loaded.ok) return fail(loaded.message);
      const before = pathForTool(personal.value, loaded.value);

      const isArea = AREA_KEY.test(target);
      if (isArea && action !== 'move' && action !== 'unmove') return fail(`Only move and unmove take ${target}.`);
      if (isArea) {
        const area = target.slice('area:'.length);
        const areas = new Set(loaded.value.graph.concepts.filter((c) => c.layer === 'project').map((c) => c.topic));
        if (!areas.has(area)) return fail(`Unknown area ${area}. Areas: ${[...areas].join(', ')}.`);
      } else if (!before.path.concept(target)) {
        const known = before.path.stages.flatMap((s) => s.concepts.map((c) => c.id));
        const similar = similarIds(known, target);
        return fail(`Unknown concept ${target}.${similar.length > 0 ? ` Similar ids: ${similar.join(', ')}.` : ''}`);
      }
      if (action === 'move' && !stage) return fail('move needs a stage.');

      const p = before.personalPath;
      const without = (list: string[]) => list.filter((id) => id !== target);
      const { [target]: _removed, ...otherMoves } = p.moves;
      const updated: PersonalPath =
        action === 'pin'
          ? { ...p, pins: [...without(p.pins), target], skips: without(p.skips) }
          : action === 'unpin'
            ? { ...p, pins: without(p.pins) }
            : action === 'skip'
              ? { ...p, skips: [...without(p.skips), target], pins: without(p.pins) }
              : action === 'unskip'
                ? { ...p, skips: without(p.skips) }
                : action === 'move'
                  ? { ...p, moves: { ...otherMoves, [target]: stage as StageId } }
                  : { ...p, moves: otherMoves };
      writePersonalPath(personal.value.dir, updated, ctx.now());

      const after = pathForTool(personal.value, loaded.value);
      return ok({
        ...updated,
        current: after.path.current,
        next: after.path.next.map(({ id, name, stage: s, status, pinned }) => ({ id, name, stage: s, status, pinned })),
      });
    },
  );
}
