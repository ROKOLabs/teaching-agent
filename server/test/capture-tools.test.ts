// work_concepts, moments_record and offer_decline against the C# fixture, in both protocol eras.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectDirOf } from '../src/home/data-home';
import { MOMENTS_DIR, OFFERS_FILE, readMoments } from '../src/home/work-store';
import { MODEL } from '../src/model/config';
import { offerDue } from '../src/model/offer';
import { conceptsForPaths, pathsOverlap } from '../src/model/work';
import { projectIdOf } from '../src/project/project-id';
import { CAPTURE_OFF } from '../src/tools/shared';
import { type Connected, connect, type Era, textOf } from './helpers';
import { FIXED_NOW, openPathFor, type TempProject, tempProject } from './project-fixture';

type Result = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };
const SESSION = '3f2a9c1b-0d4e-4c1a-9b7e-2f1d0c3b4a5e';
const DAY = 24 * 60 * 60 * 1000;

describe('offerDue', () => {
  it('is due for a concept that is not assessed, and held back 3 days after "not now"', () => {
    expect(offerDue('not-assessed', [], '2026-11-02')).toBe(true);
    expect(offerDue('introduced', [], '2026-11-02')).toBe(false);
    expect(offerDue('gap', [], '2026-11-02')).toBe(false);
    expect(offerDue('not-assessed', ['2026-11-02'], '2026-11-04')).toBe(false);
    expect(offerDue('not-assessed', ['2026-11-02'], '2026-11-05')).toBe(true);
  });
});

describe.each<Era>(['legacy', 'modern'])('capture tools (%s era)', (era) => {
  let project: TempProject;
  let conn: Connected;
  let now = new Date(FIXED_NOW);

  beforeAll(async () => {
    project = tempProject('payments-api');
    conn = await connect(era, { ...project.options, now: () => now });
  });
  afterAll(async () => {
    await conn.close();
    project.cleanup();
  });

  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await conn.client.callTool({ name, arguments: { projectRoot: project.repo, ...args } })) as Result;
  const okCall = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await call(name, args);
    expect(result.isError, textOf(result)).toBeFalsy();
    // biome-ignore lint/suspicious/noExplicitAny: tests read nested tool output freely
    return result.structuredContent as Record<string, any>;
  };
  const dir = () => projectDirOf(project.dataHome, projectIdOf(project.repo).id);
  const moment = {
    sessionId: SESSION,
    type: 'decision',
    summary: 'Kept the key insert in the payment transaction.',
    stable: true,
  };

  it('says capture is off in a project that is not enabled, and never enables it', async () => {
    expect(await okCall('work_concepts', { paths: ['src/Payments/PaymentService.cs'] })).toEqual({
      enabled: false,
      concepts: [],
      truncated: false,
      warnings: [],
    });
    for (const [name, args] of [
      ['moments_record', moment],
      ['offer_decline', { conceptId: 'project.payments.idempotency-keys', sessionId: SESSION }],
    ] as const) {
      const result = await call(name, args);
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(CAPTURE_OFF);
    }
    expect(fs.existsSync(path.join(project.dataHome, 'projects'))).toBe(false);
  });

  it('finds the concepts of a file through pointers, then what they build on', async () => {
    await okCall('project_enable');
    openPathFor(dir(), ['data.transactions.basics', 'api.http.idempotency', 'project.payments.idempotency-keys']);
    const result = await okCall('work_concepts', {
      paths: [path.join(project.repo, 'src', 'Payments', 'PaymentService.cs')],
    });
    expect(result.concepts.map((c: { id: string; via: string }) => [c.id, c.via])).toEqual([
      ['project.payments.idempotency-keys', 'src/Payments/PaymentService.cs'],
      ['api.http.idempotency', 'builds on project.payments.idempotency-keys'],
      ['data.transactions.basics', 'builds on project.payments.idempotency-keys'],
    ]);
    expect(result.concepts[0]).toMatchObject({ band: 'not-assessed', nextCheckLevel: 2, offerDue: true });
    expect(result.truncated).toBe(false);
  });

  it('matches a folder that contains a pointer, and nothing for unrelated paths', async () => {
    const folder = await okCall('work_concepts', { paths: ['src/Workers'] });
    expect(folder.concepts[0]).toMatchObject({ id: 'project.settlement.batch-worker' });
    expect((await okCall('work_concepts', { paths: ['README.md', 'src/Pay'] })).concepts).toEqual([]);
  });

  it('records a moment in the session file and warns about unknown concept ids', async () => {
    const result = await okCall('moments_record', {
      ...moment,
      conceptIds: ['project.payments.idempotency-keys', 'data.no-such'],
      codeRefs: ['src/Payments/PaymentService.cs:20'],
    });
    expect(result.warnings).toEqual(['Not in the graph, kept anyway: data.no-such.']);
    expect(readMoments(dir(), SESSION)).toEqual({
      moments: [
        {
          id: result.id,
          at: now.toISOString(),
          ...moment,
          conceptIds: ['project.payments.idempotency-keys', 'data.no-such'],
          codeRefs: ['src/Payments/PaymentService.cs:20'],
        },
      ],
      skipped: 0,
    });
    expect(fs.readdirSync(path.join(dir(), MOMENTS_DIR))).toEqual([`${SESSION}.jsonl`]);
  });

  it('rejects a session id that is not a safe file name', async () => {
    const result = await call('moments_record', { ...moment, sessionId: '../escape' });
    expect(result.isError).toBe(true);
    expect(fs.readdirSync(path.join(dir(), MOMENTS_DIR))).toEqual([`${SESSION}.jsonl`]);
  });

  it('holds an offer back 3 days after "not now", then offers it again', async () => {
    const id = 'data.transactions.basics';
    const offerOf = async () =>
      (await okCall('work_concepts', { paths: ['src/Payments/PaymentService.cs'] })).concepts.find(
        (c: { id: string }) => c.id === id,
      ).offerDue;
    expect(await okCall('offer_decline', { conceptId: id, sessionId: SESSION })).toEqual({
      conceptId: id,
      day: '2026-11-02',
      offerAgainOn: '2026-11-05',
    });
    expect(fs.existsSync(path.join(dir(), OFFERS_FILE))).toBe(true);
    expect(await offerOf()).toBe(false);
    expect((await okCall('graph_get_concept', { id })).personal.offerDue).toBe(false);
    now = new Date(Date.parse(FIXED_NOW) + 3 * DAY);
    expect(await offerOf()).toBe(true);
    now = new Date(FIXED_NOW);
  });

  it('stops offering after "I know this", and keeps offering after only a weak sign', async () => {
    const offers = async () =>
      Object.fromEntries(
        (await okCall('work_concepts', { paths: ['src/Payments/PaymentService.cs'] })).concepts.map(
          (c: { id: string; offerDue: boolean }) => [c.id, c.offerDue],
        ),
      );
    await okCall('evidence_record', {
      conceptId: 'api.http.idempotency',
      source: 'self_rating',
      outcome: 'correct',
      context: 'work',
    });
    await okCall('evidence_record', {
      conceptId: 'project.payments.idempotency-keys',
      source: 'applied',
      outcome: 'wrong',
      context: 'work',
      note: 'Expected a retry to create a second payment.',
    });
    expect(await offers()).toMatchObject({
      'api.http.idempotency': false,
      'project.payments.idempotency-keys': true,
    });
  });

  it('rejects an offer_decline for an unknown concept', async () => {
    const result = await call('offer_decline', { conceptId: 'data.transactions.basic', sessionId: SESSION });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(
      /^Unknown concept id data\.transactions\.basic\. Similar ids: .*data\.transactions\.basics,/,
    );
  });
});

describe('conceptsForPaths', () => {
  const project = (n: number) =>
    ({ id: `project.a.c${n}`, name: `c${n}`, layer: 'project', pointers: ['src/a/'], prerequisites: [] }) as never;

  it('compares paths by segments, with case only where the file system ignores it', () => {
    expect(pathsOverlap('src/Payments/', 'src\\Payments\\PaymentService.cs', false)).toBe(true);
    expect(pathsOverlap('./src/Payments', 'src', false)).toBe(true);
    expect(pathsOverlap('src/Payments', 'src/Pay', false)).toBe(false);
    expect(pathsOverlap('src/payments', 'src/Payments/x.cs', false)).toBe(false);
    expect(pathsOverlap('src/payments', 'src/Payments/x.cs', true)).toBe(true);
    expect(pathsOverlap('', 'src', true)).toBe(false);
  });

  it(`returns at most ${MODEL.workConceptsMax} concepts and says when it cut`, () => {
    const many = Array.from({ length: MODEL.workConceptsMax + 1 }, (_, i) => project(i));
    const result = conceptsForPaths(many, ['src/a/file.cs'], false);
    expect(result.concepts).toHaveLength(MODEL.workConceptsMax);
    expect(result.truncated).toBe(true);
  });
});

describe('conceptsForPaths order', () => {
  const c = (id: string, priority: string | null, prerequisites: string[] = [], pointers = ['src/a/']) =>
    ({
      id,
      name: id,
      layer: id.startsWith('project.') ? 'project' : 'generic',
      priority,
      pointers,
      prerequisites,
    }) as never;

  it('puts required concepts first, each followed by what it builds on', () => {
    const graph = [
      c('project.a.useful', 'useful', ['data.x.useful-basis']),
      c('project.a.required', 'required', ['data.x.basis', 'project.a.useful']),
      c('data.x.basis', null, [], []),
      c('data.x.useful-basis', null, [], []),
    ];
    const result = conceptsForPaths(graph, ['src/a/file.cs'], false);
    expect(result.concepts.map((w) => [w.concept.id, w.via])).toEqual([
      ['project.a.required', 'src/a/'],
      ['data.x.basis', 'builds on project.a.required'],
      ['project.a.useful', 'src/a/'],
      ['data.x.useful-basis', 'builds on project.a.useful'],
    ]);
  });
});
