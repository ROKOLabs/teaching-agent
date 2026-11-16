import fs from 'node:fs';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { PROJECT_GRAPH_PATH } from '../graph/load';
import { noRepoMessage, resolveProject } from '../project/resolve';
import { fail, IssueOutput, loadShared, ok, projectRootInput, reviewProjectGraph } from './shared';

export function registerProjectGraphValidate(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'project_graph_validate',
    {
      description:
        'Validate a draft project graph against the schema and the generic and stack graphs. Pass the YAML as ' +
        `content to check a draft before writing it, or omit content to check ${PROJECT_GRAPH_PATH} in the repo ` +
        'at projectRoot. Errors must be fixed; warnings (not validated yet, pointers that do not exist) may stay. ' +
        'Writes nothing.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        content: z.string().max(500_000).optional().describe('The project graph YAML to check.'),
      }),
      outputSchema: z.object({
        source: z.enum(['content', 'file']),
        repoRoot: z.string().nullable(),
        valid: z.boolean(),
        errors: z.array(IssueOutput),
        warnings: z.array(IssueOutput),
      }),
    },
    async ({ projectRoot, content }) => {
      const shared = loadShared(ctx);
      if (!shared.ok) return fail(shared.message);
      const resolution = resolveProject({ projectRoot, env: ctx.env, cwd: ctx.cwd });
      const repoRoot = resolution.ok ? resolution.repoRoot : null;

      let text = content;
      if (text === undefined) {
        if (!resolution.ok) return fail(noRepoMessage(resolution.tried));
        const file = path.join(resolution.repoRoot, PROJECT_GRAPH_PATH);
        if (!fs.existsSync(file)) {
          return fail(
            `No project graph at ${PROJECT_GRAPH_PATH} in ${resolution.repoRoot}. Pass the draft as content.`,
          );
        }
        text = fs.readFileSync(file, 'utf8');
      }

      const review = reviewProjectGraph(shared.layers, text, repoRoot);
      if (repoRoot === null && review.project?.data.concepts.some((c) => c.pointers.length > 0)) {
        review.warnings.push({ severity: 'warning', message: 'Pointers were not checked, because no repo was found.' });
      }
      return ok({
        source: content === undefined ? 'file' : 'content',
        repoRoot,
        valid: review.errors.length === 0,
        errors: review.errors,
        warnings: review.warnings,
      });
    },
  );
}
