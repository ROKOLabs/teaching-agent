import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { PROJECT_GRAPH_PATH } from '../graph/load';
import { noRepoMessage, resolveProject } from '../project/resolve';
import { DraftFiles, overlay, RemoveAreas } from './project-files';
import { fail, IssueOutput, loadShared, ok, projectRootInput, reviewProjectGraph } from './shared';

export function registerProjectGraphValidate(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'project_graph_validate',
    {
      description:
        'Validate a project graph against the schema and the generic and stack graphs. Pass draft files ' +
        '(project-graph.yaml and areas/<area-id>.yaml, relative to .learning/) to check them before writing; ' +
        'they are laid over the files already in the repo, so pass only the files you changed. Omit files to ' +
        'check the graph in the repo. Errors must be fixed; warnings (not validated yet, pointers that do not ' +
        'exist, area files not listed) may stay. Writes nothing.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        files: DraftFiles.optional(),
        remove: RemoveAreas.optional(),
      }),
      outputSchema: z.object({
        source: z.enum(['draft', 'repo']),
        repoRoot: z.string().nullable(),
        valid: z.boolean(),
        errors: z.array(IssueOutput),
        warnings: z.array(IssueOutput),
      }),
    },
    async ({ projectRoot, files, remove }) => {
      const shared = loadShared(ctx);
      if (!shared.ok) return fail(shared.message);
      const resolution = resolveProject({ projectRoot, env: ctx.env, cwd: ctx.cwd });
      const repoRoot = resolution.ok ? resolution.repoRoot : null;
      const draft = files !== undefined || remove !== undefined;
      if (!draft && !resolution.ok) return fail(noRepoMessage(resolution.tried));

      const all = overlay(repoRoot, files ?? [], remove);
      if (!all.has(PROJECT_GRAPH_PATH)) {
        return fail(`No project graph at ${PROJECT_GRAPH_PATH}. Pass the draft as files.`);
      }
      const review = reviewProjectGraph(shared.layers, all, repoRoot);
      if (repoRoot === null && review.project?.areas.some((a) => a.data.concepts.some((c) => c.pointers.length > 0))) {
        review.warnings.push({ severity: 'warning', message: 'Pointers were not checked, because no repo was found.' });
      }
      return ok({
        source: draft ? 'draft' : 'repo',
        repoRoot,
        valid: review.errors.length === 0,
        errors: review.errors,
        warnings: review.warnings,
      });
    },
  );
}
