// The onboarding plan (docs/design.md §6) as pure functions over the merged graph, the evidence
// log and the learner's focus areas. Nothing here is stored: the plan is computed on every call.
import type { MergedConcept } from '../graph/model';
import { type Priority, STAGES, type StageId } from '../graph/schema';
import { isWeakSign } from './confidence';
import { MODEL } from './config';
import type { EvidenceRecord } from './evidence';

const PRIORITY_RANK: Record<Priority, number> = { required: 0, useful: 1, optional: 2 };
/** Domain concepts go last within their priority. */
const DOMAIN_STEP = 0.5;
/** Ranks below this are required; the rest is extra. */
export const EXTRA_RANK = 1;

export interface ScopeEntry {
  rank: number;
  /** The concept that pulled this one into the scope or raised its rank, if any. */
  neededBy: string | null;
}

export interface PlanConcept {
  id: string;
  name: string;
  layer: MergedConcept['layer'];
  subject: string | null;
  topic: string | null;
  area: string | null;
  priority: Priority | null;
  domain: boolean;
  neededBy: string | null;
  /** The stage of the learning path (docs/design.md §3.5); null without a path. */
  stage: StageId | null;
}

/** The learning path as onboarding sees it: the stage of each concept, what is always required, what is skipped. */
export interface OnboardingPath {
  stageOf: (id: string) => StageId | undefined;
  alwaysRequired: ReadonlySet<string>;
  skips: ReadonlySet<string>;
}

export interface PlanPart {
  concepts: PlanConcept[];
}

export interface OnboardingProgress {
  requiredTotal: number;
  requiredChecked: number;
  requiredPartsLeft: number;
  extraPartsLeft: number;
  /** "Part N of M" for the next required part; N = M when the required parts are done. */
  partNumber: number;
  partsOf: number;
}

export interface OnboardingPlan {
  required: PlanPart[];
  extra: PlanPart[];
  progress: OnboardingProgress;
}

const rankOf = (c: MergedConcept): number | null =>
  c.priority === null ? null : PRIORITY_RANK[c.priority] + (c.domain ? DOMAIN_STEP : 0);

/** Parts group by subject for generic and stack concepts (their topics hold 1-3 concepts), and by
 * project area for project concepts. */
const groupOf = (c: MergedConcept): string => (c.area !== null ? `project.${c.area}` : (c.subject ?? ''));

/**
 * The concepts onboarding covers, with their rank. Seeds: generic and stack concepts with a
 * priority, and the project concepts of the focus areas. Prerequisites join with the rank of the
 * concept that needs them; a project concept outside the focus joins as extra at most.
 */
export function onboardingScope(
  concepts: readonly MergedConcept[],
  focusAreas: readonly string[],
  options: { alwaysRequired?: ReadonlySet<string>; skips?: ReadonlySet<string> } = {},
): Map<string, ScopeEntry> {
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const focus = new Set(focusAreas);
  const skips = options.skips ?? new Set<string>();
  const scope = new Map<string, ScopeEntry>();
  for (const c of concepts) {
    if (skips.has(c.id)) continue;
    if (options.alwaysRequired?.has(c.id)) {
      scope.set(c.id, { rank: 0, neededBy: null });
      continue;
    }
    const rank = rankOf(c);
    if (rank === null) continue;
    if (c.layer === 'project' && !focus.has(c.area ?? '')) continue;
    scope.set(c.id, { rank, neededBy: null });
  }

  const queue = [...scope.keys()];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    const entry = scope.get(id) as ScopeEntry;
    for (const preId of byId.get(id)?.prerequisites ?? []) {
      const pre = byId.get(preId);
      if (!pre || skips.has(preId)) continue;
      const outside = pre.layer === 'project' && !focus.has(pre.area ?? '');
      const rank = outside ? Math.max(entry.rank, EXTRA_RANK) : entry.rank;
      const current = scope.get(preId);
      if (current && current.rank <= rank) continue;
      scope.set(preId, { rank, neededBy: id });
      queue.push(preId);
    }
  }
  return scope;
}

/** The number of required concepts for a focus, for choosing areas. */
export function requiredSize(
  concepts: readonly MergedConcept[],
  focusAreas: readonly string[],
  path?: OnboardingPath,
): number {
  return [...onboardingScope(concepts, focusAreas, path ?? {}).values()].filter((e) => e.rank < EXTRA_RANK).length;
}

/**
 * Concept ids that have left the plan: any answer, applied or preceptor evidence, or a negative
 * self-rating ("never heard of it" marks a gap). "I know this" alone, and a weak sign seen in
 * work, keep a concept open.
 */
export function checkedIds(records: readonly EvidenceRecord[]): Set<string> {
  const checked = new Set<string>();
  for (const r of records) {
    if (isWeakSign(r)) continue;
    const negative = r.outcome === 'dont_know' || r.outcome === 'wrong';
    if (r.source !== 'self_rating' || negative) checked.add(r.conceptId);
  }
  return checked;
}

/** Topological order, prerequisites first; among ready concepts by stage, rank, group, graph order. */
function order(
  ids: readonly string[],
  scope: Map<string, ScopeEntry>,
  byId: Map<string, MergedConcept>,
  stageIndex: (id: string) => number,
): string[] {
  return orderConcepts(ids, byId, (id) => [stageIndex(id), (scope.get(id) as ScopeEntry).rank]);
}

/**
 * Topological order, prerequisites first. Among the concepts that are ready, the smallest
 * `lead` key comes first (compared element by element), then the group, then the graph order.
 */
export function orderConcepts(
  ids: readonly string[],
  byId: ReadonlyMap<string, MergedConcept>,
  lead: (id: string) => readonly number[],
): string[] {
  const index = new Map([...byId.keys()].map((id, i) => [id, i]));
  const groupIndex = new Map<string, number>();
  for (const c of byId.values()) if (!groupIndex.has(groupOf(c))) groupIndex.set(groupOf(c), groupIndex.size);
  const key = (id: string): number[] => {
    const c = byId.get(id);
    return [...lead(id), c ? (groupIndex.get(groupOf(c)) ?? 0) : 0, index.get(id) ?? Number.MAX_SAFE_INTEGER];
  };
  const before = (a: string, b: string): boolean => {
    const [ka, kb] = [key(a), key(b)];
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return (ka[i] as number) < (kb[i] as number);
    return false;
  };

  const remaining = new Set(ids);
  const waitsOn = (id: string) => (byId.get(id)?.prerequisites ?? []).filter((p) => p !== id && remaining.has(p));
  const result: string[] = [];
  while (remaining.size > 0) {
    let next: string | null = null;
    for (const id of remaining) if (waitsOn(id).length === 0 && (next === null || before(id, next))) next = id;
    // A cycle (the graph checks reject them): take the first remaining concept by key.
    if (next === null) for (const id of remaining) if (next === null || before(id, next)) next = id;
    remaining.delete(next as string);
    result.push(next as string);
  }
  return result;
}

/** Cut an ordered list into parts of up to partMax, starting a new part at a group change once a
 * part has partMin concepts. A group includes the stage, so a stage change starts a part too. */
function cut(ids: readonly string[], byId: Map<string, MergedConcept>, stageIndex: (id: string) => number): string[][] {
  const { partMin, partMax } = MODEL.onboarding;
  const parts: string[][] = [];
  let current: string[] = [];
  for (const id of ids) {
    const last = current.at(-1);
    const groupChange =
      last !== undefined &&
      (groupOf(byId.get(last) as MergedConcept) !== groupOf(byId.get(id) as MergedConcept) ||
        stageIndex(last) !== stageIndex(id));
    if (current.length >= partMax || (current.length >= partMin && groupChange)) {
      parts.push(current);
      current = [];
    }
    current.push(id);
  }
  if (current.length > 0) {
    const previous = parts.pop();
    if (!previous || current.length >= partMin) parts.push(...(previous ? [previous] : []), current);
    else {
      // A short last part joins the previous one, or the two are split evenly (5 + 1 → 3 + 3).
      const both = [...previous, ...current];
      const half = both.length <= partMax ? both.length : Math.ceil(both.length / 2);
      parts.push(both.slice(0, half), ...(half < both.length ? [both.slice(half)] : []));
    }
  }
  return parts;
}

/** The onboarding plan: open required and extra parts in order, and the progress. */
export function onboardingPlan(input: {
  concepts: readonly MergedConcept[];
  records: readonly EvidenceRecord[];
  focusAreas: readonly string[];
  path?: OnboardingPath;
}): OnboardingPlan {
  const byId = new Map(input.concepts.map((c) => [c.id, c]));
  const scope = onboardingScope(input.concepts, input.focusAreas, input.path ?? {});
  const stageOf = (id: string) => input.path?.stageOf(id) ?? null;
  const stageIndex = (id: string) => {
    const stage = stageOf(id);
    return stage === null ? 0 : STAGES.indexOf(stage);
  };
  const checked = checkedIds(input.records);
  const requiredIds = [...scope].filter(([, e]) => e.rank < EXTRA_RANK).map(([id]) => id);
  const extraIds = [...scope].filter(([, e]) => e.rank >= EXTRA_RANK).map(([id]) => id);
  const open = (ids: string[]) => ids.filter((id) => !checked.has(id));

  const toPart = (ids: string[]): PlanPart => ({
    concepts: ids.map((id) => {
      const c = byId.get(id) as MergedConcept;
      return {
        id,
        name: c.name,
        layer: c.layer,
        subject: c.subject,
        topic: c.topic,
        area: c.area,
        priority: c.priority,
        domain: c.domain,
        neededBy: (scope.get(id) as ScopeEntry).neededBy,
        stage: stageOf(id),
      };
    }),
  });

  const parts = (ids: string[]) => cut(order(ids, scope, byId, stageIndex), byId, stageIndex);
  const required = parts(open(requiredIds)).map(toPart);
  const extra = parts(open(extraIds)).map(toPart);
  const partsOf = parts(requiredIds).length;
  return {
    required,
    extra,
    progress: {
      requiredTotal: requiredIds.length,
      requiredChecked: requiredIds.length - open(requiredIds).length,
      requiredPartsLeft: required.length,
      extraPartsLeft: extra.length,
      partNumber: required.length === 0 ? partsOf : Math.max(1, partsOf - required.length + 1),
      partsOf,
    },
  };
}
