// Rules that span graph files. Pure functions: layers in, issues out.

import { preferenceLimits } from '../model/preferences';
import { type Issue, type ProjectLayer, projectConcepts, type SharedLayer } from './model';
import { type PathFile, PREFERENCE_LISTS, PROJECT_PREFERENCES_ID, STAGES } from './schema';

function findCycles(edges: Map<string, string[]>): string[][] {
  const state = new Map<string, 'visiting' | 'done'>();
  const cycles: string[][] = [];
  const stack: string[] = [];
  const visit = (id: string) => {
    state.set(id, 'visiting');
    stack.push(id);
    for (const next of edges.get(id) ?? []) {
      if (!edges.has(next)) continue; // a missing id is reported separately
      if (state.get(next) === 'visiting') cycles.push([...stack.slice(stack.indexOf(next)), next]);
      else if (!state.has(next)) visit(next);
    }
    stack.pop();
    state.set(id, 'done');
  };
  for (const id of edges.keys()) if (!state.has(id)) visit(id);
  return cycles;
}

/** Checks the generic and stack layers together. */
export function checkShared(layers: SharedLayer[]): Issue[] {
  const issues: Issue[] = [];
  const err = (file: string, at: string, message: string) => issues.push({ severity: 'error', file, at, message });

  // id → where it was first defined
  const owner = new Map<string, { file: string; kind: SharedLayer['kind']; stack?: string }>();
  for (const layer of layers) {
    layer.data.concepts.forEach((c, i) => {
      const at = `concepts.${i}`;
      if (!c.id.startsWith(`${c.subject}.${c.topic}.`)) {
        err(layer.file, `${at}.id`, `The id ${c.id} must start with its subject and topic: ${c.subject}.${c.topic}.`);
      }
      if (layer.kind === 'generic' && (c.stacks.length !== 1 || c.stacks[0] !== 'any')) {
        err(
          layer.file,
          `${at}.stacks`,
          'A generic concept has stacks: [any]. Put stack-specific concepts in a stack layer.',
        );
      }
      if (layer.kind === 'stack') {
        if (c.subject !== layer.stack) {
          err(layer.file, `${at}.subject`, `A concept in the ${layer.stack} layer uses ${layer.stack} as its subject.`);
        }
        if (c.stacks.length !== 1 || c.stacks[0] !== layer.stack) {
          err(layer.file, `${at}.stacks`, `A concept in the ${layer.stack} layer has stacks: [${layer.stack}].`);
        }
      }
      const first = owner.get(c.id);
      if (first) err(layer.file, `${at}.id`, `Duplicate id ${c.id}. It is already defined in ${first.file}.`);
      else owner.set(c.id, { file: layer.file, kind: layer.kind, stack: layer.stack });
    });
  }

  for (const layer of layers) {
    layer.data.concepts.forEach((c, i) => {
      c.prerequisites.forEach((p, j) => {
        const target = owner.get(p);
        const at = `concepts.${i}.prerequisites.${j}`;
        if (!target) err(layer.file, at, `Unknown prerequisite ${p}.`);
        else if (target.kind === 'stack' && target.stack !== layer.stack) {
          err(
            layer.file,
            at,
            `${p} belongs to the ${target.stack} layer. Only concepts of the same stack can depend on it.`,
          );
        }
      });
    });
    layer.data.extends.forEach((e, i) => {
      const at = `extends.${i}.id`;
      if (layer.kind === 'generic') err(layer.file, at, 'Only stack layers can extend concepts.');
      else if (owner.get(e.id)?.kind !== 'generic') err(layer.file, at, `${e.id} is not a generic concept.`);
    });
  }

  const edges = new Map<string, string[]>();
  for (const layer of layers) for (const c of layer.data.concepts) edges.set(c.id, c.prerequisites);
  for (const cycle of findCycles(edges)) {
    issues.push({
      severity: 'error',
      file: owner.get(cycle[0] ?? '')?.file,
      message: `Prerequisite cycle: ${cycle.join(' → ')}.`,
    });
  }
  return issues;
}

/**
 * Checks the default learning path against the shared layers: the 4 stages in order, every
 * concept known and in one stage, and no concept before a prerequisite's stage.
 */
export function checkPath(layers: SharedLayer[], pathFile: PathFile, file = 'path.yaml'): Issue[] {
  const issues: Issue[] = [];
  const err = (at: string, message: string) => issues.push({ severity: 'error', file, at, message });
  const ids = pathFile.stages.map((s) => s.id);
  if (ids.join() !== STAGES.join()) err('stages', `Expected the stages ${STAGES.join(', ')}, in this order.`);

  const known = new Map<string, string[]>();
  for (const layer of layers) for (const c of layer.data.concepts) known.set(c.id, c.prerequisites);
  const stageOf = new Map<string, number>();
  pathFile.stages.forEach((stage, i) => {
    stage.concepts.forEach((id, j) => {
      const at = `stages.${i}.concepts.${j}`;
      if (!known.has(id)) err(at, `Unknown concept ${id}.`);
      else if (stageOf.has(id)) err(at, `${id} is already in an earlier stage.`);
      else stageOf.set(id, i);
    });
  });
  for (const [id, stage] of stageOf) {
    for (const pre of known.get(id) ?? []) {
      const preStage = stageOf.get(pre);
      if (preStage !== undefined && preStage > stage) {
        err('stages', `${id} comes before its prerequisite ${pre}. Move one of them.`);
      }
    }
  }
  return issues;
}

/** Checks a project graph (root and area files) against the shared layers. */
export function checkProject(layers: SharedLayer[], project: ProjectLayer): Issue[] {
  const issues: Issue[] = [];
  const { file, data } = project;
  const add = (severity: Issue['severity'], where: string, at: string | undefined, message: string) =>
    issues.push({ severity, file: where, at, message });

  const shared = new Map<string, SharedLayer>();
  for (const layer of layers) for (const c of layer.data.concepts) shared.set(c.id, layer);
  const stackLayers = new Set(layers.filter((l) => l.kind === 'stack').map((l) => l.stack));

  data.stacks.forEach((s, i) => {
    if (!stackLayers.has(s))
      add('warning', file, `stacks.${i}`, `There is no ${s} stack layer yet, so only generic concepts apply for it.`);
  });

  for (const id of Object.keys(data.priorities)) {
    const layer = shared.get(id);
    if (!layer) add('error', file, `priorities.${id}`, `Unknown concept ${id}.`);
    else if (layer.kind === 'stack' && !data.stacks.includes(layer.stack ?? '')) {
      add(
        'warning',
        file,
        `priorities.${id}`,
        `${id} belongs to the ${layer.stack} stack, which this project does not list.`,
      );
    }
  }

  const areaIds = new Set<string>();
  data.areas.forEach((a, i) => {
    if (areaIds.has(a.id)) add('error', file, `areas.${i}.id`, `Duplicate area ${a.id}.`);
    if (a.id === PROJECT_PREFERENCES_ID) {
      add('error', file, `areas.${i}.id`, `The area id ${a.id} is reserved for the project-wide preferences.`);
    }
    areaIds.add(a.id);
  });

  const concepts = projectConcepts(project);
  const projectIds = new Set<string>();
  for (const { concept, area, index } of concepts) {
    if (!concept.id.startsWith(`project.${area.id}.`)) {
      add(
        'error',
        area.file,
        `concepts.${index}.id`,
        `${concept.id} must start with project.${area.id}. in this area.`,
      );
    }
    if (projectIds.has(concept.id)) add('error', area.file, `concepts.${index}.id`, `Duplicate id ${concept.id}.`);
    projectIds.add(concept.id);
  }
  for (const { concept, area, index } of concepts) {
    concept.buildsOn.forEach((b, j) => {
      if (!shared.has(b) && !projectIds.has(b)) {
        add('error', area.file, `concepts.${index}.buildsOn.${j}`, `Unknown concept ${b}.`);
      }
    });
  }

  const edges = new Map<string, string[]>();
  for (const { concept } of concepts) edges.set(concept.id, concept.buildsOn);
  for (const cycle of findCycles(edges)) add('error', file, undefined, `buildsOn cycle: ${cycle.join(' → ')}.`);

  for (const key of Object.keys(data.path)) {
    const area = key.startsWith('area:') ? key.slice('area:'.length) : null;
    if (area !== null && !areaIds.has(area)) add('error', file, `path.${key}`, `Unknown area ${area}.`);
    if (area === null && !shared.has(key) && !projectIds.has(key)) {
      add('error', file, `path.${key}`, `Unknown concept ${key}.`);
    }
  }

  const limits = preferenceLimits(project.preferences);
  for (const prefs of project.preferences) {
    let approved = 0;
    for (const list of PREFERENCE_LISTS) {
      const items = prefs.data[list];
      items.forEach((item, i) => {
        if (item.status === 'approved') approved++;
        item.concepts.forEach((c, j) => {
          if (!shared.has(c) && !projectIds.has(c)) {
            add('error', prefs.file, `${list}.${i}.concepts.${j}`, `Unknown concept ${c}.`);
          }
        });
        if (item.text.length > limits.chars) {
          add(
            'warning',
            prefs.file,
            `${list}.${i}.text`,
            `Longer than ${limits.chars} characters, so readers cut it. Shorten it, or raise limits.chars in preferences/project.yaml.`,
          );
        }
      });
      const approvedItems = items.filter((item) => item.status === 'approved').length;
      if (approvedItems > limits.items) {
        add(
          'warning',
          prefs.file,
          list,
          `${approvedItems} approved items, above the limit of ${limits.items}: readers show the first ${limits.items}. Merge or drop some, or raise limits.items in preferences/project.yaml.`,
        );
      }
    }
    if (approved > 0 && prefs.data.expert === null) {
      add('error', prefs.file, 'expert', 'Approved items need the expert who approved them.');
    }
  }

  const notValidated = 'Not validated yet. A backend developer on the project validates it through a PR.';
  if (data.validated.by === null) add('warning', file, 'validated', notValidated);
  for (const area of project.areas) {
    if (area.data.validated.by === null) add('warning', area.file, 'validated', notValidated);
  }
  return issues;
}
