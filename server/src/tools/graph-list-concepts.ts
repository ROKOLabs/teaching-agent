import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { NAME, Priority } from '../graph/schema';
import { fail, graphForTool, ok, ProjectGraphState, projectRootInput, stacksInput } from './shared';

const ConceptRow = z.object({
  id: z.string(),
  name: z.string(),
  area: z.string(),
  topic: z.string().nullable(),
  layer: z.enum(['generic', 'stack', 'project']),
  priority: Priority.nullable(),
  draft: z.boolean(),
  summary: z.string(),
});

export function registerGraphListConcepts(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'graph_list_concepts',
    {
      description:
        'List the backend concepts of the merged knowledge graph: the generic layer, the stack layers, and ' +
        "the project graph of the repo at projectRoot. Filter by area, topic or the project's priority. " +
        'Concepts with draft: true are not validated by a lead yet. Works before the project is enabled.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        area: z
          .string()
          .regex(NAME)
          .optional()
          .describe('Only concepts of this area, for example "data" or "project".'),
        topic: z.string().regex(NAME).optional().describe('Only concepts of this topic, for example "transactions".'),
        priority: Priority.optional().describe('Only concepts with this priority in the project graph.'),
        stacks: stacksInput,
      }),
      outputSchema: z.object({
        repoRoot: z.string().nullable(),
        projectGraph: ProjectGraphState,
        stacks: z.array(z.string()),
        stacksFrom: z.enum(['argument', 'project-graph', 'all-layers']),
        warnings: z.array(z.string()),
        count: z.number(),
        concepts: z.array(ConceptRow),
      }),
    },
    async ({ projectRoot, area, topic, priority, stacks }) => {
      const loaded = graphForTool(ctx, { projectRoot, stacks });
      if (!loaded.ok) return fail(loaded.message);
      const { graph, repoRoot, projectGraph, warnings } = loaded.value;
      const concepts = graph.concepts
        .filter((c) => (area === undefined || c.area === area) && (topic === undefined || c.topic === topic))
        .filter((c) => priority === undefined || c.priority === priority)
        .map(({ id, name, area, topic, layer, priority, draft, summary }) => ({
          id,
          name,
          area,
          topic,
          layer,
          priority,
          draft,
          summary,
        }));
      return ok({
        repoRoot,
        projectGraph,
        stacks: graph.stacks,
        stacksFrom: graph.stacksFrom,
        warnings,
        count: concepts.length,
        concepts,
      });
    },
  );
}
