// Draft project-graph files as tools take them: paths relative to .learning/, laid over the
// files on disk.
import * as z from 'zod/v4';
import { areaPath, PROJECT_GRAPH_DIR, type ProjectFiles, preferencesPath, readProjectFiles } from '../graph/load';

/** project-graph.yaml, areas/<kebab-id>.yaml or preferences/<kebab-id>.yaml, relative to .learning/. */
export const DRAFT_PATH = /^(project-graph\.yaml|(areas|preferences)\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.yaml)$/;

/** True for a preferences file, which has an expert instead of validated. */
export const isPreferencesPath = (draftPath: string) => draftPath.startsWith('preferences/');

export const DraftFiles = z
  .array(
    z.object({
      path: z
        .string()
        .regex(DRAFT_PATH, 'Expected project-graph.yaml, areas/<area-id>.yaml or preferences/<area-id>.yaml.')
        .describe(
          'Relative to .learning/: project-graph.yaml, areas/<area-id>.yaml, or preferences/<area-id>.yaml ' +
            '(preferences/project.yaml for the whole project).',
        ),
      content: z.string().min(1).max(500_000).describe('The YAML of the file.'),
    }),
  )
  .max(200);

export const RemoveAreas = z
  .array(z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/))
  .max(200)
  .describe('Ids of area files to delete, for areas the root no longer lists. Their preferences files go too.');

export type DraftFile = z.infer<typeof DraftFiles>[number];

/** The repo-relative path of a draft path. */
export const repoPath = (draftPath: string) => `${PROJECT_GRAPH_DIR}/${draftPath}`;

/** The files on disk (none without a repo), with the draft files laid over them and removed areas dropped. */
export function overlay(repoRoot: string | null, draft: DraftFile[], remove: string[] = []): ProjectFiles {
  const files: ProjectFiles = repoRoot ? readProjectFiles(repoRoot) : new Map();
  for (const id of remove) {
    files.delete(areaPath(id));
    files.delete(preferencesPath(id));
  }
  for (const f of draft) files.set(repoPath(f.path), f.content);
  return files;
}
