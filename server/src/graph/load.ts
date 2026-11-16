// Reads graph files from disk and parses them with the schemas. The only module in graph/ that
// touches the file system.
import fs from 'node:fs';
import path from 'node:path';
import { parseDocument } from 'yaml';
import type * as z from 'zod/v4';
import type { Issue, ProjectLayer, SharedLayer } from './model';
import { GraphFile, ProjectGraph } from './schema';

/** Where a project keeps its graph, relative to the repo root. */
export const PROJECT_GRAPH_PATH = '.learning/project-graph.yaml';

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

export function parseProjectGraph(text: string, file = PROJECT_GRAPH_PATH): Parsed<ProjectLayer> {
  const parsed = parseYaml(text, file, ProjectGraph);
  return parsed.ok ? { ok: true, data: { file, data: parsed.data } } : parsed;
}

export type ProjectGraphFile =
  | { exists: false; path: string }
  | ({ exists: true; path: string } & Parsed<ProjectLayer>);

/** Reads <repoRoot>/.learning/project-graph.yaml. */
export function loadProjectGraph(repoRoot: string): ProjectGraphFile {
  const full = path.join(repoRoot, PROJECT_GRAPH_PATH);
  if (!fs.existsSync(full)) return { exists: false, path: full };
  return { exists: true, path: full, ...parseProjectGraph(fs.readFileSync(full, 'utf8')) };
}
