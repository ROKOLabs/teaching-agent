import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { PROJECT_GRAPH_PATH, readProjectFiles } from '../graph/load';
import { PREFERENCE_LISTS } from '../graph/schema';
import { noRepoMessage, resolveProject } from '../project/resolve';
import { fail, IssueOutput, loadShared, ok, projectRootInput, reviewProjectGraph } from './shared';

const ValidatedOutput = z.object({ by: z.string().nullable(), date: z.string().nullable() });

export function registerProjectGraphStatus(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'project_graph_status',
    {
      description:
        `Report on the project graph of the repo at projectRoot (${PROJECT_GRAPH_PATH} and .learning/areas/): ` +
        'whether it exists, whether it is valid against the schema and the shared graphs, its stacks, the ' +
        'number of priorities and of project-specific concepts, every file with who validated it, the teaching ' +
        'preferences files with their expert and approved and proposed items, and every ' +
        'error and warning. Works before the project is enabled.',
      inputSchema: z.object({ projectRoot: projectRootInput }),
      outputSchema: z.object({
        repoRoot: z.string(),
        path: z.string(),
        exists: z.boolean(),
        valid: z.boolean(),
        project: z.string().nullable(),
        validated: ValidatedOutput.nullable(),
        stacks: z.array(z.string()),
        priorityCount: z.number(),
        projectConceptCount: z.number(),
        files: z.array(z.object({ path: z.string(), validated: ValidatedOutput, concepts: z.number() })),
        preferences: z.array(
          z.object({
            path: z.string(),
            area: z.string(),
            expert: z.object({ name: z.string(), date: z.string() }).nullable(),
            approved: z.number(),
            proposed: z.number(),
          }),
        ),
        errors: z.array(IssueOutput),
        warnings: z.array(IssueOutput),
      }),
    },
    async ({ projectRoot }) => {
      const resolution = resolveProject({ projectRoot, env: ctx.env, cwd: ctx.cwd });
      if (!resolution.ok) return fail(noRepoMessage(resolution.tried));
      const shared = loadShared(ctx);
      if (!shared.ok) return fail(shared.message);

      const repoRoot = resolution.repoRoot;
      const files = readProjectFiles(repoRoot);
      const empty = {
        project: null,
        validated: null,
        stacks: [],
        priorityCount: 0,
        projectConceptCount: 0,
        files: [],
        preferences: [],
      };
      if (!files.has(PROJECT_GRAPH_PATH)) {
        return ok({
          repoRoot,
          path: PROJECT_GRAPH_PATH,
          exists: false,
          valid: false,
          ...empty,
          errors: [],
          warnings: [],
        });
      }
      const review = reviewProjectGraph(shared.layers, files, repoRoot);
      const layer = review.project;
      return ok({
        repoRoot,
        path: PROJECT_GRAPH_PATH,
        exists: true,
        valid: review.errors.length === 0,
        ...(layer
          ? {
              project: layer.data.project,
              validated: layer.data.validated,
              stacks: layer.data.stacks,
              priorityCount: Object.keys(layer.data.priorities).length,
              projectConceptCount: layer.areas.reduce((n, a) => n + a.data.concepts.length, 0),
              files: [
                { path: layer.file, validated: layer.data.validated, concepts: 0 },
                ...layer.areas.map((a) => ({
                  path: a.file,
                  validated: a.data.validated,
                  concepts: a.data.concepts.length,
                })),
              ],
              preferences: layer.preferences.map((p) => {
                const items = PREFERENCE_LISTS.flatMap((list) => p.data[list]);
                return {
                  path: p.file,
                  area: p.id,
                  expert: p.data.expert,
                  approved: items.filter((i) => i.status === 'approved').length,
                  proposed: items.filter((i) => i.status === 'proposed').length,
                };
              }),
            }
          : empty),
        errors: review.errors,
        warnings: review.warnings,
      });
    },
  );
}
