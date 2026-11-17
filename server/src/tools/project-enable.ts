import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { enableProject } from '../home/data-home';
import { fail, ok, projectForTool, projectRootInput } from './shared';

export function registerProjectEnable(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'project_enable',
    {
      description:
        'Opt the repo at projectRoot in to learning: create its folder in the local data home ' +
        '(~/.roko-learning/projects/<project-id>/). Evidence and profile tools work only after this. ' +
        'Call it only from the onboard or project-graph skill, when the developer runs it in this repo. ' +
        'Calling it again changes nothing.',
      inputSchema: z.object({ projectRoot: projectRootInput }),
      outputSchema: z.object({
        repoRoot: z.string(),
        projectId: z.string(),
        name: z.string(),
        remote: z.string().nullable(),
        folder: z.string(),
        created: z.boolean(),
      }),
    },
    async ({ projectRoot }) => {
      const found = projectForTool(ctx, projectRoot);
      if (!found.ok) return fail(found.message);
      const { repoRoot, project } = found.value;
      const { folder, created } = enableProject(ctx.dataHome, project, ctx.now());
      return ok({ repoRoot, projectId: project.id, name: project.name, remote: project.remote, folder, created });
    },
  );
}
