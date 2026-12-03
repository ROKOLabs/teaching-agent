// Merges the generic, stack and project layers into one view (docs/design.md §3).
// Pure function. It expects layers that passed checkShared; it skips what it cannot place.
import {
  type MergedCan,
  type MergedConcept,
  type MergedGraph,
  type ProjectLayer,
  projectConcepts,
  type SharedLayer,
} from './model';
import { CAN_VERBS, type CanItem } from './schema';

function toCan(item: CanItem, stack?: string): MergedCan {
  const verb = CAN_VERBS.find((v) => item[v] !== undefined) ?? 'explain';
  return { verb, text: item[verb] ?? '', ...(stack ? { stack } : {}) };
}

export interface MergeInput {
  layers: SharedLayer[];
  project?: ProjectLayer;
  /** The stacks argument of a tool. It wins over the project graph's stacks. */
  stacks?: string[];
}

export function mergeGraph({ layers, project, stacks }: MergeInput): MergedGraph {
  const allStacks = [...new Set(layers.flatMap((l) => (l.kind === 'stack' && l.stack ? [l.stack] : [])))].sort();
  const stacksFrom: MergedGraph['stacksFrom'] = stacks ? 'argument' : project ? 'project-graph' : 'all-layers';
  const selected = stacks ?? project?.data.stacks ?? allStacks;
  const applies = (layer: SharedLayer) => layer.kind === 'generic' || selected.includes(layer.stack ?? '');

  const byId = new Map<string, MergedConcept>();
  for (const layer of layers.filter(applies)) {
    const draft = layer.data.status !== 'validated';
    for (const c of layer.data.concepts) {
      if (byId.has(c.id)) continue;
      byId.set(c.id, {
        id: c.id,
        name: c.name,
        subject: c.subject,
        topic: c.topic,
        area: null,
        summary: c.summary,
        prerequisites: [...c.prerequisites],
        can: c.can.map((item) => toCan(item)),
        resources: [...c.resources],
        stacks: [...c.stacks],
        stackNotes: [],
        pointers: [],
        domain: false,
        priority: null,
        layer: layer.kind,
        source: layer.file,
        draft,
      });
    }
  }

  for (const layer of layers.filter((l) => l.kind === 'stack' && applies(l))) {
    const stack = layer.stack ?? '';
    for (const e of layer.data.extends) {
      const target = byId.get(e.id);
      if (!target) continue;
      target.can.push(...e.can.map((item) => toCan(item, stack)));
      for (const r of e.resources) if (!target.resources.includes(r)) target.resources.push(r);
      if (e.notes) target.stackNotes.push({ stack, notes: e.notes });
    }
  }

  if (project) {
    const { data } = project;
    for (const [id, priority] of Object.entries(data.priorities)) {
      const target = byId.get(id);
      if (target) target.priority = priority;
    }
    for (const { concept: c, area } of projectConcepts(project)) {
      if (byId.has(c.id)) continue;
      byId.set(c.id, {
        id: c.id,
        name: c.name,
        subject: null,
        topic: null,
        area: area.id,
        summary: c.summary,
        prerequisites: [...c.buildsOn],
        can: [],
        resources: [],
        stacks: [...data.stacks],
        stackNotes: [],
        pointers: [...c.pointers],
        domain: c.domain,
        priority: c.priority ?? (c.domain ? 'optional' : 'required'),
        layer: 'project',
        source: area.file,
        draft: area.data.validated.by === null,
      });
    }
  }

  return { concepts: [...byId.values()], stacks: selected, stacksFrom };
}
