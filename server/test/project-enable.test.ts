import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectIdOf } from '../src/project/project-id';
import { type Connected, connect, type Era, textOf } from './helpers';
import { FIXED_NOW, type TempProject, tempProject } from './project-fixture';

describe.each<Era>(['legacy', 'modern'])('project_enable (%s era)', (era) => {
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

  const enable = async (args: Record<string, unknown>) =>
    (await conn.client.callTool({ name: 'project_enable', arguments: args })) as {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content?: unknown;
    };

  it('creates the project folder and project.json in the data home', async () => {
    const result = await enable({ projectRoot: path.join(project.repo, 'src') });
    expect(result.isError, textOf(result)).toBeFalsy();
    const id = projectIdOf(project.repo).id;
    const folder = path.join(project.dataHome, 'projects', id);
    expect(result.structuredContent).toEqual({
      repoRoot: project.repo,
      projectId: id,
      name: 'payments-api',
      remote: null,
      folder,
      created: true,
    });
    expect(JSON.parse(fs.readFileSync(path.join(folder, 'project.json'), 'utf8'))).toEqual({
      id,
      name: 'payments-api',
      remote: null,
      enabledAt: FIXED_NOW,
    });
  });

  it('changes nothing on a second call', async () => {
    const result = await enable({ projectRoot: project.repo });
    expect(result.structuredContent).toMatchObject({ created: false });
  });

  it('asks for projectRoot when no repo is found', async () => {
    const result = await enable({});
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/Pass projectRoot/);
  });

  it('writes only inside the temp data home', () => {
    expect(fs.readdirSync(project.dataHome)).toEqual(['projects']);
  });
});
