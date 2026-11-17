import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Connected, connect, type Era, textOf } from './helpers';
import { type TempProject, tempProject } from './project-fixture';

describe.each<Era>(['legacy', 'modern'])('project-graph tools (%s era)', (era) => {
  let project: TempProject;
  let conn: Connected;
  let graphFile: string;
  let original: string;

  beforeAll(async () => {
    project = tempProject();
    conn = await connect(era, project.options);
    graphFile = path.join(project.repo, '.learning/project-graph.yaml');
    original = fs.readFileSync(graphFile, 'utf8');
  });
  afterEach(() => {
    fs.mkdirSync(path.dirname(graphFile), { recursive: true });
    fs.writeFileSync(graphFile, original);
  });
  afterAll(async () => {
    await conn.close();
    project.cleanup();
  });

  const call = async (name: string, args: Record<string, unknown>) =>
    (await conn.client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content?: unknown;
    };
  const status = async () => {
    const result = await call('project_graph_status', { projectRoot: project.repo });
    expect(result.isError, textOf(result)).toBeFalsy();
    return result.structuredContent as Record<string, unknown> & { errors: Array<{ message: string }> };
  };
  const validate = async (args: Record<string, unknown>) => {
    const result = await call('project_graph_validate', args);
    expect(result.isError, textOf(result)).toBeFalsy();
    return result.structuredContent as {
      valid: boolean;
      source: string;
      errors: Array<{ message: string }>;
      warnings: Array<{ message: string; at?: string }>;
    };
  };

  describe('project_graph_status', () => {
    it('reports a valid graph that is not validated yet', async () => {
      expect(await status()).toEqual({
        repoRoot: project.repo,
        path: '.learning/project-graph.yaml',
        exists: true,
        valid: true,
        project: 'orders-service',
        validated: { by: null, date: null },
        stacks: ['node'],
        priorityCount: 8,
        projectConceptCount: 2,
        errors: [],
        warnings: [expect.objectContaining({ at: 'validated' })],
      });
    });

    it('reports reference errors', async () => {
      fs.writeFileSync(graphFile, original.replace('data.indexes.basics: required', 'data.indexes.nope: required'));
      const out = await status();
      expect(out.valid).toBe(false);
      expect(out.errors.map((e) => e.message)).toEqual(['Unknown concept data.indexes.nope.']);
    });

    it('reports a graph that cannot be parsed', async () => {
      fs.writeFileSync(graphFile, 'project: [unclosed\n');
      const out = await status();
      expect(out).toMatchObject({ exists: true, valid: false, project: null, priorityCount: 0 });
      expect(out.errors.length).toBeGreaterThan(0);
    });

    it('reports a missing graph', async () => {
      fs.rmSync(graphFile);
      expect(await status()).toMatchObject({ exists: false, valid: false, errors: [] });
    });

    it('asks for projectRoot when no repo is found', async () => {
      const result = await call('project_graph_status', {});
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/Pass projectRoot/);
    });
  });

  describe('project_graph_validate', () => {
    it('checks the file in the repo', async () => {
      expect(await validate({ projectRoot: project.repo })).toMatchObject({ source: 'file', valid: true, errors: [] });
    });

    it('checks a draft passed as content without writing it', async () => {
      const draft = original.replace('buildsOn: [data.transactions.basics', 'buildsOn: [data.transactions.nope');
      const out = await validate({ projectRoot: project.repo, content: draft });
      expect(out).toMatchObject({ source: 'content', valid: false });
      expect(out.errors.map((e) => e.message)).toEqual(['Unknown concept data.transactions.nope.']);
      expect(fs.readFileSync(graphFile, 'utf8')).toBe(original);
    });

    it('warns about pointers that do not exist in the repo', async () => {
      const draft = original.replace('pointers: [src/outbox/,', 'pointers: [src/missing/,');
      const out = await validate({ projectRoot: project.repo, content: draft });
      expect(out.valid).toBe(true);
      expect(out.warnings).toContainEqual(expect.objectContaining({ at: 'concepts.0.pointers.0' }));
    });

    it('checks content without a repo, and says pointers were not checked', async () => {
      const out = await validate({ content: original });
      expect(out).toMatchObject({ source: 'content', repoRoot: null, valid: true });
      expect(out.warnings.map((w) => w.message)).toContain('Pointers were not checked, because no repo was found.');
    });

    it('returns an error when there is no file and no content', async () => {
      fs.rmSync(graphFile);
      const result = await call('project_graph_validate', { projectRoot: project.repo });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/Pass the draft as content/);
    });
  });
  describe('project_graph_write', () => {
    const write = (args: Record<string, unknown>) =>
      call('project_graph_write', { projectRoot: project.repo, ...args });

    it('creates the file when there is none', async () => {
      fs.rmSync(path.dirname(graphFile), { recursive: true });
      const result = await write({ content: original });
      expect(result.isError, textOf(result)).toBeFalsy();
      expect(result.structuredContent).toMatchObject({ path: '.learning/project-graph.yaml', created: true });
      expect(fs.readFileSync(graphFile, 'utf8')).toBe(original);
      expect(fs.readdirSync(path.dirname(graphFile))).toEqual(['project-graph.yaml']);
    });

    it('replaces an existing file only with replace: true', async () => {
      const changed = original.replace('data.indexes.basics: required', 'data.indexes.basics: useful');
      const refused = await write({ content: changed });
      expect(refused.isError).toBe(true);
      expect(textOf(refused)).toMatch(/already exists.*replace: true/);
      expect(fs.readFileSync(graphFile, 'utf8')).toBe(original);
      const replaced = await write({ content: changed, replace: true });
      expect(replaced.structuredContent).toMatchObject({ created: false });
      expect(fs.readFileSync(graphFile, 'utf8')).toBe(changed);
    });

    it('refuses a graph with errors', async () => {
      const broken = original.replace('data.indexes.basics: required', 'data.indexes.nope: required');
      const result = await write({ content: broken, replace: true });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/has errors.*Unknown concept data\.indexes\.nope/);
      expect(fs.readFileSync(graphFile, 'utf8')).toBe(original);
    });

    it('refuses a graph marked as validated', async () => {
      const validated = original.replace(
        'validated: { by: null, date: null }',
        'validated: { by: lead, date: 2026-11-01 }',
      );
      expect(validated).not.toBe(original);
      const result = await write({ content: validated, replace: true });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/set validated to \{ by: null, date: null \}/);
    });
  });
});
