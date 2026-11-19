// Draft project-graph files as tools take them: paths relative to .learning/, laid over the
// files on disk.
import * as z from 'zod/v4';
import { areaPath, PROJECT_GRAPH_DIR, type ProjectFiles, readProjectFiles } from '../graph/load';

/** project-graph.yaml or areas/<kebab-id>.yaml, relative to .learning/. */
export const DRAFT_PATH = /^(project-graph\.yaml|areas\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.yaml)$/;

export const DraftFiles = z
  .array(
    z.object({
      path: z
        .string()
        .regex(DRAFT_PATH, 'Expected project-graph.yaml or areas/<area-id>.yaml.')
        .describe('Relative to .learning/: project-graph.yaml or areas/<area-id>.yaml.'),
      content: z.string().min(1).max(500_000).describe('The YAML of the file.'),
    }),
  )
  .max(200);

export const RemoveAreas = z
  .array(z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/))
  .max(200)
  .describe('Ids of area files to delete, for areas the root no longer lists.');

export type DraftFile = z.infer<typeof DraftFiles>[number];

/** The repo-relative path of a draft path. */
export const repoPath = (draftPath: string) => `${PROJECT_GRAPH_DIR}/${draftPath}`;

/** The files on disk (none without a repo), with the draft files laid over them and removed areas dropped. */
export function overlay(repoRoot: string | null, draft: DraftFile[], remove: string[] = []): ProjectFiles {
  const files: ProjectFiles = repoRoot ? readProjectFiles(repoRoot) : new Map();
  for (const id of remove) files.delete(areaPath(id));
  for (const f of draft) files.set(repoPath(f.path), f.content);
  return files;
}
