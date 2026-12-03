import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { Priority } from '../graph/schema';
import { NOT_ASSESSED } from '../model/profile';
import { conceptsForPaths } from '../model/work';
import { pathIfEnabled } from './learning-path';
import { BandOutput, personalLayer } from './personal';
import { PreferencesOutputSchema, preferencesForTool } from './preferences-output';
import { fail, graphForTool, ok, projectForTool, projectRootInput } from './shared';

const WorkConceptOutput = z.object({
  id: z.string(),
  name: z.string(),
  layer: z.enum(['generic', 'stack', 'project']),
  priority: Priority.nullable(),
  via: z.string(),
  band: BandOutput,
  level: z.number(),
  nextCheckLevel: z.number(),
  offerDue: z.boolean(),
});

/** A path relative to the repo root with forward slashes; absolute paths inside the repo are made relative. */
function repoRelative(repoRoot: string, p: string): string {
  const relative = path.isAbsolute(p) ? path.relative(repoRoot, p) : p;
  return relative.split(path.sep).join('/');
}

export function registerWorkConcepts(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'work_concepts',
    {
      description:
        'The concepts a task touches: the project concepts whose code pointers match the given files or folders, ' +
        "plus the concepts they build on, with the developer's band and offerDue (offer a quick check once; false " +
        'while the learning path keeps the concept locked). ' +
        'Call it at the start of a task with the files you expect to touch. enabled: false means learning is off ' +
        'for this project: continue the task without capture.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        paths: z
          .array(z.string().min(1).max(500))
          .min(1)
          .max(20)
          .describe('Files or folders the task touches, relative to the repo root (absolute paths also work).'),
      }),
      outputSchema: z.object({
        enabled: z.boolean(),
        concepts: z.array(WorkConceptOutput),
        truncated: z.boolean(),
        warnings: z.array(z.string()),
        preferences: PreferencesOutputSchema,
      }),
    },
    async ({ projectRoot, paths }) => {
      const found = projectForTool(ctx, projectRoot);
      if (!found.ok) return fail(found.message);
      if (!found.value.enabled) return ok({ enabled: false, concepts: [], truncated: false, warnings: [] });

      const loaded = graphForTool(ctx, { projectRoot });
      if (!loaded.ok) return fail(loaded.message);
      const { graph, warnings } = loaded.value;
      const personal = personalLayer(ctx, found.value.repoRoot);
      const learning = pathIfEnabled(ctx, projectRoot, loaded.value);
      // A concept the path keeps locked gets no offer yet (docs/design.md §3.5).
      const offerDue = (id: string) => personal.offerDue(id) && learning?.concept(id)?.status !== 'locked';
      const relative = paths.map((p) => repoRelative(found.value.repoRoot, p));
      const result = conceptsForPaths(graph.concepts, relative, process.platform === 'win32');
      return ok(
        {
          enabled: true,
          concepts: result.concepts.map(({ concept, via }) => {
            const a = personal.assessments.get(concept.id) ?? NOT_ASSESSED;
            return {
              id: concept.id,
              name: concept.name,
              layer: concept.layer,
              priority: concept.priority,
              via,
              band: a.band,
              level: a.level,
              nextCheckLevel: a.nextCheckLevel,
              offerDue: offerDue(concept.id),
            };
          }),
          truncated: result.truncated,
          warnings: [...warnings, ...personal.warnings],
          preferences: preferencesForTool(ctx, loaded.value, {
            areas: [
              ...new Set(
                result.concepts.flatMap(({ concept }) =>
                  concept.layer === 'project' ? [concept.topic ?? concept.area] : [],
                ),
              ),
            ],
            concepts: result.concepts.map(({ concept }) => concept.id),
          }),
        },
        true,
      );
    },
  );
}
