import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { Priority } from '../graph/schema';
import { BANDS } from '../model/confidence';
import { assessAll, countBands, NOT_ASSESSED } from '../model/profile';
import { BandOutput, personalForTool, skippedWarning } from './personal';
import { fail, graphForTool, ok, ProjectGraphState, projectRootInput } from './shared';

const Counts = z.object(
  Object.fromEntries(BANDS.map((b) => [b, z.number()])) as Record<(typeof BANDS)[number], z.ZodNumber>,
);

const ConceptProgress = z.object({
  id: z.string(),
  name: z.string(),
  priority: Priority.nullable(),
  band: BandOutput,
  confidence: z.number(),
  level: z.number(),
  nextCheckLevel: z.number(),
});

export function registerProfileProgress(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'profile_progress',
    {
      description:
        "The developer's progress in this project: bands (not-assessed, gap, introduced, familiar, proficient) " +
        'per topic for the concepts of the chosen priority (default required), counts per band, and the ' +
        'concepts the developer discovered during tasks. Works only in an enabled project.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        priority: z
          .enum(['required', 'useful', 'optional', 'all'])
          .default('required')
          .describe('Which concepts to include; all = every concept of the merged graph.'),
      }),
      outputSchema: z.object({
        repoRoot: z.string(),
        projectId: z.string(),
        projectGraph: ProjectGraphState,
        priority: z.string(),
        totals: Counts,
        topics: z.array(z.object({ topic: z.string(), counts: Counts, concepts: z.array(ConceptProgress) })),
        discovered: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            occurrences: z.number(),
            band: BandOutput,
            confidence: z.number(),
          }),
        ),
        evidenceCount: z.number(),
        warnings: z.array(z.string()),
      }),
    },
    async ({ projectRoot, priority }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const { repoRoot, project, records, skipped, graph: personalGraph } = personal.value;
      const loaded = graphForTool(ctx, { projectRoot });
      if (!loaded.ok) return fail(loaded.message);
      const { graph, projectGraph, warnings } = loaded.value;

      const assessments = assessAll(records);
      const selected = graph.concepts.filter((c) => priority === 'all' || c.priority === priority);
      const topics = new Map<string, z.infer<typeof ConceptProgress>[]>();
      for (const c of selected) {
        const a = assessments.get(c.id) ?? NOT_ASSESSED;
        const topic = c.area !== null ? `project.${c.area}` : `${c.subject}.${c.topic}`;
        const row = {
          id: c.id,
          name: c.name,
          priority: c.priority,
          band: a.band,
          confidence: a.confidence,
          level: a.level,
          nextCheckLevel: a.nextCheckLevel,
        };
        topics.set(topic, [...(topics.get(topic) ?? []), row]);
      }
      const notes = [...warnings, ...skippedWarning(skipped)];
      if (projectGraph !== 'valid' && priority !== 'all' && selected.length === 0) {
        notes.push('No concept has this priority, because the project graph is missing or invalid. Try priority all.');
      }
      return ok({
        repoRoot,
        projectId: project.id,
        projectGraph,
        priority,
        totals: countBands(selected.map((c) => (assessments.get(c.id) ?? NOT_ASSESSED).band)),
        topics: [...topics].map(([topic, concepts]) => ({
          topic,
          counts: countBands(concepts.map((c) => c.band)),
          concepts,
        })),
        discovered: personalGraph.discovered.map((d) => {
          const a = assessments.get(d.id) ?? NOT_ASSESSED;
          return { id: d.id, name: d.name, occurrences: d.occurrences.length, band: a.band, confidence: a.confidence };
        }),
        evidenceCount: records.length,
        warnings: notes,
      });
    },
  );
}
