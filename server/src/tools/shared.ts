// Helpers shared by the graph and project-graph tools.
import fs from 'node:fs';
import path from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { checkPath, checkProject, checkShared } from '../graph/check';
import {
  loadProjectGraph,
  loadSharedLayers,
  loadShippedPath,
  PROJECT_GRAPH_PATH,
  type ProjectFiles,
  parseProjectFiles,
} from '../graph/load';
import { mergeGraph } from '../graph/merge';
import {
  type Issue,
  type MergedGraph,
  type PreferencesLayer,
  type ProjectLayer,
  projectConcepts,
  type SharedLayer,
} from '../graph/model';
import { NAME, type PathFile, type PathOverrides, PREFERENCE_LISTS } from '../graph/schema';
import { isEnabled, projectDirOf } from '../home/data-home';
import { type ProjectInfo, projectIdOf } from '../project/project-id';
import { noRepoMessage, resolveProject } from '../project/resolve';

export const projectRootInput = z
  .string()
  .min(1)
  .optional()
  .describe('Absolute path of your working directory. Pass it on every call so the server finds the right repo.');

export const stacksInput = z
  .array(z.string().regex(NAME))
  .optional()
  .describe('Stack layers to apply, for example ["node"]. Default: the project graph\'s stacks, else all stacks.');

export const IssueOutput = z.object({
  severity: z.enum(['error', 'warning']),
  file: z.string().optional(),
  at: z.string().optional(),
  message: z.string(),
});

export const ProjectGraphState = z.enum(['valid', 'has-errors', 'unreadable', 'missing', 'no-repo']);

/**
 * A successful result: the object as structuredContent and as JSON text. compact drops the
 * indentation, for tools called during work where every character costs context.
 */
export function ok<T extends Record<string, unknown>>(data: T, compact = false): CallToolResult {
  const text = compact ? JSON.stringify(data) : JSON.stringify(data, null, 2);
  return { content: [{ type: 'text', text }], structuredContent: data };
}

export function fail(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

const errorsOf = (issues: Issue[]) => issues.filter((i) => i.severity === 'error');
const describeIssues = (issues: Issue[]) =>
  issues.map((i) => [i.file, i.at, i.message].filter(Boolean).join(': ')).join('; ');

/** Loads the shipped layers and the default path. Errors here are a bug in the plugin, not in the user's project. */
export function loadShared(
  ctx: ToolContext,
): { ok: true; layers: SharedLayer[]; path: PathFile } | { ok: false; message: string } {
  const { layers, issues } = loadSharedLayers(ctx.graphsDir);
  const shippedPath = loadShippedPath(ctx.graphsDir);
  const problems = [
    ...errorsOf(issues),
    ...errorsOf(checkShared(layers)),
    ...(shippedPath.ok ? errorsOf(checkPath(layers, shippedPath.data)) : shippedPath.issues),
  ];
  if (problems.length > 0 || !shippedPath.ok) {
    return { ok: false, message: `The plugin's graph files are invalid: ${describeIssues(problems)}` };
  }
  return { ok: true, layers, path: shippedPath.data };
}

export interface ToolGraph {
  graph: MergedGraph;
  /** The default learning path, and the project's overrides (none without a project graph). */
  path: PathFile;
  projectPath: PathOverrides;
  /** The project's preferences files that could be read (docs/design.md §3.2), and its name. */
  preferences: PreferencesLayer[];
  projectName: string | null;
  repoRoot: string | null;
  projectGraph: z.infer<typeof ProjectGraphState>;
  warnings: string[];
}

/** A warning for each requested stack that has no layer, so a typo or a missing layer is visible. */
function unknownStacks(layers: SharedLayer[], stacks: string[] | undefined): string[] {
  const known = [...new Set(layers.flatMap((l) => (l.stack ? [l.stack] : [])))].sort();
  return (stacks ?? [])
    .filter((s) => !known.includes(s))
    .map((s) => `No stack layer for ${s}. Stack layers: ${known.join(', ') || 'none'}.`);
}

/** The merged graph for a tool call. Answers from the shared layers when the project part fails. */
export function graphForTool(
  ctx: ToolContext,
  input: { projectRoot?: string; stacks?: string[] },
): { ok: true; value: ToolGraph } | { ok: false; message: string } {
  const shared = loadShared(ctx);
  if (!shared.ok) return shared;
  const warnings = unknownStacks(shared.layers, input.stacks);
  const resolution = resolveProject({ projectRoot: input.projectRoot, env: ctx.env, cwd: ctx.cwd });
  if (!resolution.ok) {
    warnings.push(`${noRepoMessage(resolution.tried)} Answering from the generic and stack layers only.`);
    const graph = mergeGraph({ layers: shared.layers, stacks: input.stacks });
    return {
      ok: true,
      value: {
        graph,
        path: shared.path,
        projectPath: {},
        preferences: [],
        projectName: null,
        repoRoot: null,
        projectGraph: 'no-repo',
        warnings,
      },
    };
  }

  const repoRoot = resolution.repoRoot;
  const file = loadProjectGraph(repoRoot);
  if (!file.exists) {
    warnings.push(
      `No project graph at ${PROJECT_GRAPH_PATH}, so no priorities are set. The project-graph skill creates one.`,
    );
    const graph = mergeGraph({ layers: shared.layers, stacks: input.stacks });
    return {
      ok: true,
      value: {
        graph,
        path: shared.path,
        projectPath: {},
        preferences: [],
        projectName: null,
        repoRoot,
        projectGraph: 'missing',
        warnings,
      },
    };
  }
  if (!file.ok) {
    warnings.push(
      `The project graph cannot be read (${describeIssues(file.issues)}), so it is ignored. Run project_graph_status.`,
    );
    const graph = mergeGraph({ layers: shared.layers, stacks: input.stacks });
    return {
      ok: true,
      value: {
        graph,
        path: shared.path,
        projectPath: {},
        preferences: [],
        projectName: null,
        repoRoot,
        projectGraph: 'unreadable',
        warnings,
      },
    };
  }
  const projectErrors = errorsOf([...file.issues, ...checkProject(shared.layers, file.data)]);
  if (projectErrors.length > 0) {
    warnings.push(`The project graph has ${projectErrors.length} error(s). Run project_graph_status for details.`);
  }
  const graph = mergeGraph({ layers: shared.layers, project: file.data, stacks: input.stacks });
  const projectGraph = projectErrors.length > 0 ? 'has-errors' : 'valid';
  return {
    ok: true,
    value: {
      graph,
      path: shared.path,
      projectPath: file.data.data.path,
      preferences: file.data.preferences,
      projectName: file.data.data.project,
      repoRoot,
      projectGraph,
      warnings,
    },
  };
}

export const NOT_ENABLED = 'Learning is not enabled for this project. The onboard or project-graph skill enables it.';

/** The capture tools' answer in a project that is not enabled: they must never lead to enabling it. */
export const CAPTURE_OFF =
  'Capture is off: learning is not enabled for this project. Continue the task without capture, and do not enable it.';

export interface ToolProject {
  repoRoot: string;
  project: ProjectInfo;
  /** The project's folder in the data home; it exists only when the project is enabled. */
  dir: string;
  enabled: boolean;
}

/** The repo, project id and data-home folder for a tool call. */
export function projectForTool(
  ctx: ToolContext,
  projectRoot: string | undefined,
): { ok: true; value: ToolProject } | { ok: false; message: string } {
  const resolution = resolveProject({ projectRoot, env: ctx.env, cwd: ctx.cwd });
  if (!resolution.ok) return { ok: false, message: noRepoMessage(resolution.tried) };
  let project: ProjectInfo;
  try {
    project = projectIdOf(resolution.repoRoot);
  } catch (error) {
    return { ok: false, message: `Cannot read the git folder of ${resolution.repoRoot}: ${(error as Error).message}` };
  }
  const dir = projectDirOf(ctx.dataHome, project.id);
  return {
    ok: true,
    value: { repoRoot: resolution.repoRoot, project, dir, enabled: isEnabled(ctx.dataHome, project.id) },
  };
}

/** Errors and warnings of a project graph: schema, area files, references to the shared layers, and pointers. */
export function reviewProjectGraph(
  layers: SharedLayer[],
  files: ProjectFiles,
  repoRoot: string | null,
): { project: ProjectLayer | null; errors: Issue[]; warnings: Issue[] } {
  const parsed = parseProjectFiles(files);
  if (!parsed.ok) return { project: null, errors: errorsOf(parsed.issues), warnings: [] };
  const issues = [...parsed.issues, ...checkProject(layers, parsed.data)];
  if (repoRoot) {
    for (const { concept, area, index } of projectConcepts(parsed.data)) {
      concept.pointers.forEach((p, j) => {
        if (!fs.existsSync(path.join(repoRoot, p))) {
          issues.push({
            severity: 'warning',
            file: area.file,
            at: `concepts.${index}.pointers.${j}`,
            message: `${p} does not exist in the repo.`,
          });
        }
      });
    }
    for (const prefs of parsed.data.preferences) {
      for (const list of PREFERENCE_LISTS) {
        prefs.data[list].forEach((item, i) => {
          if (item.source && !fs.existsSync(path.join(repoRoot, item.source.path))) {
            issues.push({
              severity: 'warning',
              file: prefs.file,
              at: `${list}.${i}.source.path`,
              message: `${item.source.path} does not exist in the repo.`,
            });
          }
        });
      }
    }
  }
  return {
    project: parsed.data,
    errors: errorsOf(issues),
    warnings: issues.filter((i) => i.severity === 'warning'),
  };
}
