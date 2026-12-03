// The only code that writes into a project repo (CLAUDE.md constraint 3): it writes the project
// graph files under .learning/, and only when the whole graph validates.
import fs from 'node:fs';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import { parseDocument } from 'yaml';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { areaPath, preferencesPath, readProjectFiles } from '../graph/load';
import { noRepoMessage, resolveProject } from '../project/resolve';
import { DraftFiles, isPreferencesPath, overlay, RemoveAreas, repoPath } from './project-files';
import { fail, IssueOutput, loadShared, ok, projectRootInput, reviewProjectGraph } from './shared';

/** True when the YAML has a validated with by or date set. */
function claimsValidation(content: string): boolean {
  const v = parseDocument(content).toJS()?.validated;
  return Boolean(v && (v.by != null || v.date != null));
}

export function registerProjectGraphWrite(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'project_graph_write',
    {
      description:
        'Write project graph files under .learning/ in the repo at projectRoot: project-graph.yaml, ' +
        'areas/<area-id>.yaml, and the teaching preferences preferences/<area-id>.yaml or preferences/project.yaml ' +
        '(they have an expert instead of validated). The files are laid over the ones already there, and nothing is written unless ' +
        'the whole graph passes project_graph_validate. Every written file must have validated: { by: null, ' +
        'date: null }, because a backend developer fills it in when reviewing the PR; pass only changed files, ' +
        'so the others keep their validation (a file identical to the one on disk is skipped). Existing files ' +
        'are replaced only with replace: true. remove deletes area files the root no longer lists. Use it ' +
        'after the developer accepted the draft; it writes nothing else.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        files: DraftFiles.min(1),
        remove: RemoveAreas.optional(),
        replace: z.boolean().default(false).describe('Replace existing files.'),
      }),
      outputSchema: z.object({
        repoRoot: z.string(),
        written: z.array(z.string()),
        unchanged: z.array(z.string()),
        removed: z.array(z.string()),
        warnings: z.array(IssueOutput),
      }),
    },
    async ({ projectRoot, files, remove = [], replace }) => {
      const resolution = resolveProject({ projectRoot, env: ctx.env, cwd: ctx.cwd });
      if (!resolution.ok) return fail(noRepoMessage(resolution.tried));
      const shared = loadShared(ctx);
      if (!shared.ok) return fail(shared.message);
      const { repoRoot } = resolution;

      const onDisk = readProjectFiles(repoRoot);
      const changed = files.filter((f) => onDisk.get(repoPath(f.path)) !== f.content);
      const unchanged = files.filter((f) => !changed.includes(f)).map((f) => repoPath(f.path));

      const claiming = changed
        .filter((f) => !isPreferencesPath(f.path) && claimsValidation(f.content))
        .map((f) => f.path);
      if (claiming.length > 0) {
        return fail(
          `Not written: set validated to { by: null, date: null } in ${claiming.join(', ')}. A backend developer ` +
            'fills it in when reviewing the PR, and a changed file needs a new review.',
        );
      }
      const existing = changed.filter((f) => onDisk.has(repoPath(f.path))).map((f) => f.path);
      if (existing.length > 0 && !replace) {
        return fail(
          `Not written: ${existing.join(', ')} already exist. Show the developer the changes, then pass replace: true.`,
        );
      }
      const review = reviewProjectGraph(shared.layers, overlay(repoRoot, files, remove), repoRoot);
      if (review.errors.length > 0) {
        const list = review.errors.map((e) => [e.file, e.at, e.message].filter(Boolean).join(': ')).join('; ');
        return fail(`Not written: the project graph has errors. ${list}`);
      }

      for (const f of changed) {
        const full = path.join(repoRoot, repoPath(f.path));
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, f.content.endsWith('\n') ? f.content : `${f.content}\n`);
      }
      const removed: string[] = [];
      for (const id of remove) {
        for (const file of [areaPath(id), preferencesPath(id)]) {
          const full = path.join(repoRoot, file);
          if (fs.existsSync(full)) {
            fs.rmSync(full);
            removed.push(file);
          }
        }
      }
      return ok({
        repoRoot,
        written: changed.map((f) => repoPath(f.path)),
        unchanged,
        removed,
        warnings: review.warnings,
      });
    },
  );
}
