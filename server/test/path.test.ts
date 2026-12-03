// The learning path model: stage rules, the gate, pins, skips, moves and lesson gating.
import { describe, expect, it } from 'vitest';
import type { MergedConcept } from '../src/graph/model';
import type { PathFile } from '../src/graph/schema';
import type { EvidenceRecord } from '../src/model/evidence';
import { EMPTY_PERSONAL_PATH, learningPath, type PersonalPath, stagesOf } from '../src/model/path';

const concept = (id: string, extra: Partial<MergedConcept> = {}): MergedConcept => {
  const [first = '', second = ''] = id.split('.');
  const project = first === 'project';
  return {
    id,
    name: id,
    subject: project ? null : first,
    topic: project ? null : second,
    area: project ? second : null,
    summary: 'S',
    prerequisites: [],
    can: [],
    resources: [],
    stacks: ['any'],
    stackNotes: [],
    pointers: [],
    domain: false,
    priority: null,
    layer: project ? 'project' : 'generic',
    source: 'f',
    draft: true,
    ...extra,
  };
};

const CONCEPTS = [
  concept('architecture.web.request'),
  concept('api.http.status', { priority: 'required' }),
  concept('api.design.useful', { priority: 'useful' }),
  concept('data.tx.basics', { priority: 'required' }),
  concept('data.tx.iso', { priority: 'optional', prerequisites: ['data.tx.basics'] }),
  concept('data.unlisted.thing', { prerequisites: ['data.tx.basics'] }),
  concept('project.overview.request-flow', { priority: 'required' }),
  concept('project.orders.outbox', { priority: 'required', prerequisites: ['data.tx.basics', 'data.tx.iso'] }),
  concept('project.orders.states', { priority: 'required' }),
  concept('project.billing.invoices', { priority: 'required', prerequisites: ['api.http.status'] }),
];

const SHIPPED: PathFile = {
  status: 'draft',
  validated: { by: null, date: null },
  stages: [
    { id: 'orientation', name: 'Orientation', summary: 'S', concepts: ['architecture.web.request'] },
    { id: 'foundations', name: 'Foundations', summary: 'S', concepts: ['api.http.status', 'api.design.useful'] },
    { id: 'core', name: 'Core', summary: 'S', concepts: ['data.tx.basics'] },
    { id: 'advanced', name: 'Advanced', summary: 'S', concepts: ['data.tx.iso'] },
  ],
};

let n = 0;
const evidence = (conceptId: string, extra: Partial<EvidenceRecord> = {}): EvidenceRecord =>
  ({
    id: `e${n++}`,
    at: '2026-12-01T10:00:00.000Z',
    day: '2026-12-01',
    conceptId,
    source: 'answer',
    level: 2,
    outcome: 'correct',
    context: 'onboarding',
    ...extra,
  }) as EvidenceRecord;

const path = (records: EvidenceRecord[] = [], personal: PersonalPath = EMPTY_PERSONAL_PATH, projectPath = {}) =>
  learningPath({
    concepts: CONCEPTS,
    discovered: [{ id: 'discovered.binding-redirects', name: 'Binding redirects' }],
    records,
    shipped: SHIPPED,
    projectPath,
    personal,
    focusAreas: ['orders'],
  });

const ORIENTATION_PASSED = [
  evidence('architecture.web.request', { context: 'learning_session', outcome: 'dont_know' }),
  evidence('project.overview.request-flow', { context: 'learning_session', outcome: 'partial' }),
];
const FOUNDATIONS_PASSED = [...ORIENTATION_PASSED, evidence('api.http.status'), evidence('project.orders.states')];

describe('stagesOf', () => {
  const stages = (projectPath = {}, personal = EMPTY_PERSONAL_PATH) =>
    stagesOf({ concepts: CONCEPTS, shipped: SHIPPED, projectPath, personal, discovered: ['discovered.x'] });

  it('places listed, overview, project, unlisted and discovered concepts by the rules', () => {
    expect(Object.fromEntries(stages())).toEqual({
      'architecture.web.request': 'orientation',
      'api.http.status': 'foundations',
      'api.design.useful': 'foundations',
      'data.tx.basics': 'core',
      'data.tx.iso': 'advanced',
      'data.unlisted.thing': 'core',
      'project.overview.request-flow': 'orientation',
      'project.orders.outbox': 'advanced',
      'project.orders.states': 'foundations',
      'project.billing.invoices': 'foundations',
      'discovered.x': 'core',
    });
  });

  it("applies the project path by concept and by area, and the learner's moves over it", () => {
    const project = { 'area:orders': 'core', 'data.tx.iso': 'core' } as const;
    const s = stages(project, { ...EMPTY_PERSONAL_PATH, moves: { 'project.orders.states': 'foundations' } });
    expect([s.get('project.orders.outbox'), s.get('project.orders.states'), s.get('data.tx.iso')]).toEqual([
      'core',
      'foundations',
      'core',
    ]);
  });
});

describe('the gate', () => {
  it('starts at orientation and offers its gate concepts next', () => {
    const p = path();
    expect(p.current).toBe('orientation');
    expect(p.next.map((c) => c.id)).toEqual(['architecture.web.request', 'project.overview.request-flow']);
    expect(p.concept('api.http.status')).toMatchObject({ status: 'locked', waitsFor: 'orientation' });
  });

  it('stays closed after onboarding gaps alone: "I don\'t know" and "never heard of it"', () => {
    const p = path([
      evidence('architecture.web.request', { outcome: 'dont_know' }),
      evidence('project.overview.request-flow', { source: 'self_rating', outcome: 'dont_know', level: undefined }),
    ]);
    expect(p.current).toBe('orientation');
  });

  it('opens a stage once its gate concepts were taught, known or skipped', () => {
    expect(path(ORIENTATION_PASSED).current).toBe('foundations');
    const skipped = path([], {
      ...EMPTY_PERSONAL_PATH,
      skips: ['architecture.web.request', 'project.overview.request-flow'],
    });
    expect(skipped.current).toBe('foundations');
    expect(skipped.concept('architecture.web.request')?.status).toBe('skipped');
  });

  it('is not blocked by useful concepts or by project areas outside the focus', () => {
    const p = path(FOUNDATIONS_PASSED);
    expect(p.current).toBe('core');
    expect(p.concept('api.design.useful')).toMatchObject({ gate: false, status: 'open' });
    expect(p.concept('project.billing.invoices')).toMatchObject({ gate: false });
    const foundations = p.stages.find((s) => s.id === 'foundations');
    expect([foundations?.gatePassed, foundations?.gateTotal]).toEqual([2, 2]);
  });
});

describe('lessons and pins', () => {
  it('opens lessons from work after orientation; an advanced one waits for core', () => {
    expect(path().lessonOpen(['data.tx.basics'])).toEqual({ open: false, waitsFor: 'orientation' });
    const p = path(ORIENTATION_PASSED);
    expect(p.lessonOpen(['data.tx.basics'])).toEqual({ open: true, waitsFor: null });
    expect(p.lessonOpen(['discovered.binding-redirects'])).toEqual({ open: true, waitsFor: null });
    expect(p.lessonOpen(['project.orders.outbox', 'data.tx.basics'])).toEqual({ open: false, waitsFor: 'core' });
  });

  it('puts pins first, past the gate, until they are taught', () => {
    const personal = { ...EMPTY_PERSONAL_PATH, pins: ['data.tx.iso'] };
    expect(path([], personal).next.map((c) => c.id)[0]).toBe('data.tx.iso');
    expect(path([], personal).concept('data.tx.iso')).toMatchObject({ pinned: true, status: 'locked' });
    const taught = [evidence('data.tx.iso', { context: 'learning_session' })];
    expect(path(taught, personal).next.map((c) => c.id)).not.toContain('data.tx.iso');
  });

  it('lists every concept once, by stage, with discovered concepts', () => {
    const p = path();
    expect(p.stages.map((s) => s.concepts.length)).toEqual([2, 4, 3, 2]);
    expect(p.concept('discovered.binding-redirects')).toMatchObject({ stage: 'core', layer: 'discovered' });
  });
});
