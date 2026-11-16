// Types shared by the loader, the checks and the merge.
import type { CanVerb, GraphFile, Priority, ProjectGraph } from './schema';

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

export interface ProjectLayer {
  file: string;
  data: ProjectGraph;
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
  area: string;
  /** null for project concepts, which have no topic. */
  topic: string | null;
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
  /** True when the file it comes from is not validated by a lead yet. */
  draft: boolean;
}

export interface MergedGraph {
  concepts: MergedConcept[];
  /** The stack layers that were applied. */
  stacks: string[];
  /** Where the stack list came from. */
  stacksFrom: 'argument' | 'project-graph' | 'all-layers';
}
