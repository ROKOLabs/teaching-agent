// The learning path in the tools: path_update, path_map, and the gate in work_concepts,
// graph_get_concept and handoffs_pending, on the payments-api fixture in both protocol eras.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectDirOf } from '../src/home/data-home';
import { writeHandoff } from '../src/home/handoff-store';
import { renderMap } from '../src/map/render';
import type { LearningPath } from '../src/model/path';
import { projectIdOf } from '../src/project/project-id';
import { type Connected, connect, type Era, textOf } from './helpers';
import { FIXED_NOW, type TempProject, tempProject } from './project-fixture';

type Result = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };
const ORIENTATION = [
  'architecture.web.request-lifecycle',
  'architecture.app.layers',
  'architecture.system.services',
  'architecture.work.background-work',
  'architecture.data.state',
];

describe.each<Era>(['legacy', 'modern'])('learning path tools (%s era)', (era) => {
  let project: TempProject;
  let conn: Connected;

  beforeAll(async () => {
    project = tempProject('payments-api');
    conn = await connect(era, project.options);
    await conn.client.callTool({ name: 'project_enable', arguments: { projectRoot: project.repo } });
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

  it('starts at orientation and keeps later concepts from offers', async () => {
    const work = await okCall('work_concepts', { paths: ['src/Payments/PaymentService.cs'] });
    expect(work.concepts.map((c: { offerDue: boolean }) => c.offerDue)).not.toContain(true);
    const tx = (await okCall('graph_get_concept', { id: 'data.transactions.basics' })).personal;
    expect(tx).toMatchObject({ stage: 'core', pathStatus: 'locked', waitsFor: 'orientation', offerDue: false });
    const first = (await okCall('graph_get_concept', { id: ORIENTATION[0] })).personal;
    expect(first).toMatchObject({ stage: 'orientation', pathStatus: 'open', offerDue: true });
  });

  it('keeps lessons from work waiting until orientation has passed', async () => {
    writeHandoff(dir(), {
      id: 'h-1',
      createdAt: FIXED_NOW,
      sessionIds: ['s-1'],
      workItem: 'PAY-7',
      source: 'transcript',
      lessons: [
        {
          id: 'L1',
          kind: 'decision',
          title: 'One transaction',
          conceptIds: ['data.transactions.basics'],
          whatHappened: 'W',
          keyPoint: 'K',
          codeRefs: [],
          momentIds: [],
        },
      ],
      done: {},
    });
    const pending = await okCall('handoffs_pending', { sessionId: 'learn-1' });
    expect(pending.path).toMatchObject({ current: 'orientation', currentName: 'Orientation', lessonsWaiting: 1 });
    expect(pending.path.next.map((c: { id: string }) => c.id)).toEqual(ORIENTATION.slice(0, 3));
    expect(pending.next).toBeNull();
    expect(pending.openHandoffs).toMatchObject([{ id: 'h-1', lessonsLeft: 1, lessonsOpen: 0 }]);
  });

  it('pins, skips and moves, and opens the lessons once orientation is skipped', async () => {
    const pinned = await okCall('path_update', { action: 'pin', target: 'data.transactions.basics' });
    expect(pinned.next[0]).toMatchObject({ id: 'data.transactions.basics', pinned: true, status: 'locked' });

    for (const target of ORIENTATION) await okCall('path_update', { action: 'skip', target });
    const pending = await okCall('handoffs_pending', { sessionId: 'learn-1' });
    expect(pending.path.current).not.toBe('orientation');
    expect(pending.next.lessons).toMatchObject([{ id: 'L1', open: true, waitsFor: null }]);

    const moved = await okCall('path_update', { action: 'move', target: 'area:payments', stage: 'advanced' });
    expect(moved.moves).toEqual({ 'area:payments': 'advanced' });
    const unmoved = await okCall('path_update', { action: 'unmove', target: 'area:payments' });
    expect(unmoved.moves).toEqual({});
    expect(JSON.parse(fs.readFileSync(`${dir()}/path.json`, 'utf8'))).toMatchObject({
      version: 1,
      pins: ['data.transactions.basics'],
      skips: ORIENTATION,
    });
  });

  it('refuses unknown concepts and areas, and an area for pin or skip', async () => {
    expect(textOf(await call('path_update', { action: 'pin', target: 'data.transactions.basic' }))).toMatch(
      /Unknown concept data\.transactions\.basic\. Similar ids: .*data\.transactions\.basics/,
    );
    expect(textOf(await call('path_update', { action: 'move', target: 'area:nope', stage: 'core' }))).toMatch(
      /Unknown area nope/,
    );
    expect(textOf(await call('path_update', { action: 'skip', target: 'area:payments' }))).toMatch(
      /Only move and unmove/,
    );
    expect(textOf(await call('path_update', { action: 'move', target: 'data.transactions.basics' }))).toMatch(
      /move needs a stage/,
    );
  });

  it('records feedback on a path lesson by its concept', async () => {
    await okCall('feedback_record', { conceptId: 'architecture.app.layers', rating: 'useful' });
    expect(fs.readFileSync(`${dir()}/feedback.jsonl`, 'utf8')).toContain('"conceptId":"architecture.app.layers"');
    expect(textOf(await call('feedback_record', { rating: 'ok' }))).toMatch(/Give handoffId and lessonId/);
    expect(textOf(await call('feedback_record', { conceptId: 'architecture.app.layer', rating: 'ok' }))).toMatch(
      /Unknown concept architecture\.app\.layer\./,
    );
  });

  it('writes the map to the data home, with no network and every stage', async () => {
    const map = await okCall('path_map');
    expect(map.file).toContain(`${project.dataHome}`);
    expect(map.url).toMatch(/^file:\/\//);
    expect(map.stages.map((s: { id: string }) => s.id)).toEqual(['orientation', 'foundations', 'core', 'advanced']);
    const html = fs.readFileSync(map.file, 'utf8');
    expect(html).toContain('Learning map: payments-api');
    for (const name of ['Orientation', 'Foundations', 'Core', 'Advanced']) expect(html).toContain(name);
    expect(html).toContain('data-copy="teach me Transactions (data.transactions.basics)"');
    expect(html).not.toMatch(/https?:\/\/|<script src|<link /);
  });
});

describe('renderMap', () => {
  it('escapes every text from the graph', () => {
    const evil = {
      id: 'project.x.evil',
      name: '<img onerror=alert(1)> & "quotes"',
      layer: 'project' as const,
      subject: null,
      area: '<area>',
      stage: 'core' as const,
      status: 'open' as const,
      pinned: false,
      gate: true,
      band: 'not-assessed' as const,
      waitsFor: null,
    };
    const path: LearningPath = {
      stages: [{ id: 'core', name: 'Core', summary: '<s>', open: true, gateTotal: 1, gatePassed: 0, concepts: [evil] }],
      current: 'core',
      next: [evil],
      concept: () => evil,
      lessonOpen: () => ({ open: true, waitsFor: null }),
    };
    const html = renderMap({ project: '<p>', generatedAt: 'now', path });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<area>');
    expect(html).toContain('&lt;img onerror=alert(1)&gt; &amp; &quot;quotes&quot;');
  });
});
