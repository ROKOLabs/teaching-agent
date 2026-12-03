// Types shared by the loader, the checks and the merge.
import type { AreaGraph, CanVerb, GraphFile, Preferences, Priority, ProjectConcept, ProjectGraph } from './schema';

export interface Issue {
  severity: 'error' | 'warning';
  /** Path relative to the graphs folder or the repo root, for example generic/data.yaml. */
  file?: string;
  /** Location inside the file, for example concepts.3.id or line 12. */
  at?: string;
  message: string;
}

/** One file of the generic layer or of a stack layer. */
export interface SharedLayer {
  kind: 'generic' | 'stack';
  /** The stack name (the folder name) for a stack layer. */
  stack?: string;
  file: string;
  data: GraphFile;
}

/** One area file of a project graph: .learning/areas/<id>.yaml. */
export interface AreaLayer {
  /** The area id, from the root's area list. */
  id: string;
  file: string;
  data: AreaGraph;
}

/** One preferences file: .learning/preferences/<area-id>.yaml, or project.yaml for the whole project. */
export interface PreferencesLayer {
  /** The area id, or "project". */
  id: string;
  file: string;
  data: Preferences;
}

/** A project graph: the root file, the area files it lists and the preferences files that could be read. */
export interface ProjectLayer {
  file: string;
  data: ProjectGraph;
  areas: AreaLayer[];
  preferences: PreferencesLayer[];
}

/** Every project concept with its area and position, for checks and merge. */
export function projectConcepts(
  project: ProjectLayer,
): Array<{ concept: ProjectConcept; area: AreaLayer; index: number }> {
  return project.areas.flatMap((area) => area.data.concepts.map((concept, index) => ({ concept, area, index })));
}

export interface MergedCan {
  verb: CanVerb;
  text: string;
  /** Set when a stack extension added the statement. */
  stack?: string;
}

export interface MergedConcept {
  id: string;
  name: string;
  /** The subject of a generic or stack concept; null for project concepts. */
  subject: string | null;
  /** The topic of a generic or stack concept; null for project concepts. */
  topic: string | null;
  /** The area of the repo a project concept lives in; null for generic and stack concepts. */
  area: string | null;
  summary: string;
  /** Prerequisites for generic and stack concepts, buildsOn for project concepts. */
  prerequisites: string[];
  can: MergedCan[];
  resources: string[];
  stacks: string[];
  stackNotes: Array<{ stack: string; notes: string }>;
  pointers: string[];
  domain: boolean;
  priority: Priority | null;
  layer: 'generic' | 'stack' | 'project';
  /** The file the concept comes from. */
  source: string;
  /** True when the file it comes from is not validated by an expert yet. */
  draft: boolean;
}

export interface MergedGraph {
  concepts: MergedConcept[];
  /** The stack layers that were applied. */
  stacks: string[];
  /** Where the stack list came from. */
  stacksFrom: 'argument' | 'project-graph' | 'all-layers';
}
