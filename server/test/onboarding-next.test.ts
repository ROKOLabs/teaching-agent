// onboarding_next against the C# fixture: focus areas, parts, progress and errors.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Connected, connect, type Era, textOf } from './helpers';
import { type TempProject, tempProject } from './project-fixture';

type Result = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };

describe.each<Era>(['legacy', 'modern'])('onboarding_next (%s era)', (era) => {
  let project: TempProject;
  let conn: Connected;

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

  it('needs an enabled project', async () => {
    const result = await call('onboarding_next');
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/not enabled for this project/);
  });

  it('lists the areas and asks for a focus first', async () => {
    await okCall('project_enable');
    const first = await okCall('onboarding_next');
    expect(first.focusAreas).toBeNull();
    expect(first.part).toBeNull();
    expect(first.areas.map((a: { id: string }) => a.id)).toEqual(['payments', 'settlement']);
    for (const area of first.areas) {
      expect(area.requiredConcepts).toBeGreaterThanOrEqual(6);
      expect(area.focus).toBe(false);
    }
    expect(first.areas[0].projectConcepts).toBe(2);
  });

  it('rejects an unknown area and more than 2 areas', async () => {
    const unknown = await call('onboarding_next', { focusAreas: ['billing'] });
    expect(unknown.isError).toBe(true);
    expect(textOf(unknown)).toMatch(/Unknown area\(s\): billing\. Areas of this project: payments, settlement/);
    const many = await call('onboarding_next', { focusAreas: ['payments', 'settlement', 'payments'] });
    expect(many.isError).toBe(true);
  });

  it('saves the focus and returns required part 1', async () => {
    const result = await okCall('onboarding_next', { focusAreas: ['settlement'] });
    expect(result.focusAreas).toEqual(['settlement']);
    expect(result.part.kind).toBe('required');
    expect(result.part.concepts.length).toBeGreaterThanOrEqual(3);
    expect(result.part.concepts.length).toBeLessThanOrEqual(5);
    expect(result.part.minutes).toBe(result.part.concepts.length * 2);
    expect(result.part.concepts[0]).toMatchObject({ band: 'not-assessed', nextCheckLevel: 2 });
    expect(result.part.concepts.map((c: { id: string; stage: string }) => [c.id, c.stage])).toEqual([
      ['architecture.web.request-lifecycle', 'orientation'],
      ['architecture.app.layers', 'orientation'],
      ['architecture.system.services', 'orientation'],
      ['architecture.work.background-work', 'orientation'],
      ['architecture.data.state', 'orientation'],
    ]);
    expect(result.progress).toMatchObject({ requiredChecked: 0, partNumber: 1 });
    expect(result.areas.find((a: { id: string }) => a.id === 'settlement').focus).toBe(true);

    const saved = JSON.parse(
      fs.readFileSync(path.join(project.dataHome, 'projects', result.projectId, 'onboarding.json'), 'utf8'),
    );
    expect(saved).toMatchObject({ version: 1, focusAreas: ['settlement'] });
    expect((await okCall('onboarding_next')).focusAreas).toEqual(['settlement']);
  });

  it('moves to the next part as concepts get checked, and keeps "I know this" open', async () => {
    const before = await okCall('onboarding_next');
    const [first, ...rest] = before.part.concepts as Array<{ id: string }>;
    await okCall('evidence_record', {
      conceptId: first?.id,
      source: 'self_rating',
      outcome: 'correct',
      context: 'onboarding',
    });
    const still = await okCall('onboarding_next');
    expect(still.part.concepts.map((c: { id: string }) => c.id)).toContain(first?.id);

    await okCall('evidence_record', {
      conceptId: first?.id,
      source: 'self_rating',
      outcome: 'dont_know',
      context: 'onboarding',
    });
    for (const c of rest) {
      await okCall('evidence_record', {
        conceptId: c.id,
        source: 'answer',
        level: 2,
        outcome: 'wrong',
        context: 'onboarding',
      });
    }
    const after = await okCall('onboarding_next');
    expect(after.progress.requiredChecked).toBe(before.part.concepts.length);
    const ids = new Set(before.part.concepts.map((c: { id: string }) => c.id));
    if (after.part?.kind === 'required') {
      expect(after.progress.partNumber).toBe(2);
      for (const c of after.part.concepts) expect(ids.has(c.id)).toBe(false);
    } else {
      expect(after.requiredDone).toBe(true);
    }
  });

  it('reaches the extra parts when the required parts are done', async () => {
    let result = await okCall('onboarding_next');
    for (let i = 0; i < 20 && result.part?.kind === 'required'; i++) {
      for (const c of result.part.concepts) {
        await okCall('evidence_record', {
          conceptId: c.id,
          source: 'answer',
          level: 2,
          outcome: 'correct',
          context: 'onboarding',
        });
      }
      result = await okCall('onboarding_next');
    }
    expect(result.requiredDone).toBe(true);
    expect(result.progress.requiredPartsLeft).toBe(0);
    expect(result.part.kind).toBe('extra');
    expect(result.part.concepts.map((c: { id: string }) => c.id)).toContain('project.settlement.batch-worker');
  });
});

describe('onboarding_next without a project graph', () => {
  it('names the skill to run', async () => {
    const project = tempProject('payments-api');
    fs.rmSync(path.join(project.repo, '.learning'), { recursive: true });
    const conn = await connect('legacy', project.options);
    try {
      const args = { projectRoot: project.repo };
      await conn.client.callTool({ name: 'project_enable', arguments: args });
      const result = (await conn.client.callTool({ name: 'onboarding_next', arguments: args })) as Result;
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/Run \/learning:project-graph first/);
    } finally {
      await conn.close();
      project.cleanup();
    }
  });
});
