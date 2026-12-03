// Reads graph files from disk and parses them with the schemas. The only module in graph/ that
// touches the file system.
import fs from 'node:fs';
import path from 'node:path';
import { parseDocument } from 'yaml';
import type * as z from 'zod/v4';
import type { AreaLayer, Issue, PreferencesLayer, ProjectLayer, SharedLayer } from './model';
import {
  AreaGraph,
  AreaPreferences,
  GraphFile,
  PathFile,
  PROJECT_PREFERENCES_ID,
  ProjectGraph,
  ProjectPreferences,
} from './schema';

/** Where a project keeps its graph, relative to the repo root. */
export const PROJECT_GRAPH_DIR = '.learning';
export const PROJECT_GRAPH_PATH = '.learning/project-graph.yaml';
export const AREAS_DIR = '.learning/areas';
export const areaPath = (id: string) => `${AREAS_DIR}/${id}.yaml`;
export const PREFERENCES_DIR = '.learning/preferences';
/** The preferences file of an area, or of the whole project for the id "project". */
export const preferencesPath = (id: string) => `${PREFERENCES_DIR}/${id}.yaml`;

/** The files of a project graph: repo-relative path → YAML text. */
export type ProjectFiles = Map<string, string>;

export type Parsed<T> = { ok: true; data: T } | { ok: false; issues: Issue[] };

/** Parses YAML text and validates it with a schema. Errors carry the file and a location. */
export function parseYaml<S extends z.ZodType>(text: string, file: string, schema: S): Parsed<z.output<S>> {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) {
    return {
      ok: false,
      issues: doc.errors.map((e) => ({
        severity: 'error' as const,
        file,
        at: e.linePos ? `line ${e.linePos[0].line}` : undefined,
        message: (e.message.split('\n')[0] ?? e.message).replace(/ at line \d+, column \d+:$/, ''),
      })),
    };
  }
  const result = schema.safeParse(doc.toJS());
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.map((i) => ({
        severity: 'error' as const,
        file,
        at: i.path.length > 0 ? i.path.join('.') : undefined,
        message: i.message,
      })),
    };
  }
  return { ok: true, data: result.data };
}

function yamlFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.ya?ml$/.test(e.name))
    .map((e) => e.name)
    .sort();
}

/** Loads graphs/generic/*.yaml and graphs/stacks/<stack>/*.yaml. */
export function loadSharedLayers(graphsDir: string): { layers: SharedLayer[]; issues: Issue[] } {
  const layers: SharedLayer[] = [];
  const issues: Issue[] = [];

  const load = (kind: SharedLayer['kind'], relDir: string, stack?: string) => {
    for (const name of yamlFiles(path.join(graphsDir, relDir))) {
      const file = `${relDir}/${name}`;
      const parsed = parseYaml(fs.readFileSync(path.join(graphsDir, file), 'utf8'), file, GraphFile);
      if (parsed.ok) layers.push({ kind, stack, file, data: parsed.data });
      else issues.push(...parsed.issues);
    }
  };

  if (!fs.existsSync(path.join(graphsDir, 'generic'))) {
    return { layers, issues: [{ severity: 'error', file: 'generic', message: `No graph folder at ${graphsDir}.` }] };
  }
  load('generic', 'generic');
  const stacksDir = path.join(graphsDir, 'stacks');
  if (fs.existsSync(stacksDir)) {
    for (const entry of fs.readdirSync(stacksDir, { withFileTypes: true }).filter((e) => e.isDirectory())) {
      load('stack', `stacks/${entry.name}`, entry.name);
    }
  }
  return { layers, issues };
}

/** The default learning path, next to the generic and stacks folders. */
export const PATH_FILE = 'path.yaml';

/** Loads graphs/path.yaml: the stages of the default learning path (docs/design.md §3.5). */
export function loadShippedPath(graphsDir: string): Parsed<PathFile> {
  const file = path.join(graphsDir, PATH_FILE);
  if (!fs.existsSync(file)) {
    return { ok: false, issues: [{ severity: 'error', file: PATH_FILE, message: `No path file at ${file}.` }] };
  }
  return parseYaml(fs.readFileSync(file, 'utf8'), PATH_FILE, PathFile);
}

export type ParsedProject = { ok: true; data: ProjectLayer; issues: Issue[] } | { ok: false; issues: Issue[] };

/**
 * Parses a project graph from its files. Fails only when the root cannot be read; problems with
 * area files (missing, invalid, not listed) come back as issues next to the parsed layer.
 */
export function parseProjectFiles(files: ProjectFiles): ParsedProject {
  const rootText = files.get(PROJECT_GRAPH_PATH);
  if (rootText === undefined) {
    return {
      ok: false,
      issues: [{ severity: 'error', file: PROJECT_GRAPH_PATH, message: 'The root file is missing.' }],
    };
  }
  const root = parseYaml(rootText, PROJECT_GRAPH_PATH, ProjectGraph);
  if (!root.ok) {
    if (root.issues.some((i) => /concepts/.test(i.message))) {
      root.issues.push({
        severity: 'error',
        file: PROJECT_GRAPH_PATH,
        message: `Project concepts now live in ${AREAS_DIR}/<area>.yaml, and the root lists the areas. Run the project-graph skill to convert the graph.`,
      });
    }
    return root;
  }

  const issues: Issue[] = [];
  const areas: AreaLayer[] = [];
  const listed = new Set<string>();
  root.data.areas.forEach((ref, i) => {
    const file = areaPath(ref.id);
    listed.add(file);
    const text = files.get(file);
    if (text === undefined) {
      issues.push({ severity: 'error', file: PROJECT_GRAPH_PATH, at: `areas.${i}`, message: `No area file ${file}.` });
      return;
    }
    const parsed = parseYaml(text, file, AreaGraph);
    if (!parsed.ok) {
      issues.push(...parsed.issues);
      return;
    }
    if (parsed.data.area !== ref.id) {
      issues.push({
        severity: 'error',
        file,
        at: 'area',
        message: `Expected area: ${ref.id}, the id in the root's area list.`,
      });
    }
    if (!areas.some((a) => a.id === ref.id)) areas.push({ id: ref.id, file, data: parsed.data });
  });
  for (const file of files.keys()) {
    if (file.startsWith(`${AREAS_DIR}/`) && !listed.has(file)) {
      issues.push({
        severity: 'warning',
        file,
        message: 'Not in the area list of project-graph.yaml, so it is ignored.',
      });
    }
  }

  const preferences: PreferencesLayer[] = [];
  const areaIds = new Set(root.data.areas.map((a) => a.id));
  for (const [file, text] of files) {
    if (!file.startsWith(`${PREFERENCES_DIR}/`)) continue;
    const id = file.slice(PREFERENCES_DIR.length + 1).replace(/.ya?ml$/, '');
    if (id === PROJECT_PREFERENCES_ID) {
      const parsed = parseYaml(text, file, ProjectPreferences);
      if (parsed.ok) preferences.push({ id, file, data: parsed.data });
      else issues.push(...parsed.issues);
      continue;
    }
    if (!areaIds.has(id)) {
      issues.push({
        severity: 'error',
        file,
        message: `No area ${id} in the area list of project-graph.yaml. Remove the file with the area, or name it after an area.`,
      });
      continue;
    }
    const parsed = parseYaml(text, file, AreaPreferences);
    if (!parsed.ok) {
      issues.push(...parsed.issues);
      continue;
    }
    if (parsed.data.area !== id) {
      issues.push({ severity: 'error', file, at: 'area', message: `Expected area: ${id}, the id in the file name.` });
      continue;
    }
    preferences.push({ id, file, data: parsed.data });
  }
  return { ok: true, data: { file: PROJECT_GRAPH_PATH, data: root.data, areas, preferences }, issues };
}

/** Reads the root file and every .yaml file in .learning/areas/ and .learning/preferences/ of the repo. */
export function readProjectFiles(repoRoot: string): ProjectFiles {
  const files: ProjectFiles = new Map();
  const root = path.join(repoRoot, PROJECT_GRAPH_PATH);
  if (fs.existsSync(root)) files.set(PROJECT_GRAPH_PATH, fs.readFileSync(root, 'utf8'));
  for (const dir of [AREAS_DIR, PREFERENCES_DIR]) {
    const full = path.join(repoRoot, dir);
    if (!fs.existsSync(full)) continue;
    for (const name of yamlFiles(full)) {
      files.set(`${dir}/${name}`, fs.readFileSync(path.join(full, name), 'utf8'));
    }
  }
  return files;
}

export type ProjectGraphFile = { exists: false; path: string } | ({ exists: true; path: string } & ParsedProject);

/** Reads the project graph of the repo: the root file and its area files. */
export function loadProjectGraph(repoRoot: string): ProjectGraphFile {
  const full = path.join(repoRoot, PROJECT_GRAPH_PATH);
  const files = readProjectFiles(repoRoot);
  if (!files.has(PROJECT_GRAPH_PATH)) return { exists: false, path: full };
  return { exists: true, path: full, ...parseProjectFiles(files) };
}
