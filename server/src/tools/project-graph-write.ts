// The only code that writes into a project repo (CLAUDE.md constraint 3): it writes
// .learning/project-graph.yaml, and only a graph that validates and is not marked validated.
import fs from 'node:fs';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { PROJECT_GRAPH_PATH } from '../graph/load';
import { noRepoMessage, resolveProject } from '../project/resolve';
import { fail, IssueOutput, loadShared, ok, projectRootInput, reviewProjectGraph } from './shared';

export function registerProjectGraphWrite(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'project_graph_write',
    {
      description:
        `Write the project graph to ${PROJECT_GRAPH_PATH} in the repo at projectRoot. It writes only a graph ` +
        'that passes project_graph_validate, and only with validated: { by: null, date: null }, because a ' +
        'backend developer fills that in when reviewing the PR. An existing file is replaced only with ' +
        'replace: true. Use it after the developer accepted the draft; it writes no other file.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        content: z.string().min(1).max(500_000).describe('The project graph YAML.'),
        replace: z.boolean().default(false).describe('Replace an existing project graph.'),
      }),
      outputSchema: z.object({
        repoRoot: z.string(),
        path: z.string(),
        created: z.boolean(),
        warnings: z.array(IssueOutput),
      }),
    },
    async ({ projectRoot, content, replace }) => {
      const resolution = resolveProject({ projectRoot, env: ctx.env, cwd: ctx.cwd });
      if (!resolution.ok) return fail(noRepoMessage(resolution.tried));
      const shared = loadShared(ctx);
      if (!shared.ok) return fail(shared.message);
      const { repoRoot } = resolution;

      const review = reviewProjectGraph(shared.layers, content, repoRoot);
      if (review.errors.length > 0 || !review.project) {
        const list = review.errors.map((e) => [e.at, e.message].filter(Boolean).join(': ')).join('; ');
        return fail(`Not written: the project graph has errors. ${list}`);
      }
      const { validated } = review.project.data;
      if (validated.by !== null || validated.date !== null) {
        return fail(
          'Not written: set validated to { by: null, date: null }. A backend developer fills it in when ' +
            'reviewing the PR, and any change to the graph needs a new review.',
        );
      }

      const file = path.join(repoRoot, PROJECT_GRAPH_PATH);
      const exists = fs.existsSync(file);
      if (exists && !replace) {
        return fail(
          `Not written: ${PROJECT_GRAPH_PATH} already exists. Show the developer the changes, then pass replace: true.`,
        );
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content.endsWith('\n') ? content : `${content}\n`);
      return ok({ repoRoot, path: PROJECT_GRAPH_PATH, created: !exists, warnings: review.warnings });
    },
  );
}
