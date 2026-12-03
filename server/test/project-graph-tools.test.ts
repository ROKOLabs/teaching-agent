import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Connected, connect, type Era, textOf } from './helpers';
import { type TempProject, tempProject } from './project-fixture';

describe.each<Era>(['legacy', 'modern'])('project-graph tools (%s era)', (era) => {
  let project: TempProject;
  let conn: Connected;
  let dir: string;
  let rootFile: string;
  let areaFile: string;
  let root: string;
  let area: string;

  beforeAll(async () => {
    project = tempProject();
    conn = await connect(era, project.options);
    dir = path.join(project.repo, '.learning');
    rootFile = path.join(dir, 'project-graph.yaml');
    areaFile = path.join(dir, 'areas/orders.yaml');
    root = fs.readFileSync(rootFile, 'utf8');
    area = fs.readFileSync(areaFile, 'utf8');
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(areaFile), { recursive: true });
    fs.writeFileSync(rootFile, root);
    fs.writeFileSync(areaFile, area);
  });
  afterAll(async () => {
    await conn.close();
    project.cleanup();
  });

  type Result = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };
  const call = async (name: string, args: Record<string, unknown>) =>
    (await conn.client.callTool({ name, arguments: args })) as Result;
  const okCall = async (name: string, args: Record<string, unknown>) => {
    const result = await call(name, args);
    expect(result.isError, textOf(result)).toBeFalsy();
    return result.structuredContent as Record<string, unknown> & {
      valid: boolean;
      errors: Array<{ message: string; file?: string }>;
      warnings: Array<{ message: string; at?: string; file?: string }>;
    };
  };
  const status = () => okCall('project_graph_status', { projectRoot: project.repo });
  const rootDraft = (content: string) => ({ path: 'project-graph.yaml', content });
  const areaDraft = (content: string, id = 'orders') => ({ path: `areas/${id}.yaml`, content });

  describe('project_graph_status', () => {
    it('reports a valid graph with its files, none validated yet', async () => {
      const notValidated = { by: null, date: null };
      expect(await status()).toEqual({
        repoRoot: project.repo,
        path: '.learning/project-graph.yaml',
        exists: true,
        valid: true,
        project: 'orders-service',
        validated: notValidated,
        stacks: ['node'],
        priorityCount: 8,
        projectConceptCount: 2,
        files: [
          { path: '.learning/project-graph.yaml', validated: notValidated, concepts: 0 },
          { path: '.learning/areas/orders.yaml', validated: notValidated, concepts: 2 },
        ],
        preferences: [],
        errors: [],
        warnings: [
          expect.objectContaining({ file: '.learning/project-graph.yaml', at: 'validated' }),
          expect.objectContaining({ file: '.learning/areas/orders.yaml', at: 'validated' }),
        ],
      });
    });

    it('reports reference errors and a missing area file', async () => {
      fs.writeFileSync(rootFile, root.replace('data.indexes.basics: required', 'data.indexes.nope: required'));
      fs.rmSync(areaFile);
      const out = await status();
      expect(out.valid).toBe(false);
      expect(out.errors.map((e) => e.message)).toEqual([
        'No area file .learning/areas/orders.yaml.',
        'Unknown concept data.indexes.nope.',
      ]);
    });

    it('reports a root that cannot be parsed, and a missing graph', async () => {
      fs.writeFileSync(rootFile, 'project: [unclosed\n');
      expect(await status()).toMatchObject({ exists: true, valid: false, project: null, files: [] });
      fs.rmSync(dir, { recursive: true });
      expect(await status()).toMatchObject({ exists: false, valid: false, errors: [] });
    });

    it('asks for projectRoot when no repo is found', async () => {
      const result = await call('project_graph_status', {});
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/Pass projectRoot/);
    });
  });

  describe('project_graph_validate', () => {
    const validate = (args: Record<string, unknown>) => okCall('project_graph_validate', args);

    it('checks the graph in the repo', async () => {
      expect(await validate({ projectRoot: project.repo })).toMatchObject({ source: 'repo', valid: true, errors: [] });
    });

    it('checks draft files laid over the repo, without writing them', async () => {
      const draft = area.replace('buildsOn: [data.transactions.basics', 'buildsOn: [data.transactions.nope');
      const out = await validate({ projectRoot: project.repo, files: [areaDraft(draft)] });
      expect(out).toMatchObject({ source: 'draft', valid: false });
      expect(out.errors.map((e) => [e.file, e.message])).toEqual([
        ['.learning/areas/orders.yaml', 'Unknown concept data.transactions.nope.'],
      ]);
      expect(fs.readFileSync(areaFile, 'utf8')).toBe(area);
    });

    it('warns about pointers that do not exist in the repo', async () => {
      const draft = area.replace('pointers: [src/outbox/,', 'pointers: [src/missing/,');
      const out = await validate({ projectRoot: project.repo, files: [areaDraft(draft)] });
      expect(out.valid).toBe(true);
      expect(out.warnings).toContainEqual(
        expect.objectContaining({ file: '.learning/areas/orders.yaml', at: 'concepts.0.pointers.0' }),
      );
    });

    it('checks a removed area against the root', async () => {
      const out = await validate({ projectRoot: project.repo, remove: ['orders'] });
      expect(out.errors.map((e) => e.message)).toEqual(['No area file .learning/areas/orders.yaml.']);
    });

    it('checks drafts without a repo, and says pointers were not checked', async () => {
      const out = await validate({ files: [rootDraft(root), areaDraft(area)] });
      expect(out).toMatchObject({ source: 'draft', repoRoot: null, valid: true });
      expect(out.warnings.map((w) => w.message)).toContain('Pointers were not checked, because no repo was found.');
    });

    it('returns an error when there is no root on disk or in the draft', async () => {
      fs.rmSync(dir, { recursive: true });
      const result = await call('project_graph_validate', { projectRoot: project.repo });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/Pass the draft as files/);
    });
  });

  describe('project_graph_write', () => {
    const write = (args: Record<string, unknown>) =>
      call('project_graph_write', { projectRoot: project.repo, ...args });
    const listFiles = () =>
      fs
        .readdirSync(dir, { recursive: true })
        .map(String)
        .map((p) => p.replace(/\\/g, '/'))
        .sort();

    it('creates the root and area files when there are none', async () => {
      fs.rmSync(dir, { recursive: true });
      const result = await write({ files: [rootDraft(root), areaDraft(area)] });
      expect(result.isError, textOf(result)).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        written: ['.learning/project-graph.yaml', '.learning/areas/orders.yaml'],
        unchanged: [],
        removed: [],
      });
      expect(listFiles()).toEqual(['areas', 'areas/orders.yaml', 'project-graph.yaml']);
      expect(fs.readFileSync(areaFile, 'utf8')).toBe(area);
    });

    it('replaces existing files only with replace: true', async () => {
      const changed = area.replace('An order moves', 'Every order moves');
      const refused = await write({ files: [areaDraft(changed)] });
      expect(refused.isError).toBe(true);
      expect(textOf(refused)).toMatch(/areas\/orders\.yaml already exist.*replace: true/);
      expect(fs.readFileSync(areaFile, 'utf8')).toBe(area);
      const replaced = await write({ files: [areaDraft(changed)], replace: true });
      expect(replaced.structuredContent).toMatchObject({ written: ['.learning/areas/orders.yaml'] });
      expect(fs.readFileSync(areaFile, 'utf8')).toBe(changed);
    });

    it('keeps a validated file that is passed unchanged, and writes the changed one', async () => {
      const validatedRoot = root.replace(
        'validated: { by: null, date: null }',
        'validated: { by: lead, date: 2026-11-01 }',
      );
      fs.writeFileSync(rootFile, validatedRoot);
      const changed = area.replace('An order moves', 'Every order moves');
      const result = await write({ files: [rootDraft(validatedRoot), areaDraft(changed)], replace: true });
      expect(result.isError, textOf(result)).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        written: ['.learning/areas/orders.yaml'],
        unchanged: ['.learning/project-graph.yaml'],
      });
      expect(fs.readFileSync(rootFile, 'utf8')).toBe(validatedRoot);
    });

    it('refuses a changed file marked as validated', async () => {
      const claimed = area
        .replace('validated: { by: null, date: null }', 'validated: { by: lead, date: 2026-11-01 }')
        .replace('An order moves', 'Every order moves');
      const result = await write({ files: [areaDraft(claimed)], replace: true });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/set validated to \{ by: null, date: null \} in areas\/orders\.yaml/);
      expect(fs.readFileSync(areaFile, 'utf8')).toBe(area);
    });

    it('refuses a graph with errors and writes nothing', async () => {
      const broken = root.replace('data.indexes.basics: required', 'data.indexes.nope: required');
      const changed = area.replace('An order moves', 'Every order moves');
      const result = await write({ files: [rootDraft(broken), areaDraft(changed)], replace: true });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/has errors.*Unknown concept data\.indexes\.nope/);
      expect(fs.readFileSync(rootFile, 'utf8')).toBe(root);
      expect(fs.readFileSync(areaFile, 'utf8')).toBe(area);
    });

    it('rejects a path outside .learning/', async () => {
      const result = await write({ files: [{ path: '../src/evil.yaml', content: 'x: 1' }] });
      expect(result.isError).toBe(true);
      expect(fs.existsSync(path.join(project.repo, 'src/evil.yaml'))).toBe(false);
    });

    it('moves concepts to a new area and removes the old area file', async () => {
      const newRoot = root.replace('  - id: orders\n    name: Orders', '  - id: sales\n    name: Sales');
      const newArea = area.replace('area: orders', 'area: sales').replace(/project\.orders\./g, 'project.sales.');
      const result = await write({
        files: [rootDraft(newRoot), areaDraft(newArea, 'sales')],
        remove: ['orders'],
        replace: true,
      });
      expect(result.isError, textOf(result)).toBeFalsy();
      expect(result.structuredContent).toMatchObject({ removed: ['.learning/areas/orders.yaml'] });
      expect(listFiles()).toEqual(['areas', 'areas/sales.yaml', 'project-graph.yaml']);
    });
  });
});
