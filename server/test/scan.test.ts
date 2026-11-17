import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseComposeServices, parseCsproj, parsePackageJson, parsePackagesConfig, scanRepo } from '../src/scan/scan';
import { type Connected, connect, type Era, textOf } from './helpers';
import { type TempProject, tempProject } from './project-fixture';

const root = path.resolve(import.meta.dirname, '../..');

describe('parsers', () => {
  it('reads target frameworks and package references from a csproj', () => {
    const csproj = `<Project Sdk="Microsoft.NET.Sdk">
      <PropertyGroup><TargetFrameworks>net8.0;netstandard2.0</TargetFrameworks></PropertyGroup>
      <ItemGroup>
        <PackageReference Include="Npgsql" Version="8.0.5" />
        <PackageReference Version="2.1.0" Include="Dapper" />
      </ItemGroup></Project>`;
    expect(parseCsproj(csproj)).toEqual({
      targetFrameworks: ['net8.0', 'netstandard2.0'],
      packages: ['Npgsql', 'Dapper'],
    });
  });

  it('reads packages.config, package.json dependencies and compose services', () => {
    expect(parsePackagesConfig('<packages><package id="NLog" version="4.7" /></packages>')).toEqual(['NLog']);
    expect(parsePackageJson('{"dependencies":{"pg":"8"},"devDependencies":{"vitest":"1"}}')).toEqual(['pg']);
    expect(parsePackageJson('not json')).toEqual([]);
    expect(parseComposeServices('services:\n  api:\n    image: x\n  db:\n    image: postgres\n')).toEqual([
      'api',
      'db',
    ]);
    expect(parseComposeServices(': bad: yaml: [')).toEqual([]);
  });
});

describe('scanRepo', () => {
  let dir: string;
  const write = (rel: string, text = '') => {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
    write('Backend/Api/Api.csproj', '<TargetFramework>net8.0</TargetFramework><PackageReference Include="Npgsql" />');
    write(
      'Backend/Worker/Worker.csproj',
      '<TargetFramework>net8.0</TargetFramework><PackageReference Include="Npgsql" />',
    );
    write('Backend/Legacy/packages.config', '<package id="Npgsql" version="4" />');
    write('Backend/App.sln');
    write('Backend/Api/Dockerfile');
    write('Backend/docker-compose.yml', 'services:\n  api: {}\n  worker: {}\n');
    write('Backend/Db/Migrations/001.sql');
    write('Web/package.json', '{"dependencies":{"@angular/core":"18"}}');
    write('tools/server/package.json', '{"dependencies":{"express":"5"}}');
    write('docs/adr/0001-use-postgres.md');
    write('README.md');
    write('Backend/Api/bin/Debug/Ignored.csproj');
    write('Web/node_modules/x/package.json', '{"dependencies":{"express":"5"}}');
    write('.git/config');
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('summarizes stacks, packages, folders, docs, migrations and compose services', () => {
    const s = scanRepo(dir);
    expect(s.truncated).toBe(false);
    expect(s.stacks).toEqual({
      dotnet: { projects: 2, solutions: 1, targetFrameworks: [{ name: 'net8.0', count: 2 }] },
      node: { packageJsons: 2, backendPackageJsons: ['tools/server/package.json'] },
    });
    expect(s.packages.nuget).toEqual([{ name: 'Npgsql', count: 3 }]);
    expect(s.packages.npm.map((p) => p.name).sort()).toEqual(['@angular/core', 'express']);
    expect(s.folders[0]).toEqual({ path: 'Backend', files: 7 });
    expect(s.docs).toEqual(['README.md', 'docs/adr/0001-use-postgres.md']);
    expect(s.migrations).toEqual(['Backend/Db/Migrations']);
    expect(s.dockerfiles).toEqual(['Backend/Api/Dockerfile', 'Backend/docker-compose.yml']);
    expect(s.composeServices).toEqual([{ file: 'Backend/docker-compose.yml', services: ['api', 'worker'] }]);
  });

  it('skips build, dependency and dot folders', () => {
    const s = scanRepo(dir);
    expect(s.filesScanned).toBe(11);
  });

  it('stops at the file limit and says so', () => {
    const s = scanRepo(dir, 5);
    expect(s).toMatchObject({ filesScanned: 5, truncated: true });
  });

  it('sees the fixtures as one dotnet and one node service', () => {
    const payments = scanRepo(path.join(root, 'fixtures/payments-api'));
    expect(payments.stacks.dotnet).toMatchObject({ projects: 1 });
    expect(payments.packages.nuget).toEqual([{ name: 'Npgsql', count: 1 }]);
    const orders = scanRepo(path.join(root, 'fixtures/orders-service'));
    expect(orders.stacks.node).toEqual({ packageJsons: 1, backendPackageJsons: ['package.json'] });
  });
});

describe.each<Era>(['legacy', 'modern'])('project_scan (%s era)', (era) => {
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

  it('scans the repo at projectRoot before the project is enabled', async () => {
    const result = await conn.client.callTool({ name: 'project_scan', arguments: { projectRoot: project.repo } });
    expect(result.isError, textOf(result)).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      repoRoot: project.repo,
      truncated: false,
      stacks: { dotnet: { projects: 1 } },
      docs: ['README.md', 'docs/adr/0003-idempotency-keys.md'],
      migrations: ['db/migrations'],
      warnings: [],
    });
  });

  it('asks for projectRoot when no repo is found', async () => {
    const result = await conn.client.callTool({ name: 'project_scan', arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/Pass projectRoot/);
  });
});
