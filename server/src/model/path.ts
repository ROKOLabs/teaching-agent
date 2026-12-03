// The learning path (docs/design.md §3.5) as pure functions over the merged graph, the default
// path, the project's and the developer's overrides, and the evidence. Nothing is stored: the
// path is computed on every call.
import type { MergedConcept } from '../graph/model';
import { type PathFile, type PathOverrides, STAGES, type StageId } from '../graph/schema';
import { type Band, isWeakSign } from './confidence';
import { MODEL } from './config';
import type { EvidenceRecord } from './evidence';
import { EXTRA_RANK, type OnboardingPath, onboardingScope, orderConcepts } from './onboarding';
import { assessAll, NOT_ASSESSED } from './profile';

/** The project area whose concepts are always orientation. */
export const OVERVIEW_AREA = 'overview';

/** The developer's own layer of the path: path.json in the data home. */
export interface PersonalPath {
  pins: string[];
  skips: string[];
  moves: PathOverrides;
}

export const EMPTY_PERSONAL_PATH: PersonalPath = { pins: [], skips: [], moves: {} };

export type PathStatus = 'passed' | 'open' | 'locked' | 'skipped';

export interface PathConcept {
  id: string;
  name: string;
  layer: MergedConcept['layer'] | 'discovered';
  /** The subject of a generic or stack concept; null for project and discovered concepts. */
  subject: string | null;
  /** The area of a project concept; null for the others. */
  area: string | null;
  stage: StageId;
  status: PathStatus;
  pinned: boolean;
  /** True when the concept must pass before the next stage opens. */
  gate: boolean;
  band: Band;
  /** The stage that must be finished first, for a locked concept. */
  waitsFor: StageId | null;
}

export interface PathStage {
  id: StageId;
  name: string;
  summary: string;
  open: boolean;
  gateTotal: number;
  gatePassed: number;
  concepts: PathConcept[];
}

export interface LearningPath {
  stages: PathStage[];
  /** The first stage with a gate concept that has not passed; the last stage when all passed. */
  current: StageId;
  /** Pins not taught yet, then the open concepts of the current stage that have not passed. */
  next: PathConcept[];
  concept: (id: string) => PathConcept | undefined;
  /** Whether a lesson on these concepts (the first one decides) may be taught now. */
  lessonOpen: (conceptIds: readonly string[]) => { open: boolean; waitsFor: StageId | null };
}

const stageIndex = (s: StageId) => STAGES.indexOf(s);
const later = (a: StageId, b: StageId): StageId => (stageIndex(a) >= stageIndex(b) ? a : b);

/** The concept's own override, then its area's: the developer's layer first, then the project's. */
function overrideOf(c: MergedConcept, layers: readonly PathOverrides[]): StageId | undefined {
  const areaKey = c.area !== null ? `area:${c.area}` : null;
  for (const layer of layers) {
    const own = layer[c.id];
    if (own) return own;
    if (areaKey && layer[areaKey]) return layer[areaKey];
  }
  return undefined;
}

/**
 * The stage of every concept: an override first, then the default path, then the rules. A
 * project concept of the overview area is orientation; any other concept goes to the latest
 * stage of what it builds on, at least foundations; a discovered concept is core.
 */
export function stagesOf(input: {
  concepts: readonly MergedConcept[];
  shipped: PathFile;
  projectPath: PathOverrides;
  personal: PersonalPath;
  discovered?: readonly string[];
}): Map<string, StageId> {
  const listed = new Map<string, StageId>();
  for (const stage of input.shipped.stages) for (const id of stage.concepts) listed.set(id, stage.id);
  const byId = new Map(input.concepts.map((c) => [c.id, c]));
  const layers = [input.personal.moves, input.projectPath];
  const stages = new Map<string, StageId>();
  const visiting = new Set<string>();

  const stageOf = (id: string): StageId => {
    const known = stages.get(id);
    if (known) return known;
    const c = byId.get(id);
    if (!c) return 'core';
    const override = overrideOf(c, layers);
    let stage: StageId;
    if (override) stage = override;
    else if (listed.has(id)) stage = listed.get(id) as StageId;
    else if (c.area === OVERVIEW_AREA) stage = 'orientation';
    else {
      visiting.add(id);
      stage = 'foundations';
      for (const pre of c.prerequisites) if (!visiting.has(pre) && byId.has(pre)) stage = later(stage, stageOf(pre));
      visiting.delete(id);
    }
    stages.set(id, stage);
    return stage;
  };

  for (const c of input.concepts) stageOf(c.id);
  for (const id of input.discovered ?? []) stages.set(id, input.personal.moves[id] ?? 'core');
  return stages;
}

/** The concepts that are always required in onboarding: orientation and the project's overview area. */
export function alwaysRequiredOf(
  concepts: readonly MergedConcept[],
  stages: ReadonlyMap<string, StageId>,
): Set<string> {
  return new Set(
    concepts.filter((c) => stages.get(c.id) === 'orientation' || c.area === OVERVIEW_AREA).map((c) => c.id),
  );
}

/** The path as onboarding uses it. */
export function onboardingPathOf(
  concepts: readonly MergedConcept[],
  stages: ReadonlyMap<string, StageId>,
  personal: PersonalPath,
): OnboardingPath {
  return {
    stageOf: (id) => stages.get(id),
    alwaysRequired: alwaysRequiredOf(concepts, stages),
    skips: new Set(personal.skips),
  };
}

/** A concept passed the gate: skipped, introduced or better, or taught in a learning session. */
export function passedIds(
  records: readonly EvidenceRecord[],
  bandOf: (id: string) => Band,
  skips: ReadonlySet<string>,
): (id: string) => boolean {
  const taught = new Set(
    records.filter((r) => r.context === 'learning_session' && !isWeakSign(r)).map((r) => r.conceptId),
  );
  const known: readonly Band[] = ['introduced', 'familiar', 'proficient'];
  return (id) => skips.has(id) || taught.has(id) || known.includes(bandOf(id));
}

export function learningPath(input: {
  concepts: readonly MergedConcept[];
  discovered?: readonly { id: string; name: string }[];
  records: readonly EvidenceRecord[];
  shipped: PathFile;
  projectPath: PathOverrides;
  personal: PersonalPath;
  focusAreas: readonly string[];
}): LearningPath {
  const { personal, records } = input;
  const discovered = input.discovered ?? [];
  const stages = stagesOf({ ...input, discovered: discovered.map((d) => d.id) });
  const skips = new Set(personal.skips);
  const assessments = assessAll(records);
  const bandOf = (id: string) => (assessments.get(id) ?? NOT_ASSESSED).band;
  const passed = passedIds(records, bandOf, skips);

  const scope = onboardingScope(input.concepts, input.focusAreas, {
    alwaysRequired: alwaysRequiredOf(input.concepts, stages),
    skips,
  });
  const gate = new Set([...scope].filter(([, e]) => e.rank < EXTRA_RANK).map(([id]) => id));

  const currentIndex = (() => {
    for (let i = 0; i < STAGES.length; i++) {
      if ([...gate].some((id) => stages.get(id) === STAGES[i] && !passed(id))) return i;
    }
    return STAGES.length - 1;
  })();
  const current = STAGES[currentIndex] as StageId;
  const isOpenStage = (s: StageId) => stageIndex(s) <= currentIndex;

  const byId = new Map(input.concepts.map((c) => [c.id, c]));
  const rank = (id: string) => scope.get(id)?.rank ?? 2;
  const ordered = orderConcepts([...byId.keys()], byId, (id) => [
    stageIndex(stages.get(id) ?? 'core'),
    gate.has(id) ? 0 : 1,
    rank(id),
  ]);
  const pins = new Set(personal.pins);
  const toConcept = (
    id: string,
    name: string,
    layer: PathConcept['layer'],
    subject: string | null,
    area: string | null,
  ): PathConcept => {
    const stage = stages.get(id) ?? 'core';
    const status: PathStatus = skips.has(id)
      ? 'skipped'
      : passed(id)
        ? 'passed'
        : isOpenStage(stage)
          ? 'open'
          : 'locked';
    return {
      id,
      name,
      layer,
      subject,
      area,
      stage,
      status,
      pinned: pins.has(id),
      gate: gate.has(id),
      band: bandOf(id),
      waitsFor: status === 'locked' ? current : null,
    };
  };
  const all = [
    ...ordered.map((id) => {
      const c = byId.get(id) as MergedConcept;
      return toConcept(id, c.name, c.layer, c.subject, c.area);
    }),
    ...discovered.map((d) => toConcept(d.id, d.name, 'discovered', null, null)),
  ];
  const byConcept = new Map(all.map((c) => [c.id, c]));

  const pathStages: PathStage[] = input.shipped.stages.map((s) => {
    const concepts = all.filter((c) => c.stage === s.id);
    const gated = concepts.filter((c) => c.gate);
    return {
      id: s.id,
      name: s.name,
      summary: s.summary,
      open: isOpenStage(s.id),
      gateTotal: gated.length,
      gatePassed: gated.filter((c) => passed(c.id)).length,
      concepts,
    };
  });

  const taught = new Set(records.filter((r) => r.context === 'learning_session').map((r) => r.conceptId));
  const pinned = personal.pins
    .map((id) => byConcept.get(id))
    .filter((c): c is PathConcept => c !== undefined && c.status !== 'skipped' && !taught.has(c.id));
  const nextInStage = all.filter((c) => c.stage === current && c.status === 'open' && !c.pinned);
  const next = [...pinned, ...nextInStage.filter((c) => c.gate), ...nextInStage.filter((c) => !c.gate)].slice(
    0,
    Math.max(MODEL.path.nextConcepts, pinned.length),
  );

  const orientationPassed = currentIndex > stageIndex('orientation');
  const corePassed = currentIndex > stageIndex('core');
  return {
    stages: pathStages,
    current,
    next,
    concept: (id) => byConcept.get(id),
    lessonOpen: (conceptIds) => {
      const first = conceptIds[0];
      const stage = (first && byConcept.get(first)?.stage) || 'core';
      if (!orientationPassed) return { open: false, waitsFor: 'orientation' };
      if (stage === 'advanced' && !corePassed) return { open: false, waitsFor: 'core' };
      return { open: true, waitsFor: null };
    },
  };
}
