// Rules that span graph files. Pure functions: layers in, issues out.
import type { Issue, ProjectLayer, SharedLayer } from './model';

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
      if (!c.id.startsWith(`${c.area}.${c.topic}.`)) {
        err(layer.file, `${at}.id`, `The id ${c.id} must start with its area and topic: ${c.area}.${c.topic}.`);
      }
      if (layer.kind === 'generic' && (c.stacks.length !== 1 || c.stacks[0] !== 'any')) {
        err(
          layer.file,
          `${at}.stacks`,
          'A generic concept has stacks: [any]. Put stack-specific concepts in a stack layer.',
        );
      }
      if (layer.kind === 'stack') {
        if (c.area !== layer.stack) {
          err(layer.file, `${at}.area`, `A concept in the ${layer.stack} layer uses ${layer.stack} as its area.`);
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

/** Checks a project graph against the shared layers. */
export function checkProject(layers: SharedLayer[], project: ProjectLayer): Issue[] {
  const issues: Issue[] = [];
  const { file, data } = project;
  const add = (severity: Issue['severity'], at: string | undefined, message: string) =>
    issues.push({ severity, file, at, message });

  const shared = new Map<string, SharedLayer>();
  for (const layer of layers) for (const c of layer.data.concepts) shared.set(c.id, layer);
  const stackLayers = new Set(layers.filter((l) => l.kind === 'stack').map((l) => l.stack));

  data.stacks.forEach((s, i) => {
    if (!stackLayers.has(s))
      add('warning', `stacks.${i}`, `There is no ${s} stack layer yet, so only generic concepts apply for it.`);
  });

  for (const id of Object.keys(data.priorities)) {
    const layer = shared.get(id);
    if (!layer) add('error', `priorities.${id}`, `Unknown concept ${id}.`);
    else if (layer.kind === 'stack' && !data.stacks.includes(layer.stack ?? '')) {
      add(
        'warning',
        `priorities.${id}`,
        `${id} belongs to the ${layer.stack} stack, which this project does not list.`,
      );
    }
  }

  const projectIds = new Set<string>();
  data.concepts.forEach((c, i) => {
    if (projectIds.has(c.id)) add('error', `concepts.${i}.id`, `Duplicate id ${c.id}.`);
    projectIds.add(c.id);
  });
  data.concepts.forEach((c, i) => {
    c.buildsOn.forEach((b, j) => {
      if (!shared.has(b) && !projectIds.has(b)) add('error', `concepts.${i}.buildsOn.${j}`, `Unknown concept ${b}.`);
    });
  });

  const edges = new Map<string, string[]>();
  for (const c of data.concepts) edges.set(c.id, c.buildsOn);
  for (const cycle of findCycles(edges)) add('error', undefined, `buildsOn cycle: ${cycle.join(' → ')}.`);

  if (data.validated.by === null) {
    add('warning', 'validated', 'Not validated yet. A backend developer on the project validates it through a PR.');
  }
  return issues;
}
