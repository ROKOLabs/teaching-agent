// The onboarding plan: scope, rank, order, parts, the done rule and progress.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadProjectGraph, loadSharedLayers } from '../src/graph/load';
import { mergeGraph } from '../src/graph/merge';
import type { MergedConcept } from '../src/graph/model';
import type { Priority, StageId } from '../src/graph/schema';
import type { EvidenceRecord } from '../src/model/evidence';
import { checkedIds, onboardingPlan, onboardingScope, requiredSize } from '../src/model/onboarding';
import { graphsDir } from './project-fixture';

function concept(id: string, priority: Priority | null, prerequisites: string[] = [], domain = false): MergedConcept {
  const project = id.startsWith('project.');
  const [first = '', second = ''] = id.split('.');
  return {
    id,
    name: id,
    subject: project ? null : first,
    topic: project ? null : second,
    area: project ? second : null,
    summary: '',
    prerequisites,
    can: [],
    resources: [],
    stacks: [],
    stackNotes: [],
    pointers: [],
    domain,
    priority,
    layer: project ? 'project' : 'generic',
    source: 'x.yaml',
    draft: true,
  };
}

let seq = 0;
function record(
  conceptId: string,
  source: EvidenceRecord['source'],
  outcome: EvidenceRecord['outcome'],
): EvidenceRecord {
  seq++;
  return {
    id: `r${seq}`,
    at: `2026-11-02T10:00:${String(seq % 60).padStart(2, '0')}.000Z`,
    day: '2026-11-02',
    conceptId,
    source,
    level: source === 'answer' ? 2 : undefined,
    outcome,
    context: 'onboarding',
  };
}

const ids = (parts: { concepts: { id: string }[] }[]) => parts.map((p) => p.concepts.map((c) => c.id));

describe('onboardingScope', () => {
  const graph = [
    concept('data.tx.basics', 'required'),
    concept('data.tx.isolation', null, ['data.tx.basics']),
    concept('data.idx.basics', 'useful'),
    concept('project.orders.outbox', 'required', ['data.tx.isolation', 'project.billing.ledger']),
    concept('project.orders.states', 'optional', [], true),
    concept('project.billing.ledger', 'required'),
    concept('project.billing.invoice', 'required'),
  ];

  it('seeds generic concepts with a priority and the project concepts of the focus', () => {
    const scope = onboardingScope(graph, ['orders']);
    expect(scope.get('data.tx.basics')).toEqual({ rank: 0, neededBy: null });
    expect(scope.get('data.idx.basics')?.rank).toBe(1);
    expect(scope.get('project.orders.states')?.rank).toBe(2.5);
    expect(scope.has('project.billing.invoice')).toBe(false);
  });

  it('pulls in a generic prerequisite without priority at the rank of the concept that needs it', () => {
    expect(onboardingScope(graph, ['orders']).get('data.tx.isolation')).toEqual({
      rank: 0,
      neededBy: 'project.orders.outbox',
    });
  });

  it('pulls a project prerequisite from another area in as extra', () => {
    expect(onboardingScope(graph, ['orders']).get('project.billing.ledger')).toEqual({
      rank: 1,
      neededBy: 'project.orders.outbox',
    });
    expect(onboardingScope(graph, ['orders', 'billing']).get('project.billing.ledger')).toEqual({
      rank: 0,
      neededBy: null,
    });
  });

  it('counts required concepts for a focus', () => {
    expect(requiredSize(graph, [])).toBe(1);
    expect(requiredSize(graph, ['orders'])).toBe(3);
    expect(requiredSize(graph, ['billing'])).toBe(3);
  });
});

describe('checkedIds', () => {
  it('counts answers and gaps as checked, and keeps "I know this" open', () => {
    const checked = checkedIds([
      record('a', 'answer', 'wrong'),
      record('b', 'self_rating', 'correct'),
      record('c', 'self_rating', 'partial'),
      record('d', 'self_rating', 'dont_know'),
      record('e', 'applied', 'correct'),
    ]);
    expect([...checked].sort()).toEqual(['a', 'd', 'e']);
  });

  it('keeps a concept with only a weak sign from work open', () => {
    expect([...checkedIds([record('f', 'applied', 'wrong')])]).toEqual([]);
  });
});

describe('onboardingPlan', () => {
  it('orders by rank, puts prerequisites first and domain last, and splits required from extra', () => {
    const graph = [
      concept('api.http.status', 'useful'),
      concept('api.http.idempotency', 'required', ['data.tx.basics']),
      concept('data.tx.basics', 'optional'),
      concept('project.orders.states', 'required', [], true),
      concept('project.orders.outbox', 'required'),
    ];
    const plan = onboardingPlan({ concepts: graph, records: [], focusAreas: ['orders'] });
    expect(ids(plan.required)).toEqual([
      ['data.tx.basics', 'api.http.idempotency', 'project.orders.outbox', 'project.orders.states'],
    ]);
    expect(ids(plan.extra)).toEqual([['api.http.status']]);
  });

  it('cuts parts of up to 5 at subject changes, and splits a short last part evenly with the previous one', () => {
    const a = ['1', '2', '3', '4'].map((n) => concept(`data.a.c${n}`, 'required'));
    const b = ['1', '2', '3', '4', '5', '6'].map((n) => concept(`api.b.c${n}`, 'required'));
    const plan = onboardingPlan({ concepts: [...a, ...b], records: [], focusAreas: [] });
    expect(ids(plan.required)).toEqual([
      ['data.a.c1', 'data.a.c2', 'data.a.c3', 'data.a.c4'],
      ['api.b.c1', 'api.b.c2', 'api.b.c3'],
      ['api.b.c4', 'api.b.c5', 'api.b.c6'],
    ]);
  });

  it('joins a last part of 1-2 concepts into the previous one when it fits', () => {
    const a = ['1', '2', '3', '4'].map((n) => concept(`data.a.c${n}`, 'required'));
    const plan = onboardingPlan({ concepts: [...a, concept('api.b.c1', 'required')], records: [], focusAreas: [] });
    expect(ids(plan.required)).toEqual([['data.a.c1', 'data.a.c2', 'data.a.c3', 'data.a.c4', 'api.b.c1']]);
  });

  it('drops checked concepts and moves "part N of M"', () => {
    const graph = ['1', '2', '3', '4', '5', '6', '7', '8'].map((n) => concept(`data.a.c${n}`, 'required'));
    const fresh = onboardingPlan({ concepts: graph, records: [], focusAreas: [] });
    expect(fresh.progress).toEqual({
      requiredTotal: 8,
      requiredChecked: 0,
      requiredPartsLeft: 2,
      extraPartsLeft: 0,
      partNumber: 1,
      partsOf: 2,
    });
    const records = ['1', '2', '3', '4', '5'].map((n) => record(`data.a.c${n}`, 'answer', 'correct'));
    const later = onboardingPlan({ concepts: graph, records, focusAreas: [] });
    expect(ids(later.required)).toEqual([['data.a.c6', 'data.a.c7', 'data.a.c8']]);
    expect(later.progress).toMatchObject({ requiredChecked: 5, requiredPartsLeft: 1, partNumber: 2, partsOf: 2 });
    const done = onboardingPlan({
      concepts: graph,
      records: [...records, ...['6', '7', '8'].map((n) => record(`data.a.c${n}`, 'self_rating', 'dont_know'))],
      focusAreas: [],
    });
    expect(done.required).toEqual([]);
    expect(done.progress).toMatchObject({ requiredChecked: 8, requiredPartsLeft: 0, partNumber: 2, partsOf: 2 });
  });

  it('keeps "I know this" concepts in the plan', () => {
    const graph = [concept('data.a.c1', 'required')];
    const plan = onboardingPlan({
      concepts: graph,
      records: [record('data.a.c1', 'self_rating', 'correct')],
      focusAreas: [],
    });
    expect(ids(plan.required)).toEqual([['data.a.c1']]);
  });

  it('survives a prerequisite cycle', () => {
    const graph = [concept('data.a.x', 'required', ['data.a.y']), concept('data.a.y', 'required', ['data.a.x'])];
    expect(ids(onboardingPlan({ concepts: graph, records: [], focusAreas: [] }).required)).toEqual([
      ['data.a.x', 'data.a.y'],
    ]);
  });
});

describe('the payments-api fixture', () => {
  const fixture = path.resolve(import.meta.dirname, '../../fixtures/payments-api');
  const project = loadProjectGraph(fixture);
  if (!project.exists || !project.ok) throw new Error('fixture graph does not load');
  const { concepts } = mergeGraph({ layers: loadSharedLayers(graphsDir).layers, project: project.data });
  const plan = onboardingPlan({ concepts, records: [], focusAreas: ['settlement'] });
  const all = (parts: typeof plan.required) => parts.flatMap((p) => p.concepts);

  it('pulls the prerequisites of a required generic concept into the required part', () => {
    expect(all(plan.required).find((c) => c.id === 'dotnet.di.service-lifetimes')?.neededBy).toBe(
      'dotnet.hosting.background-services',
    );
    const order = all(plan.required).map((c) => c.id);
    expect(order.indexOf('dotnet.di.service-lifetimes')).toBeLessThan(
      order.indexOf('dotnet.hosting.background-services'),
    );
  });

  it('puts a prerequisite from another area into extra', () => {
    const states = all(plan.extra).find((c) => c.id === 'project.payments.payment-states');
    expect(states?.neededBy).toBe('project.settlement.batch-worker');
    expect(all(plan.required).some((c) => c.layer === 'project')).toBe(false);
  });

  it('has parts of at most 5 concepts', () => {
    for (const part of [...plan.required, ...plan.extra]) expect(part.concepts.length).toBeLessThanOrEqual(5);
  });
});

describe('onboarding in path order', () => {
  const mk = (id: string, extra: Partial<MergedConcept> = {}): MergedConcept => ({
    id,
    name: id,
    subject: id.startsWith('project.') ? null : (id.split('.')[0] ?? null),
    topic: id.startsWith('project.') ? null : (id.split('.')[1] ?? null),
    area: id.startsWith('project.') ? (id.split('.')[1] ?? null) : null,
    summary: 'S',
    prerequisites: [],
    can: [],
    resources: [],
    stacks: ['any'],
    stackNotes: [],
    pointers: [],
    domain: false,
    priority: 'required',
    layer: 'generic',
    source: 'f',
    draft: true,
    ...extra,
  });
  const concepts = [
    mk('api.http.status'),
    mk('data.tx.basics'),
    mk('data.tx.more'),
    mk('architecture.web.request', { priority: null }),
    mk('architecture.app.layers', { priority: null }),
    mk('architecture.data.state', { priority: null }),
  ];
  const stages: Record<string, StageId> = {
    'architecture.web.request': 'orientation',
    'architecture.app.layers': 'orientation',
    'architecture.data.state': 'orientation',
    'api.http.status': 'foundations',
    'data.tx.basics': 'core',
    'data.tx.more': 'core',
  };
  const pathOf = (skips: string[] = []) => ({
    stageOf: (id: string) => stages[id],
    alwaysRequired: new Set(['architecture.web.request', 'architecture.app.layers', 'architecture.data.state']),
    skips: new Set(skips),
  });

  it('starts with orientation even without priorities, and starts a new part at a stage change', () => {
    const plan = onboardingPlan({ concepts, records: [], focusAreas: [], path: pathOf() });
    expect(plan.required.map((p) => p.concepts.map((c) => c.stage))).toEqual([
      ['orientation', 'orientation', 'orientation'],
      ['foundations', 'core', 'core'],
    ]);
  });

  it('leaves skipped concepts out of the scope', () => {
    const plan = onboardingPlan({ concepts, records: [], focusAreas: [], path: pathOf(['architecture.data.state']) });
    expect(plan.progress.requiredTotal).toBe(5);
  });
});
