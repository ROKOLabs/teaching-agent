import fs from 'node:fs';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { PROJECT_GRAPH_PATH } from '../graph/load';
import { noRepoMessage, resolveProject } from '../project/resolve';
import { fail, IssueOutput, loadShared, ok, projectRootInput, reviewProjectGraph } from './shared';

export function registerProjectGraphStatus(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'project_graph_status',
    {
      description:
        `Report on the project graph of the repo at projectRoot (${PROJECT_GRAPH_PATH}): whether it exists, ` +
        'whether it is valid against the schema and the shared graphs, who validated it, its stacks, ' +
        'the number of priorities and of project-specific concepts, and every error and warning. ' +
        'Works before the project is enabled.',
      inputSchema: z.object({ projectRoot: projectRootInput }),
      outputSchema: z.object({
        repoRoot: z.string(),
        path: z.string(),
        exists: z.boolean(),
        valid: z.boolean(),
        project: z.string().nullable(),
        validated: z.object({ by: z.string().nullable(), date: z.string().nullable() }).nullable(),
        stacks: z.array(z.string()),
        priorityCount: z.number(),
        projectConceptCount: z.number(),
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
      const file = path.join(repoRoot, PROJECT_GRAPH_PATH);
      const empty = { project: null, validated: null, stacks: [], priorityCount: 0, projectConceptCount: 0 };
      if (!fs.existsSync(file)) {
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
      const review = reviewProjectGraph(shared.layers, fs.readFileSync(file, 'utf8'), repoRoot);
      const data = review.project?.data;
      return ok({
        repoRoot,
        path: PROJECT_GRAPH_PATH,
        exists: true,
        valid: review.errors.length === 0,
        ...(data
          ? {
              project: data.project,
              validated: data.validated,
              stacks: data.stacks,
              priorityCount: Object.keys(data.priorities).length,
              projectConceptCount: data.concepts.length,
            }
          : empty),
        errors: review.errors,
        warnings: review.warnings,
      });
    },
  );
}
