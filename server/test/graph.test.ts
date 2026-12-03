import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkPath, checkProject, checkShared } from '../src/graph/check';
import { loadSharedLayers, parseProjectFiles, parseYaml } from '../src/graph/load';
import { mergeGraph } from '../src/graph/merge';
import type { Issue, ProjectLayer, SharedLayer } from '../src/graph/model';
import { GraphFile, PathFile } from '../src/graph/schema';

const header = 'status: draft\nvalidated: { by: null, date: null }\n';

function shared(kind: SharedLayer['kind'], file: string, body: string, stack?: string): SharedLayer {
  const parsed = parseYaml(header + body, file, GraphFile);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return { kind, file, stack, data: parsed.data };
}

/** Project graph files: the root body, plus area id -> the YAML lines of its concepts list. */
function projectFiles(body: string, areas: Record<string, string> = {}): Map<string, string> {
  const list = Object.keys(areas)
    .map((id) => `  - { id: ${id}, name: ${id}, summary: S }\n`)
    .join('');
  const root = `project: shop\nvalidated: { by: null, date: null }\n${body}${list ? `areas:\n${list}` : ''}`;
  const files = new Map([['.learning/project-graph.yaml', root]]);
  for (const [id, concepts] of Object.entries(areas)) {
    const items = concepts ? `\n${concepts}` : ' []\n';
    files.set(`.learning/areas/${id}.yaml`, `area: ${id}\nvalidated: { by: null, date: null }\nconcepts:${items}`);
  }
  return files;
}

function project(body: string, areas: Record<string, string> = {}): ProjectLayer {
  const parsed = parseProjectFiles(projectFiles(body, areas));
  if (!parsed.ok || parsed.issues.length > 0) throw new Error(JSON.stringify(parsed.issues));
  return parsed.data;
}

const concept = (id: string, extra = '') => {
  const [subject, topic] = id.split('.');
  const stacks = subject === 'node' ? '[node]' : '[any]';
  return `  - { id: ${id}, name: N, subject: ${subject}, topic: ${topic}, summary: S, can: [{ explain: x }], stacks: ${stacks}${extra} }\n`;
};

const generic = shared(
  'generic',
  'generic/data.yaml',
  `concepts:\n${concept('data.tx.basics')}${concept('data.tx.isolation', ', prerequisites: [data.tx.basics]')}`,
);
const node = shared(
  'stack',
  'stacks/node/runtime.yaml',
  `concepts:\n${concept('node.loop.blocking')}extends:\n  - { id: data.tx.basics, can: [{ predict: y }], resources: ['https://node-postgres.com/'], notes: Use one client }\n`,
  'node',
);

const messages = (issues: Issue[]) => issues.map((i) => i.message).join('\n');

describe('schema', () => {
  const parse = (body: string) => parseYaml(header + body, 'f.yaml', GraphFile);

  it('accepts a valid file and fills defaults', () => {
    const result = parse(`concepts:\n${concept('data.tx.basics')}`);
    expect(result.ok && result.data.concepts[0]?.prerequisites).toEqual([]);
    expect(result.ok && result.data.extends).toEqual([]);
  });

  it.each([
    ['a malformed id', concept('Data.tx.basics')],
    ['a can item with two verbs', concept('data.tx.a').replace('{ explain: x }', '{ explain: x, predict: y }')],
    ['an http resource', concept('data.tx.a', ", resources: ['http://example.com']")],
    ['a roadmap.sh resource', concept('data.tx.a', ", resources: ['https://roadmap.sh/backend']")],
    ['an unknown key', concept('data.tx.a', ', level: 2')],
  ])('rejects %s', (_name, line) => {
    const result = parse(`concepts:\n${line}`);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.at).toMatch(/^concepts\.0\b/);
  });

  it('reports YAML syntax errors with a line number', () => {
    const result = parse('concepts: [\n  { id: a\n');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.at).toMatch(/^line \d+$/);
  });

  it('rejects a project graph pointer outside the repo', () => {
    const result = parseProjectFiles(
      projectFiles('stacks: [node]\n', {
        orders: '  - { id: project.orders.x, name: X, summary: S, pointers: [../secret] }\n',
      }),
    );
    expect(result.ok && result.issues.map((i) => i.at)).toEqual(['concepts.0.pointers.0']);
  });

  it('explains the old single-file format', () => {
    const result = parseProjectFiles(projectFiles('stacks: [node]\nconcepts: []\n'));
    expect(result.ok).toBe(false);
    expect(messages(result.issues)).toMatch(/Project concepts now live in \.learning\/areas/);
  });
});

describe('parseProjectFiles', () => {
  it('reads the root and the listed area files', () => {
    const result = parseProjectFiles(projectFiles('stacks: [node]\n', { orders: '', billing: '' }));
    expect(result.ok && result.data.areas.map((a) => [a.id, a.file])).toEqual([
      ['orders', '.learning/areas/orders.yaml'],
      ['billing', '.learning/areas/billing.yaml'],
    ]);
  });

  it('reports a missing root, a missing area file, an area name mismatch and an unlisted file', () => {
    expect(parseProjectFiles(new Map()).ok).toBe(false);
    const files = projectFiles('stacks: [node]\n', { orders: '', billing: '' });
    files.delete('.learning/areas/billing.yaml');
    files.set('.learning/areas/orders.yaml', 'area: shipping\nvalidated: { by: null, date: null }\n');
    files.set('.learning/areas/old.yaml', 'area: old\nvalidated: { by: null, date: null }\n');
    const result = parseProjectFiles(files);
    expect(result.ok).toBe(true);
    expect(result.issues.map((i) => `${i.severity} ${i.file} ${i.message}`)).toEqual([
      "error .learning/areas/orders.yaml Expected area: orders, the id in the root's area list.",
      'error .learning/project-graph.yaml No area file .learning/areas/billing.yaml.',
      'warning .learning/areas/old.yaml Not in the area list of project-graph.yaml, so it is ignored.',
    ]);
  });
});

describe('checkShared', () => {
  it('passes a consistent graph', () => {
    expect(checkShared([generic, node])).toEqual([]);
  });

  it.each([
    [
      'a duplicate id',
      [generic, shared('generic', 'generic/b.yaml', `concepts:\n${concept('data.tx.basics')}`)],
      /Duplicate id data\.tx\.basics/,
    ],
    [
      'a missing prerequisite',
      [shared('generic', 'generic/a.yaml', `concepts:\n${concept('data.tx.a', ', prerequisites: [data.tx.missing]')}`)],
      /Unknown prerequisite data\.tx\.missing/,
    ],
    [
      'a prerequisite cycle',
      [
        shared(
          'generic',
          'generic/a.yaml',
          `concepts:\n${concept('data.tx.a', ', prerequisites: [data.tx.b]')}${concept('data.tx.b', ', prerequisites: [data.tx.a]')}`,
        ),
      ],
      /cycle: data\.tx\.a → data\.tx\.b → data\.tx\.a/,
    ],
    [
      'an id that does not match area and topic',
      [
        shared(
          'generic',
          'generic/a.yaml',
          concept('data.tx.a').replace('topic: tx', 'topic: other').replace(/^/, 'concepts:\n'),
        ),
      ],
      /must start with its subject and topic/,
    ],
    [
      'a generic concept limited to one stack',
      [shared('generic', 'generic/a.yaml', `concepts:\n${concept('data.tx.a').replace('[any]', '[node]')}`)],
      /stacks: \[any\]/,
    ],
    [
      'a stack concept outside its stack subject',
      [shared('stack', 'stacks/node/a.yaml', `concepts:\n${concept('data.tx.a').replace('[any]', '[node]')}`, 'node')],
      /uses node as its subject/,
    ],
    [
      'an extension of a missing concept',
      [generic, shared('stack', 'stacks/node/a.yaml', 'extends:\n  - { id: data.tx.missing }\n', 'node')],
      /data\.tx\.missing is not a generic concept/,
    ],
    [
      'an extension in the generic layer',
      [generic, shared('generic', 'generic/b.yaml', 'extends:\n  - { id: data.tx.basics }\n')],
      /Only stack layers can extend/,
    ],
    [
      'a generic concept that depends on a stack concept',
      [
        node,
        shared(
          'generic',
          'generic/a.yaml',
          `concepts:\n${concept('data.tx.a', ', prerequisites: [node.loop.blocking]')}`,
        ),
      ],
      /belongs to the node layer/,
    ],
  ])('reports %s', (_name, layers, expected) => {
    expect(messages(checkShared(layers as SharedLayer[]))).toMatch(expected);
  });
});

describe('checkProject', () => {
  it('only warns that each file of a clean project graph is not validated', () => {
    const issues = checkProject(
      [generic, node],
      project('stacks: [node]\npriorities: { data.tx.basics: required }\n', { shop: '' }),
    );
    expect(issues.map((i) => [i.severity, i.file, i.at])).toEqual([
      ['warning', '.learning/project-graph.yaml', 'validated'],
      ['warning', '.learning/areas/shop.yaml', 'validated'],
    ]);
  });

  it.each([
    [
      'an unknown priority key',
      'stacks: [node]\npriorities: { data.tx.nope: required }\n',
      {},
      'error',
      /Unknown concept data\.tx\.nope/,
    ],
    [
      'an unknown buildsOn id',
      'stacks: [node]\n',
      { shop: '  - { id: project.shop.a, name: A, summary: S, buildsOn: [data.tx.nope] }\n' },
      'error',
      /Unknown concept data\.tx\.nope/,
    ],
    [
      'a buildsOn cycle',
      'stacks: [node]\n',
      {
        shop: '  - { id: project.shop.a, name: A, summary: S, buildsOn: [project.billing.b] }\n',
        billing: '  - { id: project.billing.b, name: B, summary: S, buildsOn: [project.shop.a] }\n',
      },
      'error',
      /buildsOn cycle/,
    ],
    [
      'a concept id from another area',
      'stacks: [node]\n',
      { shop: '  - { id: project.billing.a, name: A, summary: S }\n' },
      'error',
      /project\.billing\.a must start with project\.shop\./,
    ],
    [
      'a duplicate id across areas',
      'stacks: [node]\n',
      {
        shop: '  - { id: project.shop.a, name: A, summary: S }\n',
        billing: '  - { id: project.shop.a, name: A, summary: S }\n',
      },
      'error',
      /Duplicate id project\.shop\.a/,
    ],
    [
      'a duplicate area id',
      'stacks: [node]\nareas:\n  - { id: shop, name: S, summary: S }\n  - { id: shop, name: S, summary: S }\n',
      {},
      'error',
      /Duplicate area shop/,
    ],
    ['a stack without a layer', 'stacks: [dotnet]\n', {}, 'warning', /no dotnet stack layer/],
    [
      'a priority from an unlisted stack',
      'stacks: [python]\npriorities: { node.loop.blocking: useful }\n',
      {},
      'warning',
      /node stack, which this project does not list/,
    ],
  ])('reports %s', (_name, body, areas, severity, expected) => {
    const files = projectFiles(body, areas as Record<string, string>);
    if (/Duplicate area/.test(String(expected)))
      files.set('.learning/areas/shop.yaml', 'area: shop\nvalidated: { by: null, date: null }\n');
    const parsed = parseProjectFiles(files);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const issues = checkProject([generic, node], parsed.data).filter((i) => i.severity === severity);
    expect(messages(issues)).toMatch(expected);
  });
});

describe('mergeGraph', () => {
  const ids = (layers: SharedLayer[], input: Omit<Parameters<typeof mergeGraph>[0], 'layers'> = {}) =>
    mergeGraph({ layers, ...input }).concepts.map((c) => c.id);

  it('applies a stack extension: appends can and resources, keeps notes per stack', () => {
    const basics = mergeGraph({ layers: [generic, node] }).concepts.find((c) => c.id === 'data.tx.basics');
    expect(basics?.can).toEqual([
      { verb: 'explain', text: 'x' },
      { verb: 'predict', text: 'y', stack: 'node' },
    ]);
    expect(basics?.resources).toEqual(['https://node-postgres.com/']);
    expect(basics?.stackNotes).toEqual([{ stack: 'node', notes: 'Use one client' }]);
    expect(basics?.draft).toBe(true);
  });

  it('chooses stacks from the argument, then the project graph, then all layers', () => {
    const python = project('stacks: [python]\n');
    expect(mergeGraph({ layers: [generic, node] }).stacksFrom).toBe('all-layers');
    expect(ids([generic, node])).toContain('node.loop.blocking');
    expect(mergeGraph({ layers: [generic, node], project: python }).stacksFrom).toBe('project-graph');
    expect(ids([generic, node], { project: python })).not.toContain('node.loop.blocking');
    expect(mergeGraph({ layers: [generic, node], project: python, stacks: ['node'] }).stacksFrom).toBe('argument');
    expect(ids([generic, node], { project: python, stacks: ['node'] })).toContain('node.loop.blocking');
  });

  it('skips extensions of a stack that does not apply', () => {
    const basics = mergeGraph({ layers: [generic, node], stacks: [] }).concepts.find((c) => c.id === 'data.tx.basics');
    expect(basics?.can).toHaveLength(1);
  });

  it('sets priorities and adds project concepts with default priorities', () => {
    const merged = mergeGraph({
      layers: [generic, node],
      project: project('stacks: [node]\npriorities: { data.tx.isolation: useful }\n', {
        orders:
          '  - { id: project.orders.outbox, name: O, summary: S, buildsOn: [data.tx.basics], pointers: [src/outbox/] }\n' +
          '  - { id: project.orders.states, name: St, summary: S, domain: true }\n' +
          '  - { id: project.orders.override, name: Ov, summary: S, domain: true, priority: useful }\n',
      }),
    });
    const get = (id: string) => merged.concepts.find((c) => c.id === id);
    expect(get('data.tx.isolation')?.priority).toBe('useful');
    expect(get('data.tx.basics')?.priority).toBeNull();
    expect(get('project.orders.outbox')).toMatchObject({
      priority: 'required',
      layer: 'project',
      subject: null,
      topic: null,
      area: 'orders',
      source: '.learning/areas/orders.yaml',
      draft: true,
    });
    expect(get('project.orders.outbox')?.prerequisites).toEqual(['data.tx.basics']);
    expect(get('project.orders.states')?.priority).toBe('optional');
    expect(get('project.orders.override')?.priority).toBe('useful');
  });
});

describe('loadSharedLayers', () => {
  it('reads generic and stack folders and reports bad files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graphs-'));
    try {
      fs.mkdirSync(path.join(dir, 'generic'));
      fs.mkdirSync(path.join(dir, 'stacks/node'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'generic/data.yaml'), `${header}concepts:\n${concept('data.tx.basics')}`);
      fs.writeFileSync(path.join(dir, 'generic/bad.yaml'), `${header}concepts: 3\n`);
      fs.writeFileSync(
        path.join(dir, 'stacks/node/runtime.yaml'),
        `${header}concepts:\n${concept('node.loop.blocking')}`,
      );
      fs.writeFileSync(path.join(dir, 'generic/notes.txt'), 'ignored');
      const { layers, issues } = loadSharedLayers(dir);
      expect(layers.map((l) => [l.kind, l.stack, l.file])).toEqual([
        ['generic', undefined, 'generic/data.yaml'],
        ['stack', 'node', 'stacks/node/runtime.yaml'],
      ]);
      expect(issues).toEqual([expect.objectContaining({ file: 'generic/bad.yaml', at: 'concepts' })]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports a missing graphs folder', () => {
    expect(loadSharedLayers(path.join(os.tmpdir(), 'no-such-graphs-dir')).issues[0]?.message).toMatch(
      /No graph folder/,
    );
  });
});

describe('learning path', () => {
  const pathFile = (stages: Record<string, string[]>) => {
    const body = Object.entries(stages)
      .map(([id, concepts]) => `  - { id: ${id}, name: ${id}, summary: S, concepts: [${concepts.join(', ')}] }\n`)
      .join('');
    const parsed = parseYaml(`${header}stages:\n${body}`, 'path.yaml', PathFile);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    return parsed.data;
  };
  const four = (o: string[], f: string[] = [], c: string[] = [], a: string[] = []) =>
    pathFile({ orientation: o, foundations: f, core: c, advanced: a });

  it('accepts the 4 stages with known concepts, each once, after its prerequisites', () => {
    expect(checkPath([generic, node], four(['data.tx.basics'], ['data.tx.isolation']))).toEqual([]);
  });

  it('reports unknown and repeated concepts, a wrong stage order, and a concept before its prerequisite', () => {
    const wrongOrder = pathFile({ foundations: [], orientation: [], core: [], advanced: [] });
    expect(messages(checkPath([generic], wrongOrder))).toMatch(/Expected the stages orientation, foundations/);
    const bad = four(['data.tx.isolation', 'data.tx.unknown'], ['data.tx.isolation'], ['data.tx.basics']);
    expect(messages(checkPath([generic], bad)).split('\n')).toEqual([
      'Unknown concept data.tx.unknown.',
      'data.tx.isolation is already in an earlier stage.',
      'data.tx.isolation comes before its prerequisite data.tx.basics. Move one of them.',
    ]);
  });

  it('checks the keys of a project path: known concepts and areas', () => {
    const shop = project(
      'stacks: [node]\npath:\n  area:orders: core\n  area:gone: core\n  data.tx.basics: foundations\n  project.orders.nope: advanced\n',
      { orders: '' },
    );
    const errors = checkProject([generic, node], shop).filter((i) => i.severity === 'error');
    expect(errors.map((i) => i.message)).toEqual(['Unknown area gone.', 'Unknown concept project.orders.nope.']);
  });

  it('rejects a path key that is neither a concept nor an area, and an unknown stage', () => {
    const parsed = parseProjectFiles(projectFiles('stacks: [node]\npath:\n  Orders: core\n  data.tx.basics: later\n'));
    expect(parsed.ok).toBe(false);
  });
});
