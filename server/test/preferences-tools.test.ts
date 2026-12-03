// Teaching preferences through the tools (docs/design.md §3.2, §5): writing and reporting the
// files, and the readers graph_get_concept, work_concepts, walkthrough_context and onboarding_next,
// against the orders-service fixture in both protocol eras.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { enableProject } from '../src/home/data-home';
import { LIMITS_LOG } from '../src/home/limits-log';
import { MODEL } from '../src/model/config';
import { PREFERENCES_RULE } from '../src/model/preferences';
import { projectIdOf } from '../src/project/project-id';
import { type Connected, connect, type Era, textOf } from './helpers';
import { FIXED_NOW, type TempProject, tempProject } from './project-fixture';

type Result = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };

const EXPERT = 'expert: { name: Jane Doe, date: 2026-12-03 }';
const ORDERS = `area: orders
${EXPERT}
terms:
  - text: relay = the worker that publishes outbox rows
    status: approved
    source: { kind: code, path: src/outbox/relay.js }
stress:
  - text: Write the event in the same transaction as the order.
    status: approved
    concepts: [data.transactions.basics]
skip:
  - text: A guess nobody approved.
    status: proposed
`;
const PROJECT = `scope: project
${EXPERT}
conventions:
  - text: One migration per pull request.
    status: approved
`;

describe.each<Era>(['legacy', 'modern'])('preferences tools (%s era)', (era) => {
  let project: TempProject;
  let conn: Connected;
  let prefsDir: string;

  beforeAll(async () => {
    project = tempProject();
    enableProject(project.dataHome, projectIdOf(project.repo), new Date(FIXED_NOW));
    conn = await connect(era, project.options);
    prefsDir = path.join(project.repo, '.learning/preferences');
  });
  afterEach(() => {
    fs.rmSync(prefsDir, { recursive: true, force: true });
    fs.rmSync(path.join(project.dataHome, LIMITS_LOG), { force: true });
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
  const write = (files: Array<{ path: string; content: string }>, extra: Record<string, unknown> = {}) =>
    call('project_graph_write', { files, ...extra });
  const writeBoth = async () => {
    const result = await write([
      { path: 'preferences/orders.yaml', content: ORDERS },
      { path: 'preferences/project.yaml', content: PROJECT },
    ]);
    expect(result.isError, textOf(result)).toBeFalsy();
  };

  describe('writing and status', () => {
    it('writes preferences files with an expert, and status reports them', async () => {
      await writeBoth();
      expect(fs.readFileSync(path.join(prefsDir, 'orders.yaml'), 'utf8')).toBe(ORDERS);
      const status = await okCall('project_graph_status');
      expect(status.valid).toBe(true);
      expect(status.preferences).toEqual([
        {
          path: '.learning/preferences/orders.yaml',
          area: 'orders',
          expert: { name: 'Jane Doe', date: '2026-12-03' },
          approved: 2,
          proposed: 1,
        },
        {
          path: '.learning/preferences/project.yaml',
          area: 'project',
          expert: { name: 'Jane Doe', date: '2026-12-03' },
          approved: 1,
          proposed: 0,
        },
      ]);
    });

    it('refuses a file for an unknown area and approved items without an expert', async () => {
      const unknown = await write([{ path: 'preferences/shipping.yaml', content: 'area: shipping\nexpert: null\n' }]);
      expect(unknown.isError).toBe(true);
      expect(textOf(unknown)).toMatch(/No area shipping/);
      const noExpert = await write([
        { path: 'preferences/orders.yaml', content: ORDERS.replace(EXPERT, 'expert: null') },
      ]);
      expect(textOf(noExpert)).toMatch(/Approved items need the expert/);
      expect(fs.existsSync(prefsDir)).toBe(false);
    });

    it('validates preferences drafts, warning about a missing source path', async () => {
      const out = await okCall('project_graph_validate', {
        files: [{ path: 'preferences/orders.yaml', content: ORDERS.replace('src/outbox/relay.js', 'src/nope.js') }],
      });
      expect(out.errors).toEqual([]);
      expect(out.warnings).toContainEqual(
        expect.objectContaining({ file: '.learning/preferences/orders.yaml', at: 'terms.0.source.path' }),
      );
    });

    it('removes an area preferences file with its area', async () => {
      await writeBoth();
      const root = fs.readFileSync(path.join(project.repo, '.learning/project-graph.yaml'), 'utf8');
      const area = fs.readFileSync(path.join(project.repo, '.learning/areas/orders.yaml'), 'utf8');
      const newRoot = root.replace('  - id: orders\n    name: Orders', '  - id: sales\n    name: Sales');
      const newArea = area.replace('area: orders', 'area: sales').replace(/project\.orders\./g, 'project.sales.');
      try {
        const result = await write(
          [
            { path: 'project-graph.yaml', content: newRoot },
            { path: 'areas/sales.yaml', content: newArea },
          ],
          { remove: ['orders'], replace: true },
        );
        expect(result.isError, textOf(result)).toBeFalsy();
        expect(result.structuredContent).toMatchObject({
          removed: ['.learning/areas/orders.yaml', '.learning/preferences/orders.yaml'],
        });
      } finally {
        fs.writeFileSync(path.join(project.repo, '.learning/project-graph.yaml'), root);
        fs.rmSync(path.join(project.repo, '.learning/areas/sales.yaml'), { force: true });
        fs.writeFileSync(path.join(project.repo, '.learning/areas/orders.yaml'), area);
      }
    });
  });

  describe('readers', () => {
    const relay = { text: 'relay = the worker that publishes outbox rows', area: 'orders', concepts: [] };
    const inTx = {
      text: 'Write the event in the same transaction as the order.',
      area: 'orders',
      concepts: ['data.transactions.basics'],
    };
    const migration = { text: 'One migration per pull request.', area: 'project', concepts: [] };

    it('leaves preferences out when the project has none', async () => {
      const out = await okCall('graph_get_concept', { id: 'project.orders.outbox' });
      expect(out.preferences).toBeUndefined();
    });

    it('graph_get_concept: a project concept gets its area and the project file, approved items only', async () => {
      await writeBoth();
      const out = await okCall('graph_get_concept', { id: 'project.orders.outbox' });
      expect(out.preferences).toEqual({
        rule: PREFERENCES_RULE,
        terms: [relay],
        stress: [inTx],
        skip: [],
        conventions: [migration],
        more: {},
      });
    });

    it('graph_get_concept: a generic concept gets the areas that build on it', async () => {
      await writeBoth();
      const builtOn = await okCall('graph_get_concept', { id: 'reliability.consistency.dual-write' });
      expect(builtOn.preferences.terms).toEqual([relay]);
      const elsewhere = await okCall('graph_get_concept', { id: 'api.http.idempotency' });
      expect(elsewhere.preferences).toMatchObject({ terms: [], stress: [], conventions: [migration] });
    });

    it('work_concepts, walkthrough_context and onboarding_next return the areas they touch', async () => {
      await writeBoth();
      const work = await okCall('work_concepts', { paths: ['src/outbox/relay.js'] });
      expect(work.preferences).toMatchObject({ terms: [relay], stress: [inTx], conventions: [migration] });
      const walk = await okCall('walkthrough_context', { files: ['src/outbox/relay.js'] });
      expect(walk.preferences).toMatchObject({ terms: [relay], conventions: [migration] });
      const onboarding = await okCall('onboarding_next', { focusAreas: ['orders'] });
      expect(onboarding.preferences).toMatchObject({ terms: [relay], conventions: [migration] });
    });

    it('cuts a list above the limit, says how many more, and logs the cut once a day', async () => {
      const n = MODEL.preferences.items + 3;
      const skip = Array.from({ length: n }, (_, i) => `  - text: Keep part ${i} brief.\n    status: approved\n`);
      const result = await write([
        { path: 'preferences/orders.yaml', content: `area: orders\n${EXPERT}\nskip:\n${skip.join('')}` },
      ]);
      expect(result.isError, textOf(result)).toBeFalsy();
      expect(JSON.stringify(result.structuredContent)).toMatch(/approved items, above the limit/);
      const first = await okCall('graph_get_concept', { id: 'project.orders.outbox' });
      await okCall('graph_get_concept', { id: 'project.orders.order-states' });
      expect(first.preferences.skip).toHaveLength(MODEL.preferences.items);
      expect(first.preferences.more).toEqual({ skip: 3 });
      const log = fs.readFileSync(path.join(project.dataHome, LIMITS_LOG), 'utf8').trim().split('\n');
      expect(log.map((l) => JSON.parse(l))).toEqual([
        {
          day: '2026-11-02',
          project: 'orders-service',
          file: '.learning/preferences/orders.yaml',
          list: 'skip',
          kind: 'items',
          count: n,
          limit: MODEL.preferences.items,
        },
      ]);
    });
  });
});
