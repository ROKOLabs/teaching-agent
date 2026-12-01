// The concepts a task touches (docs/design.md §5, work_concepts): project concepts whose pointers
// match the task's files, plus the concepts they build on. Pure: the tool resolves paths first.
import type { MergedConcept } from '../graph/model';
import { MODEL } from './config';

export interface WorkConcept {
  concept: MergedConcept;
  /** The pointer that matched, or "builds on <id>". */
  via: string;
}

const segmentsOf = (p: string, ignoreCase: boolean) =>
  p
    .split(/[\\/]+/)
    .filter((s) => s !== '' && s !== '.')
    .map((s) => (ignoreCase ? s.toLowerCase() : s));

/** True when one path is the other or contains it, compared by segments. */
export function pathsOverlap(a: string, b: string, ignoreCase: boolean): boolean {
  const x = segmentsOf(a, ignoreCase);
  const y = segmentsOf(b, ignoreCase);
  if (x.length === 0 || y.length === 0) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((s, i) => s === long[i]);
}

const PRIORITY_RANK = { required: 0, useful: 1, optional: 2 } as const;
const rankOf = (c: MergedConcept) => (c.priority ? PRIORITY_RANK[c.priority] : 3);

/**
 * Project concepts with a pointer that overlaps one of the repo-relative paths, required first,
 * each followed by the concepts it builds on, so a cut keeps the basics of the top concepts. At
 * most MODEL.workConceptsMax, and `truncated` says when more matched.
 */
export function conceptsForPaths(
  concepts: readonly MergedConcept[],
  paths: readonly string[],
  ignoreCase: boolean,
): { concepts: WorkConcept[]; truncated: boolean } {
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const matched = new Map<string, string>();
  for (const c of concepts) {
    if (c.layer !== 'project') continue;
    const pointer = c.pointers.find((p) => paths.some((q) => pathsOverlap(p, q, ignoreCase)));
    if (pointer !== undefined) matched.set(c.id, pointer);
  }
  const ordered = [...matched.keys()].map((id) => byId.get(id) as MergedConcept).sort((a, b) => rankOf(a) - rankOf(b));

  const found: WorkConcept[] = [];
  const seen = new Set<string>();
  const add = (concept: MergedConcept, via: string) => {
    if (seen.has(concept.id)) return;
    seen.add(concept.id);
    found.push({ concept, via: matched.get(concept.id) ?? via });
  };
  for (const concept of ordered) {
    add(concept, '');
    for (const id of concept.prerequisites) {
      const prerequisite = byId.get(id);
      if (prerequisite) add(prerequisite, `builds on ${concept.id}`);
    }
  }
  const max = MODEL.workConceptsMax;
  return { concepts: found.slice(0, max), truncated: found.length > max };
}

/**
 * For each changed file, the project concepts whose pointers overlap it, required first. A file
 * with none is unmapped: frontend code, tests or anything the project graph doesn't cover.
 */
export function conceptsByFile(
  concepts: readonly MergedConcept[],
  files: readonly string[],
  ignoreCase: boolean,
): Array<{ file: string; concepts: MergedConcept[] }> {
  const project = concepts.filter((c) => c.layer === 'project');
  return files.map((file) => ({
    file,
    concepts: project
      .filter((c) => c.pointers.some((p) => pathsOverlap(p, file, ignoreCase)))
      .sort((a, b) => rankOf(a) - rankOf(b)),
  }));
}
