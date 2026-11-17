import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { localDay } from '../home/data-home';
import { DISCOVERED_ID, DiscoveredConcept, writePersonalGraph } from '../home/personal-store';
import { personalForTool } from './personal';
import { fail, graphForTool, ok, projectRootInput } from './shared';

/** discovered.<kebab-name> from a concept name. */
export function discoveredIdOf(name: string): string {
  const kebab = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `discovered.${kebab}`;
}

export function registerProfileAddDiscovered(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'profile_add_discovered',
    {
      description:
        'Add a concept that a task needed but no graph has to the personal graph, as discovered.<kebab-name>. ' +
        'Calling it again for the same concept records another occurrence, so repeated discoveries can be ' +
        'proposed for the project graph later. Check graph_list_concepts first: use an existing concept when ' +
        'one fits. Works only in an enabled project.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        name: z.string().min(1).max(200).describe('Short concept name, for example "Npgsql COPY import".'),
        id: z.string().regex(DISCOVERED_ID).optional().describe('discovered.<kebab-name>; default: from name.'),
        summary: z.string().max(1000).optional(),
        relatedTo: z.array(z.string()).max(10).optional().describe('Ids of related graph concepts.'),
        note: z.string().max(500).optional().describe('Where it came up, in a few words.'),
        workItem: z.string().max(200).optional().describe('Ticket or CR id.'),
      }),
      outputSchema: z.object({
        projectId: z.string(),
        created: z.boolean(),
        concept: DiscoveredConcept,
        warnings: z.array(z.string()),
      }),
    },
    async ({ projectRoot, name, id, summary, relatedTo, note, workItem }) => {
      const conceptId = id ?? discoveredIdOf(name);
      if (!DISCOVERED_ID.test(conceptId)) return fail(`Cannot make an id from the name "${name}". Pass id.`);
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const { project, dir, graph } = personal.value;

      const warnings: string[] = [];
      const loaded = graphForTool(ctx, { projectRoot });
      if (loaded.ok && relatedTo) {
        const known = new Set(loaded.value.graph.concepts.map((c) => c.id));
        const unknown = relatedTo.filter((r) => !known.has(r));
        if (unknown.length > 0) warnings.push(`Not in the graph, kept anyway: ${unknown.join(', ')}.`);
      }

      const now = ctx.now();
      const occurrence = {
        at: now.toISOString(),
        day: localDay(now),
        ...(note ? { note } : {}),
        ...(workItem ? { workItem } : {}),
      };
      const existing = graph.discovered.find((d) => d.id === conceptId);
      let concept: DiscoveredConcept;
      if (existing) {
        existing.occurrences.push(occurrence);
        if (summary && !existing.summary) existing.summary = summary;
        for (const r of relatedTo ?? []) if (!existing.relatedTo.includes(r)) existing.relatedTo.push(r);
        concept = existing;
      } else {
        concept = {
          id: conceptId,
          name,
          ...(summary ? { summary } : {}),
          relatedTo: relatedTo ?? [],
          occurrences: [occurrence],
        };
        graph.discovered.push(concept);
      }
      writePersonalGraph(dir, graph);
      return ok({ projectId: project.id, created: !existing, concept, warnings });
    },
  );
}
