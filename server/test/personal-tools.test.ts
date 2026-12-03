// evidence_record, profile_progress and profile_add_discovered against the C# fixture.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Connected, connect, type Era, textOf } from './helpers';
import { FIXED_NOW, type TempProject, tempProject } from './project-fixture';

type Result = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };

describe.each<Era>(['legacy', 'modern'])('personal tools (%s era)', (era) => {
  let project: TempProject;
  let conn: Connected;
  let folder: string;

  beforeAll(async () => {
    project = tempProject('payments-api');
    conn = await connect(era, project.options);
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
  const answer = (conceptId: string, extra: Record<string, unknown>) =>
    okCall('evidence_record', {
      conceptId,
      source: 'answer',
      outcome: 'correct',
      context: 'learning_session',
      ...extra,
    });

  it('returns "not enabled" before project_enable', async () => {
    for (const [name, args] of [
      [
        'evidence_record',
        { conceptId: 'data.transactions.basics', source: 'applied', outcome: 'correct', context: 'work' },
      ],
      ['profile_progress', {}],
      ['profile_add_discovered', { name: 'Npgsql COPY import' }],
    ] as const) {
      const result = await call(name, args);
      expect(result.isError, name).toBe(true);
      expect(textOf(result)).toMatch(/not enabled for this project/);
    }
    expect(fs.existsSync(path.join(project.dataHome, 'projects'))).toBe(false);
  });

  it('records evidence and returns the new assessment (worked example 3)', async () => {
    folder = (await okCall('project_enable')).folder;
    const first = await answer('dotnet.async.cancellation', {
      level: 2,
      question: 'Where does the CancellationToken of an action come from?',
      canStatement: 'where the token in an ASP.NET Core action comes from and when it is cancelled',
      note: 'Named HttpContext.RequestAborted.',
    });
    expect(first.assessment).toMatchObject({ confidence: 46, band: 'familiar', level: 2, nextCheckLevel: 3 });
    expect(first.record).toMatchObject({ conceptId: 'dotnet.async.cancellation', at: FIXED_NOW });

    const second = await answer('dotnet.async.cancellation', { level: 3, outcome: 'wrong', selfConfidence: 'high' });
    expect(second.assessment).toEqual({
      confidence: 16,
      band: 'introduced',
      level: 2,
      nextCheckLevel: 2,
      ceiling: 55,
      capReason: null,
      evidenceCount: 2,
      lastDay: second.record.day,
    });
  });

  it('stores one JSON line per record, with the question and no answer text', () => {
    const lines = fs.readFileSync(path.join(folder, 'evidence.jsonl'), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0] ?? '{}');
    expect(Object.keys(first).sort()).toEqual(
      [
        'at',
        'canStatement',
        'conceptId',
        'context',
        'day',
        'id',
        'level',
        'note',
        'outcome',
        'question',
        'source',
      ].sort(),
    );
  });

  it('rejects an unknown concept id and an answer without a level', async () => {
    const unknown = await call('evidence_record', {
      conceptId: 'dotnet.async.cancelation',
      source: 'applied',
      outcome: 'correct',
      context: 'work',
    });
    expect(unknown.isError).toBe(true);
    expect(textOf(unknown)).toMatch(/Unknown concept id .*Similar ids: .*dotnet\.async\.cancellation/s);
    const noLevel = await call('evidence_record', {
      conceptId: 'data.transactions.basics',
      source: 'answer',
      outcome: 'correct',
      context: 'work',
    });
    expect(noLevel.isError).toBe(true);
    expect(textOf(noLevel)).toMatch(/level is required/);
  });

  it('adds a discovered concept, then another occurrence of it', async () => {
    const args = { name: 'Npgsql COPY import', relatedTo: ['data.access.connection-pooling', 'nope.nope.nope'] };
    const first = await okCall('profile_add_discovered', { ...args, note: 'bulk import task' });
    expect(first).toMatchObject({ created: true, concept: { id: 'discovered.npgsql-copy-import' } });
    expect(first.warnings).toEqual(['Not in the graph, kept anyway: nope.nope.nope.']);
    const again = await okCall('profile_add_discovered', { name: 'Npgsql COPY import', workItem: 'PAY-42' });
    expect(again.created).toBe(false);
    expect(again.concept.occurrences).toHaveLength(2);
    const stored = JSON.parse(fs.readFileSync(path.join(folder, 'personal-graph.json'), 'utf8'));
    expect(stored.discovered[0].occurrences[1]).toEqual({ at: FIXED_NOW, day: expect.any(String), workItem: 'PAY-42' });
  });

  it('accepts evidence for a discovered concept', async () => {
    const out = await okCall('evidence_record', {
      conceptId: 'discovered.npgsql-copy-import',
      source: 'self_rating',
      outcome: 'partial',
      context: 'work',
    });
    expect(out.assessment.band).toBe('introduced');
  });

  it('reports progress per topic for the required concepts', async () => {
    const out = await okCall('profile_progress');
    expect(out).toMatchObject({ projectGraph: 'valid', priority: 'required', evidenceCount: 3, warnings: [] });
    expect(out.totals).toEqual({ 'not-assessed': 6, gap: 0, introduced: 1, familiar: 0, proficient: 0 });
    const asyncTopic = out.topics.find((t: { topic: string }) => t.topic === 'dotnet.async');
    expect(asyncTopic.concepts).toEqual([
      expect.objectContaining({ id: 'dotnet.async.cancellation', band: 'introduced', confidence: 16 }),
    ]);
    expect(out.topics.map((t: { topic: string }) => t.topic)).toContain('project.payments');
    expect(out.discovered).toEqual([
      {
        id: 'discovered.npgsql-copy-import',
        name: 'Npgsql COPY import',
        occurrences: 2,
        band: 'introduced',
        confidence: 5,
      },
    ]);
  });

  it('skips a broken line of evidence.jsonl and says so', async () => {
    fs.appendFileSync(path.join(folder, 'evidence.jsonl'), '{not json\n');
    const out = await okCall('profile_progress', { priority: 'all' });
    expect(out.evidenceCount).toBe(3);
    expect(out.warnings).toContain('1 line(s) of evidence.jsonl could not be read and were skipped.');
  });
  it('adds band and confidence to graph_list_concepts, with a band filter', async () => {
    const out = await okCall('graph_list_concepts', { band: 'introduced' });
    expect(out).toMatchObject({ enabled: true, projectId: expect.stringMatching(/^payments-api-[0-9a-f]{8}$/) });
    expect(out.concepts.map((c: { id: string }) => c.id).sort()).toEqual([
      'discovered.npgsql-copy-import',
      'dotnet.async.cancellation',
    ]);
    const all = await okCall('graph_list_concepts', { subject: 'dotnet' });
    expect(all.concepts.find((c: { id: string }) => c.id === 'dotnet.di.service-lifetimes')).toMatchObject({
      band: 'not-assessed',
      confidence: 0,
    });
    const discovered = await okCall('graph_list_concepts', { layer: 'personal' });
    expect(discovered.concepts).toEqual([
      expect.objectContaining({ id: 'discovered.npgsql-copy-import', layer: 'personal', band: 'introduced' }),
    ]);
  });

  it('adds personal state to graph_get_concept, also for a discovered concept', async () => {
    const out = await okCall('graph_get_concept', { id: 'dotnet.async.cancellation' });
    expect(out).toMatchObject({ enabled: true, personal: { confidence: 16, band: 'introduced', nextCheckLevel: 2 } });
    const discovered = await okCall('graph_get_concept', { id: 'discovered.npgsql-copy-import' });
    expect(discovered.concept).toMatchObject({
      layer: 'personal',
      subject: null,
      area: null,
      source: 'personal-graph.json',
    });
    expect(discovered.concept.prerequisites).toEqual([
      { id: 'data.access.connection-pooling', name: 'Connection pooling' },
      { id: 'nope.nope.nope', name: '(not in the selected layers)' },
    ]);
  });
});
