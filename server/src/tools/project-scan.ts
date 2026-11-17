import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { noRepoMessage, resolveProject } from '../project/resolve';
import { MAX_FILES, scanRepo } from '../scan/scan';
import { fail, ok, projectRootInput } from './shared';

const Counted = z.object({ name: z.string(), count: z.number() });

export function registerProjectScan(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'project_scan',
    {
      description:
        'Summarize the repo at projectRoot for drafting its project graph, without reading it whole: stack ' +
        'signals (.csproj and target frameworks for dotnet; package.json files with backend packages for node), ' +
        'the most-used NuGet and npm packages, the biggest folders, docs and ADRs, migration folders, ' +
        'Dockerfiles and docker-compose services. Read-only; skips bin, obj, node_modules and similar folders. ' +
        'Read only the files it points to afterwards. Works before the project is enabled.',
      inputSchema: z.object({ projectRoot: projectRootInput }),
      outputSchema: z.object({
        repoRoot: z.string(),
        filesScanned: z.number(),
        truncated: z.boolean(),
        stacks: z.object({
          dotnet: z.object({ projects: z.number(), solutions: z.number(), targetFrameworks: z.array(Counted) }),
          node: z.object({ packageJsons: z.number(), backendPackageJsons: z.array(z.string()) }),
        }),
        packages: z.object({ nuget: z.array(Counted), npm: z.array(Counted) }),
        folders: z.array(z.object({ path: z.string(), files: z.number() })),
        docs: z.array(z.string()),
        migrations: z.array(z.string()),
        dockerfiles: z.array(z.string()),
        composeServices: z.array(z.object({ file: z.string(), services: z.array(z.string()) })),
        warnings: z.array(z.string()),
      }),
    },
    async ({ projectRoot }) => {
      const resolution = resolveProject({ projectRoot, env: ctx.env, cwd: ctx.cwd });
      if (!resolution.ok) return fail(noRepoMessage(resolution.tried));
      const summary = scanRepo(resolution.repoRoot);
      const warnings = summary.truncated
        ? [`The scan stopped after ${MAX_FILES} files, so some folders are missing from the summary.`]
        : [];
      return ok({ repoRoot: resolution.repoRoot, ...summary, warnings });
    },
  );
}
