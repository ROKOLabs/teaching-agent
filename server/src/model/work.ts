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

/**
 * Project concepts with a pointer that overlaps one of the repo-relative paths, in graph order,
 * then the concepts they build on. At most MODEL.workConceptsMax, and `truncated` says when more
 * matched.
 */
export function conceptsForPaths(
  concepts: readonly MergedConcept[],
  paths: readonly string[],
  ignoreCase: boolean,
): { concepts: WorkConcept[]; truncated: boolean } {
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const found: WorkConcept[] = [];
  const seen = new Set<string>();
  for (const c of concepts) {
    if (c.layer !== 'project') continue;
    const pointer = c.pointers.find((p) => paths.some((q) => pathsOverlap(p, q, ignoreCase)));
    if (pointer === undefined) continue;
    found.push({ concept: c, via: pointer });
    seen.add(c.id);
  }
  for (const { concept } of [...found]) {
    for (const id of concept.prerequisites) {
      const prerequisite = byId.get(id);
      if (!prerequisite || seen.has(id)) continue;
      found.push({ concept: prerequisite, via: `builds on ${concept.id}` });
      seen.add(id);
    }
  }
  const max = MODEL.workConceptsMax;
  return { concepts: found.slice(0, max), truncated: found.length > max };
}
