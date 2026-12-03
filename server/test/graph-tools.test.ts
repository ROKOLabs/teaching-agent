import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Connected, connect, type Era, textOf } from './helpers';
import { type TempProject, tempProject } from './project-fixture';

type Row = {
  id: string;
  priority: string | null;
  layer: string;
  subject: string | null;
  topic: string | null;
  area: string | null;
};

describe.each<Era>(['legacy', 'modern'])('graph tools (%s era)', (era) => {
  let project: TempProject;
  let conn: Connected;

  beforeAll(async () => {
    project = tempProject();
    conn = await connect(era, project.options);
  });
  afterAll(async () => {
    await conn.close();
    project.cleanup();
  });

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await conn.client.callTool({ name, arguments: args });
    return result as { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };
  };
  const list = async (args: Record<string, unknown>) => {
    const result = await call('graph_list_concepts', args);
    expect(result.isError, textOf(result)).toBeFalsy();
    return result.structuredContent as { concepts: Row[]; warnings: string[]; [k: string]: unknown };
  };
  const get = async (id: string, args: Record<string, unknown> = {}) => {
    const result = await call('graph_get_concept', { id, projectRoot: project.repo, ...args });
    expect(result.isError, textOf(result)).toBeFalsy();
    return (result.structuredContent as { concept: Record<string, unknown> }).concept;
  };

  it('lists the merged graph of the project at projectRoot', async () => {
    const out = await list({ projectRoot: path.join(project.repo, 'src') });
    expect(out).toMatchObject({ repoRoot: project.repo, projectGraph: 'valid', stacks: ['node'], warnings: [] });
    expect(out.stacksFrom).toBe('project-graph');
    expect(out.concepts).toHaveLength(28 + 4 + 2);
    expect(out.count).toBe(out.concepts.length);
  });

  it('filters by priority, subject, topic and layer', async () => {
    const required = await list({ projectRoot: project.repo, priority: 'required' });
    expect(required.concepts.map((c) => c.id).sort()).toEqual([
      'data.access.connection-pooling',
      'data.indexes.basics',
      'data.transactions.basics',
      'messaging.queues.delivery-guarantees',
      'node.async.error-handling',
      'project.orders.outbox',
      'reliability.consistency.dual-write',
    ]);
    const tx = await list({ projectRoot: project.repo, subject: 'data', topic: 'transactions' });
    expect(tx.concepts.map((c) => c.id)).toEqual(['data.transactions.basics', 'data.transactions.isolation-levels']);
    const projectOnly = await list({ projectRoot: project.repo, layer: 'project' });
    expect(projectOnly.concepts.map((c) => c.id)).toEqual(['project.orders.outbox', 'project.orders.order-states']);
  });

  it('lets the stacks argument override the project graph', async () => {
    const out = await list({ projectRoot: project.repo, stacks: [] });
    expect(out.stacksFrom).toBe('argument');
    expect(out.concepts.some((c) => c.layer === 'stack')).toBe(false);
  });

  it('warns about a requested stack that has no layer', async () => {
    const out = await list({ projectRoot: project.repo, stacks: ['node', 'csharp'] });
    expect(out.stacks).toEqual(['node', 'csharp']);
    expect(out.warnings).toEqual([expect.stringMatching(/^No stack layer for csharp\. Stack layers: .*node/)]);
  });

  it('has no personal layer before the project is enabled, and ignores the band filter', async () => {
    const out = await list({ projectRoot: project.repo, band: 'gap' });
    expect(out).toMatchObject({ enabled: false, projectId: expect.stringMatching(/^orders-service-/) });
    expect(out.concepts.length).toBeGreaterThan(0);
    expect(out.concepts.every((c) => (c as Row & { band: unknown }).band === null)).toBe(true);
    expect(out.warnings).toEqual([expect.stringMatching(/band filter was ignored/)]);
    const one = await call('graph_get_concept', { id: 'data.indexes.basics', projectRoot: project.repo });
    expect(one.structuredContent).toMatchObject({ enabled: false, personal: null });
  });

  it('answers from the shared layers, with a warning, when no repo is found', async () => {
    const out = await list({});
    expect(out).toMatchObject({ repoRoot: null, projectGraph: 'no-repo', stacksFrom: 'all-layers' });
    expect(out.warnings[0]).toMatch(/Pass projectRoot/);
    expect(out.concepts).toHaveLength(28 + 4 + 6);
  });

  it('gets a generic concept with its node extension and its dependents', async () => {
    const c = await get('data.transactions.basics');
    expect(c).toMatchObject({ layer: 'generic', priority: 'required', draft: true, source: 'generic/data.yaml' });
    expect(c.stackNotes).toEqual([expect.objectContaining({ stack: 'node' })]);
    expect(c.can).toContainEqual(expect.objectContaining({ verb: 'explain', stack: 'node' }));
    expect((c.usedBy as Array<{ id: string }>).map((r) => r.id)).toEqual(
      expect.arrayContaining(['data.transactions.isolation-levels', 'project.orders.outbox']),
    );
  });

  it('gets a stack concept and a project concept', async () => {
    expect(await get('node.async.error-handling')).toMatchObject({
      layer: 'stack',
      subject: 'node',
      priority: 'required',
    });
    const states = await get('project.orders.order-states');
    expect(states).toMatchObject({ layer: 'project', priority: 'optional', domain: true, area: 'orders' });
    expect(states.pointers).toEqual(['db/migrations/001_init.sql']);
    const outbox = await get('project.orders.outbox');
    expect(outbox.prerequisites).toEqual([
      { id: 'data.transactions.basics', name: 'Transactions' },
      { id: 'reliability.consistency.dual-write', name: 'The dual-write problem' },
    ]);
  });

  it('returns an error with similar ids for an unknown concept', async () => {
    const result = await call('graph_get_concept', { id: 'data.transactions.basic', projectRoot: project.repo });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/Unknown concept id data\.transactions\.basic\b/);
  });

  it('ignores an unreadable project graph and says so', async () => {
    const file = path.join(project.repo, '.learning/project-graph.yaml');
    const original = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, 'project: [unclosed\n');
    try {
      const out = await list({ projectRoot: project.repo });
      expect(out.projectGraph).toBe('unreadable');
      expect(out.warnings[0]).toMatch(/cannot be read/);
      expect(out.concepts.some((c) => c.layer === 'project')).toBe(false);
    } finally {
      fs.writeFileSync(file, original);
    }
  });
});

describe.each<Era>(['legacy', 'modern'])('graph tools on the C# fixture (%s era)', (era) => {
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

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await conn.client.callTool({ name, arguments: { projectRoot: project.repo, ...args } });
    expect(result.isError, textOf(result)).toBeFalsy();
    return result.structuredContent as Record<string, unknown>;
  };

  it('applies the dotnet layer named by the project graph', async () => {
    const out = (await call('graph_list_concepts', {})) as { concepts: Row[]; [k: string]: unknown };
    expect(out).toMatchObject({ projectGraph: 'valid', stacks: ['dotnet'], stacksFrom: 'project-graph', warnings: [] });
    expect(out.concepts).toHaveLength(28 + 6 + 3);
    expect(out.concepts.some((c) => c.subject === 'node')).toBe(false);
  });

  it('lists the required concepts', async () => {
    const out = (await call('graph_list_concepts', { priority: 'required' })) as { concepts: Row[] };
    expect(out.concepts.map((c) => c.id).sort()).toEqual([
      'api.http.idempotency',
      'data.access.connection-pooling',
      'data.transactions.basics',
      'dotnet.async.cancellation',
      'dotnet.hosting.background-services',
      'project.payments.idempotency-keys',
      'security.injection.sql-injection',
    ]);
  });

  it('gets a dotnet concept and a generic concept with its dotnet note', async () => {
    const worker = (
      (await call('graph_get_concept', { id: 'dotnet.hosting.background-services' })) as {
        concept: Record<string, unknown>;
      }
    ).concept;
    expect(worker).toMatchObject({ layer: 'stack', subject: 'dotnet', priority: 'required', draft: true });
    expect((worker.prerequisites as Array<{ id: string }>).map((p) => p.id)).toEqual([
      'dotnet.di.service-lifetimes',
      'dotnet.async.cancellation',
    ]);
    const pooling = (
      (await call('graph_get_concept', { id: 'data.access.connection-pooling' })) as {
        concept: Record<string, unknown>;
      }
    ).concept;
    expect(pooling.stackNotes).toEqual([expect.objectContaining({ stack: 'dotnet' })]);
  });
});
