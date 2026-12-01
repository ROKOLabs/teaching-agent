import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { StageId } from '../graph/schema';
import { renderMap } from '../map/render';
import { pathForTool } from './learning-path';
import { personalForTool } from './personal';
import { fail, graphForTool, ok, projectRootInput } from './shared';

/** The map lives next to the projects in the data home (docs/design.md §4). */
export const PROGRESS_DIR = 'progress';

export function registerPathMap(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'path_map',
    {
      description:
        "Write the developer's learning map: a local HTML page with the stages of the learning path, every concept " +
        'with its band and status (passed, open, locked, skipped), and buttons that copy "teach me …" or "skip …" ' +
        'for the chat. Returns the file and its file:// link. It writes only to the data home.',
      inputSchema: z.object({ projectRoot: projectRootInput }),
      outputSchema: z.object({
        file: z.string(),
        url: z.string(),
        current: StageId,
        stages: z.array(z.object({ id: StageId, open: z.boolean(), gatePassed: z.number(), gateTotal: z.number() })),
        warnings: z.array(z.string()),
      }),
    },
    async ({ projectRoot }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const loaded = graphForTool(ctx, { projectRoot });
      if (!loaded.ok) return fail(loaded.message);
      const learning = pathForTool(personal.value, loaded.value);
      const html = renderMap({
        project: personal.value.project.name,
        generatedAt: ctx.now().toISOString().slice(0, 16).replace('T', ' '),
        path: learning.path,
      });
      const dir = path.join(ctx.dataHome, PROGRESS_DIR);
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${personal.value.project.id}.html`);
      fs.writeFileSync(file, html);
      return ok({
        file,
        url: pathToFileURL(file).href,
        current: learning.path.current,
        stages: learning.path.stages.map(({ id, open, gatePassed, gateTotal }) => ({
          id,
          open,
          gatePassed,
          gateTotal,
        })),
        warnings: [...loaded.value.warnings, ...learning.warnings],
      });
    },
  );
}
