// Schemas for the graph files (docs/design.md §3.1 and §3.2). They check the shape of one file.
// Rules that span files (unique ids, references, cycles) live in check.ts.
import * as z from 'zod/v4';

const SEGMENT = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*';

/** Generic and stack concepts: area.topic.concept, each part kebab-case. */
export const CONCEPT_ID = new RegExp(`^${SEGMENT}\\.${SEGMENT}\\.${SEGMENT}$`);
/** Project concepts: project.<area>.<concept>, each part kebab-case. */
export const PROJECT_CONCEPT_ID = new RegExp(`^project\\.${SEGMENT}\\.${SEGMENT}$`);
/** Stack names and project names. */
export const NAME = new RegExp(`^${SEGMENT}$`);

const conceptId = z.string().regex(CONCEPT_ID, 'Expected an id like area.topic.concept in kebab-case.');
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
  area: name,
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

/** <project repo>/.learning/project-graph.yaml: the root of the project graph. */
export const ProjectGraph = z.strictObject({
  project: name,
  stacks: z.array(name).min(1),
  validated: Validated,
  priorities: z.record(conceptId, Priority).default({}),
  areas: z.array(AreaRef).default([]),
});
export type ProjectGraph = z.infer<typeof ProjectGraph>;

/** <project repo>/.learning/areas/<id>.yaml: the project concepts of one area. */
export const AreaGraph = z.strictObject({
  area: name,
  validated: Validated,
  concepts: z.array(ProjectConcept).default([]),
});
export type AreaGraph = z.infer<typeof AreaGraph>;
