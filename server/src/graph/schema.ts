// Schemas for the graph files (docs/design.md §3.1 and §3.2). They check the shape of one file.
// Rules that span files (unique ids, references, cycles) live in check.ts.
import * as z from 'zod/v4';

const SEGMENT = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*';

/** Generic and stack concepts: subject.topic.concept, each part kebab-case. */
export const CONCEPT_ID = new RegExp(`^${SEGMENT}\\.${SEGMENT}\\.${SEGMENT}$`);
/** Project concepts: project.<area>.<concept>, each part kebab-case. */
export const PROJECT_CONCEPT_ID = new RegExp(`^project\\.${SEGMENT}\\.${SEGMENT}$`);
/** Stack names and project names. */
export const NAME = new RegExp(`^${SEGMENT}$`);

const conceptId = z.string().regex(CONCEPT_ID, 'Expected an id like subject.topic.concept in kebab-case.');
const anyConceptId = z
  .string()
  .refine((id) => CONCEPT_ID.test(id) || PROJECT_CONCEPT_ID.test(id), 'Expected a concept id.');
const name = z.string().regex(NAME, 'Expected a kebab-case name.');
const text = z.string().trim().min(1);

export const Priority = z.enum(['required', 'useful', 'optional']);
export type Priority = z.infer<typeof Priority>;

export const CAN_VERBS = ['explain', 'predict', 'decide'] as const;
export type CanVerb = (typeof CAN_VERBS)[number];

/** A grading statement: exactly one of explain (level 2), predict (level 3), decide (level 4). */
export const CanItem = z
  .strictObject({ explain: text.optional(), predict: text.optional(), decide: text.optional() })
  .refine((item) => Object.keys(item).length === 1, 'Use exactly one of explain, predict or decide.');
export type CanItem = z.infer<typeof CanItem>;

const resource = z
  .url({ protocol: /^https$/, error: 'Expected an https URL.' })
  .refine((url) => !/(^|\.)roadmap\.sh$/.test(new URL(url).hostname), 'roadmap.sh is reference only (CLAUDE.md).');

export const Validated = z.strictObject({
  by: text.nullable(),
  date: z.iso.date().nullable(),
});

export const Concept = z.strictObject({
  id: conceptId,
  name: text,
  subject: name,
  topic: name,
  summary: text,
  prerequisites: z.array(conceptId).default([]),
  can: z.array(CanItem).min(1),
  stacks: z.array(z.union([z.literal('any'), name])).min(1),
  resources: z.array(resource).default([]),
});
export type Concept = z.infer<typeof Concept>;

export const Extension = z.strictObject({
  id: conceptId,
  can: z.array(CanItem).default([]),
  resources: z.array(resource).default([]),
  notes: text.optional(),
});
export type Extension = z.infer<typeof Extension>;

/** One file in plugins/learning/graphs/generic/ or graphs/stacks/<stack>/. */
export const GraphFile = z.strictObject({
  status: z.enum(['draft', 'validated']),
  validated: Validated,
  concepts: z.array(Concept).default([]),
  extends: z.array(Extension).default([]),
});
export type GraphFile = z.infer<typeof GraphFile>;

const pointer = z
  .string()
  .min(1)
  .refine((p) => !/^([a-zA-Z]:)?[\\/]/.test(p) && !p.split(/[\\/]/).includes('..'), 'Expected a path inside the repo.');

export const ProjectConcept = z.strictObject({
  id: z.string().regex(PROJECT_CONCEPT_ID, 'Expected an id like project.<area>.<concept> in kebab-case.'),
  name: text,
  summary: text,
  buildsOn: z.array(anyConceptId).default([]),
  pointers: z.array(pointer).default([]),
  domain: z.boolean().default(false),
  priority: Priority.optional(),
});
export type ProjectConcept = z.infer<typeof ProjectConcept>;

/** One entry of the root's area list. The area file is .learning/areas/<id>.yaml. */
export const AreaRef = z.strictObject({
  id: name,
  name: text,
  summary: text,
});

/** The stages of the learning path, in order (docs/design.md §3.5). */
export const STAGES = ['orientation', 'foundations', 'core', 'advanced'] as const;
export const StageId = z.enum(STAGES);
export type StageId = z.infer<typeof StageId>;

/** A key of a path override: a concept id, or area:<area id> for every concept of an area. */
export const AREA_KEY = new RegExp(`^area:${SEGMENT}$`);
const pathKey = z
  .string()
  .refine(
    (k) => CONCEPT_ID.test(k) || PROJECT_CONCEPT_ID.test(k) || AREA_KEY.test(k),
    'Expected a concept id or area:<area id>.',
  );
export const PathOverrides = z.record(pathKey, StageId);
export type PathOverrides = z.infer<typeof PathOverrides>;

export const Stage = z.strictObject({
  id: StageId,
  name: text,
  summary: text,
  concepts: z.array(conceptId).default([]),
});

/** plugins/learning/graphs/path.yaml: the default learning path. */
export const PathFile = z.strictObject({
  status: z.enum(['draft', 'validated']),
  validated: Validated,
  stages: z.array(Stage),
});
export type PathFile = z.infer<typeof PathFile>;

/** <project repo>/.learning/project-graph.yaml: the root of the project graph. */
export const ProjectGraph = z.strictObject({
  project: name,
  stacks: z.array(name).min(1),
  validated: Validated,
  priorities: z.record(conceptId, Priority).default({}),
  areas: z.array(AreaRef).default([]),
  /** Moves concepts or whole areas to another stage of the learning path. */
  path: PathOverrides.default({}),
});
export type ProjectGraph = z.infer<typeof ProjectGraph>;

/** <project repo>/.learning/areas/<id>.yaml: the project concepts of one area. */
export const AreaGraph = z.strictObject({
  area: name,
  validated: Validated,
  concepts: z.array(ProjectConcept).default([]),
});
export type AreaGraph = z.infer<typeof AreaGraph>;

/** The lists of a preferences file, in the order the skill reviews them (docs/design.md §3.2). */
export const PREFERENCE_LISTS = ['terms', 'stress', 'skip', 'conventions'] as const;
export type PreferenceList = (typeof PREFERENCE_LISTS)[number];

/** Hard limits that stop a broken file; the soft limits in MODEL.preferences only warn. */
export const PREFERENCE_HARD_LIMITS = { items: 100, chars: 1000 } as const;

/** The area id of the project-wide preferences file, so no area may use it. */
export const PROJECT_PREFERENCES_ID = 'project';

export const PreferenceItem = z.strictObject({
  text: text.max(PREFERENCE_HARD_LIMITS.chars),
  concepts: z.array(anyConceptId).default([]),
  /** Proposed items come from a run by someone who is not the expert; no reader uses them. */
  status: z.enum(['approved', 'proposed']),
  /** Where a candidate was found: a doc that states it, or code that shows the pattern. */
  source: z.strictObject({ kind: z.enum(['doc', 'code']), path: pointer }).optional(),
});
export type PreferenceItem = z.infer<typeof PreferenceItem>;

const preferenceList = z.array(PreferenceItem).max(PREFERENCE_HARD_LIMITS.items).default([]);

/** Who approved the items, and when: the area's expert, not necessarily a lead. */
export const Expert = z.strictObject({ name: text, date: z.iso.date() });

export const PreferenceLimits = z.strictObject({
  items: z.int().min(1).max(PREFERENCE_HARD_LIMITS.items).optional(),
  chars: z.int().min(20).max(PREFERENCE_HARD_LIMITS.chars).optional(),
});
export type PreferenceLimits = z.infer<typeof PreferenceLimits>;

const preferenceLists = {
  expert: Expert.nullable(),
  terms: preferenceList,
  stress: preferenceList,
  skip: preferenceList,
  conventions: preferenceList,
};

/** <project repo>/.learning/preferences/<area-id>.yaml: how the team wants one area taught. */
export const AreaPreferences = z.strictObject({ area: name, ...preferenceLists });

/** <project repo>/.learning/preferences/project.yaml: preferences for the whole project. */
export const ProjectPreferences = z.strictObject({
  scope: z.literal('project'),
  ...preferenceLists,
  /** Raises or lowers the soft limits of MODEL.preferences for this project. */
  limits: PreferenceLimits.optional(),
});

export type Preferences = z.infer<typeof AreaPreferences> | z.infer<typeof ProjectPreferences>;
