import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { CAN_VERBS, Priority, StageId } from '../graph/schema';
import { PERSONAL_GRAPH_FILE } from '../home/personal-store';
import { OVERVIEW_AREA } from '../model/path';
import { NOT_ASSESSED } from '../model/profile';
import { pathIfEnabled } from './learning-path';
import { AssessmentOutput, personalLayer, similarIds } from './personal';
import { PreferencesOutputSchema, preferencesForTool } from './preferences-output';
import { fail, graphForTool, ok, ProjectGraphState, projectRootInput, stacksInput } from './shared';

const ConceptRef = z.object({ id: z.string(), name: z.string() });

const ConceptDetail = z.object({
  id: z.string(),
  name: z.string(),
  subject: z.string().nullable().describe('The subject of a generic or stack concept.'),
  topic: z.string().nullable(),
  area: z.string().nullable().describe('The area of the repo a project concept lives in.'),
  summary: z.string(),
  layer: z.enum(['generic', 'stack', 'project', 'personal']),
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
        'stack notes, and code pointers for project concepts. In an enabled project, personal gives what the ' +
        'developer knows of it: confidence, band, level, the level of the next check, offerDue (offer a ' +
        'quick check during work), and its place on the learning path (stage, pathStatus, waitsFor). Also takes ' +
        'discovered.<name> ids. Works before the project is enabled.',
      inputSchema: z.object({
        id: z.string().min(1).describe('Concept id, for example data.transactions.basics or project.outbox.'),
        projectRoot: projectRootInput,
        stacks: stacksInput,
      }),
      outputSchema: z.object({
        repoRoot: z.string().nullable(),
        projectGraph: ProjectGraphState,
        enabled: z.boolean(),
        warnings: z.array(z.string()),
        concept: ConceptDetail,
        preferences: PreferencesOutputSchema,
        /** Null when the project is not enabled. */
        personal: AssessmentOutput.extend({
          offerDue: z.boolean(),
          stage: StageId.nullable().describe('The stage of the learning path.'),
          pathStatus: z.enum(['passed', 'open', 'locked', 'skipped']).nullable(),
          waitsFor: StageId.nullable().describe('For a locked concept: the stage to finish first.'),
        }).nullable(),
      }),
    },
    async ({ id, projectRoot, stacks }) => {
      const loaded = graphForTool(ctx, { projectRoot, stacks });
      if (!loaded.ok) return fail(loaded.message);
      const { graph, repoRoot, projectGraph } = loaded.value;
      const personal = personalLayer(ctx, repoRoot);
      const warnings = [...loaded.value.warnings, ...personal.warnings];
      const byId = new Map(graph.concepts.map((c) => [c.id, c]));
      const ref = (other: string) => ({ id: other, name: byId.get(other)?.name ?? '(not in the selected layers)' });
      const learning = personal.enabled ? pathIfEnabled(ctx, projectRoot, loaded.value) : null;
      const onPath = learning?.concept(id);
      const personalState = personal.enabled
        ? {
            ...(personal.assessments.get(id) ?? NOT_ASSESSED),
            offerDue: personal.offerDue(id) && onPath?.status !== 'locked',
            stage: onPath?.stage ?? null,
            pathStatus: onPath?.status ?? null,
            waitsFor: onPath?.waitsFor ?? null,
          }
        : null;
      const header = { repoRoot, projectGraph, enabled: personal.enabled, warnings, personal: personalState };

      const concept = byId.get(id);
      if (concept) {
        // The overview area always applies; then the concept's own area, or for a shared concept the
        // areas whose project concepts build on it; plus items of other areas that name it.
        const usedByAreas = graph.concepts
          .filter((c) => c.area !== null && c.prerequisites.includes(id))
          .flatMap((c) => (c.area !== null ? [c.area] : []));
        const own = concept.area !== null ? [concept.area] : usedByAreas;
        const preferences = preferencesForTool(ctx, loaded.value, {
          areas: [...new Set([OVERVIEW_AREA, ...own])],
          concepts: [id],
        });
        return ok({
          ...header,
          preferences,
          concept: {
            id: concept.id,
            name: concept.name,
            subject: concept.subject,
            topic: concept.topic,
            area: concept.area,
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
      }

      const discovered = personal.discovered.find((d) => d.id === id);
      if (discovered) {
        return ok({
          ...header,
          preferences: preferencesForTool(ctx, loaded.value, { areas: [OVERVIEW_AREA] }),
          concept: {
            id: discovered.id,
            name: discovered.name,
            subject: null,
            topic: null,
            area: null,
            summary: discovered.summary ?? '',
            layer: 'personal' as const,
            source: PERSONAL_GRAPH_FILE,
            draft: false,
            priority: null,
            domain: false,
            stacks: [],
            prerequisites: discovered.relatedTo.map(ref),
            usedBy: [],
            can: [],
            resources: [],
            stackNotes: [],
            pointers: [],
          },
        });
      }

      const similar = similarIds([...byId.keys(), ...personal.discovered.map((d) => d.id)], id);
      const hint = similar.length > 0 ? ` Similar ids: ${similar.join(', ')}.` : '';
      return fail(`Unknown concept id ${id} for stacks [${graph.stacks.join(', ')}].${hint} Use graph_list_concepts.`);
    },
  );
}
