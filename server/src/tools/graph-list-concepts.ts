import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { NAME, Priority } from '../graph/schema';
import { NOT_ASSESSED } from '../model/profile';
import { BandOutput, personalLayer } from './personal';
import { fail, graphForTool, ok, ProjectGraphState, projectRootInput, stacksInput } from './shared';

const ConceptRow = z.object({
  id: z.string(),
  name: z.string(),
  subject: z.string().nullable(),
  topic: z.string().nullable(),
  area: z.string().nullable(),
  layer: z.enum(['generic', 'stack', 'project', 'personal']),
  priority: Priority.nullable(),
  draft: z.boolean(),
  summary: z.string(),
  /** Null when the project is not enabled. */
  band: BandOutput.nullable(),
  confidence: z.number().nullable(),
});

export function registerGraphListConcepts(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'graph_list_concepts',
    {
      description:
        'List the backend concepts of the merged knowledge graph: the generic layer, the stack layers, the ' +
        'project graph of the repo at projectRoot, and, in an enabled project, the concepts the learner ' +
        "discovered (layer personal) with the learner's band and confidence for each concept. Filter by subject " +
        "and topic (generic and stack concepts), area (project concepts), layer, the project's priority, or band. Concepts with draft: true are not validated by an area expert yet. " +
        'Works before the project is enabled.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        subject: z
          .string()
          .regex(NAME)
          .optional()
          .describe('Only generic and stack concepts of this subject, for example "data" or "dotnet".'),
        topic: z.string().regex(NAME).optional().describe('Only concepts of this topic, for example "transactions".'),
        area: z
          .string()
          .regex(NAME)
          .optional()
          .describe('Only project concepts of this area of the repo, for example "orders".'),
        layer: z
          .enum(['generic', 'stack', 'project', 'personal'])
          .optional()
          .describe('Only concepts of this layer; personal means the discovered concepts.'),
        priority: Priority.optional().describe('Only concepts with this priority in the project graph.'),
        band: BandOutput.optional().describe("Only concepts in this band of the learner's personal graph."),
        stacks: stacksInput,
      }),
      outputSchema: z.object({
        repoRoot: z.string().nullable(),
        projectGraph: ProjectGraphState,
        enabled: z.boolean(),
        projectId: z.string().nullable(),
        stacks: z.array(z.string()),
        stacksFrom: z.enum(['argument', 'project-graph', 'all-layers']),
        warnings: z.array(z.string()),
        count: z.number(),
        concepts: z.array(ConceptRow),
      }),
    },
    async ({ projectRoot, subject, topic, area, layer, priority, band, stacks }) => {
      const loaded = graphForTool(ctx, { projectRoot, stacks });
      if (!loaded.ok) return fail(loaded.message);
      const { graph, repoRoot, projectGraph } = loaded.value;
      const personal = personalLayer(ctx, repoRoot);
      const warnings = [...loaded.value.warnings, ...personal.warnings];
      if (band !== undefined && !personal.enabled) {
        warnings.push('The band filter was ignored, because learning is not enabled for this project.');
      }

      const personalOf = (id: string) => {
        if (!personal.enabled) return { band: null, confidence: null };
        const a = personal.assessments.get(id) ?? NOT_ASSESSED;
        return { band: a.band, confidence: a.confidence };
      };
      const rows = [
        ...graph.concepts.map((c) => ({
          id: c.id,
          name: c.name,
          subject: c.subject,
          topic: c.topic,
          area: c.area,
          layer: c.layer,
          priority: c.priority,
          draft: c.draft,
          summary: c.summary,
          ...personalOf(c.id),
        })),
        ...personal.discovered.map((d) => ({
          id: d.id,
          name: d.name,
          subject: null,
          topic: null,
          area: null,
          layer: 'personal' as const,
          priority: null,
          draft: false,
          summary: d.summary ?? '',
          ...personalOf(d.id),
        })),
      ];
      const concepts = rows.filter(
        (c) =>
          (subject === undefined || c.subject === subject) &&
          (topic === undefined || c.topic === topic) &&
          (area === undefined || c.area === area) &&
          (layer === undefined || c.layer === layer) &&
          (priority === undefined || c.priority === priority) &&
          (band === undefined || !personal.enabled || c.band === band),
      );
      return ok({
        repoRoot,
        projectGraph,
        enabled: personal.enabled,
        projectId: personal.projectId,
        stacks: graph.stacks,
        stacksFrom: graph.stacksFrom,
        warnings,
        count: concepts.length,
        concepts,
      });
    },
  );
}
