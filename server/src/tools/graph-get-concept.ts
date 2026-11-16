import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { CAN_VERBS, Priority } from '../graph/schema';
import { fail, graphForTool, ok, ProjectGraphState, projectRootInput, stacksInput } from './shared';

const ConceptRef = z.object({ id: z.string(), name: z.string() });

const ConceptDetail = z.object({
  id: z.string(),
  name: z.string(),
  area: z.string(),
  topic: z.string().nullable(),
  summary: z.string(),
  layer: z.enum(['generic', 'stack', 'project']),
  source: z.string(),
  draft: z.boolean(),
  priority: Priority.nullable(),
  domain: z.boolean(),
  stacks: z.array(z.string()),
  prerequisites: z.array(ConceptRef),
  usedBy: z.array(ConceptRef),
  can: z.array(z.object({ verb: z.enum(CAN_VERBS), text: z.string(), stack: z.string().optional() })),
  resources: z.array(z.string()),
  stackNotes: z.array(z.object({ stack: z.string(), notes: z.string() })),
  pointers: z.array(z.string()),
});

export function registerGraphGetConcept(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'graph_get_concept',
    {
      description:
        'Get one concept of the merged knowledge graph by id: summary, prerequisites, the concepts that build on ' +
        'it, "can" statements (explain = level 2, predict = level 3, decide = level 4), official resources, ' +
        'stack notes, and code pointers for project concepts. Works before the project is enabled.',
      inputSchema: z.object({
        id: z.string().min(1).describe('Concept id, for example data.transactions.basics or project.outbox.'),
        projectRoot: projectRootInput,
        stacks: stacksInput,
      }),
      outputSchema: z.object({
        repoRoot: z.string().nullable(),
        projectGraph: ProjectGraphState,
        warnings: z.array(z.string()),
        concept: ConceptDetail,
      }),
    },
    async ({ id, projectRoot, stacks }) => {
      const loaded = graphForTool(ctx, { projectRoot, stacks });
      if (!loaded.ok) return fail(loaded.message);
      const { graph, repoRoot, projectGraph, warnings } = loaded.value;
      const byId = new Map(graph.concepts.map((c) => [c.id, c]));
      const concept = byId.get(id);
      if (!concept) {
        const last = id.split('.').at(-1) ?? id;
        const similar = graph.concepts.filter((c) => c.id.includes(last)).map((c) => c.id);
        const hint = similar.length > 0 ? ` Similar ids: ${similar.slice(0, 5).join(', ')}.` : '';
        return fail(
          `Unknown concept id ${id} for stacks [${graph.stacks.join(', ')}].${hint} Use graph_list_concepts.`,
        );
      }
      const ref = (other: string) => ({ id: other, name: byId.get(other)?.name ?? '(not in the selected layers)' });
      return ok({
        repoRoot,
        projectGraph,
        warnings,
        concept: {
          id: concept.id,
          name: concept.name,
          area: concept.area,
          topic: concept.topic,
          summary: concept.summary,
          layer: concept.layer,
          source: concept.source,
          draft: concept.draft,
          priority: concept.priority,
          domain: concept.domain,
          stacks: concept.stacks,
          prerequisites: concept.prerequisites.map(ref),
          usedBy: graph.concepts.filter((c) => c.prerequisites.includes(id)).map((c) => ref(c.id)),
          can: concept.can,
          resources: concept.resources,
          stackNotes: concept.stackNotes,
          pointers: concept.pointers,
        },
      });
    },
  );
}
