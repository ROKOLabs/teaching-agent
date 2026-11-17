// A bounded, read-only summary of a repo for drafting its project graph (docs/design.md §3.2).
// Large repos are not read whole: the walk skips build and dependency folders, stops at
// MAX_FILES, and reads only manifests and compose files.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

export const MAX_FILES = 50_000;
const MAX_MANIFEST_BYTES = 1_000_000;
const LIST_LIMIT = 50;
const PACKAGE_LIMIT = 40;

/** Folder names the walk never enters (compared in lower case). Dot folders are skipped too. */
export const SKIP_DIRS = new Set([
  'node_modules',
  'bin',
  'obj',
  'dist',
  'build',
  'out',
  'packages',
  'coverage',
  'target',
  'vendor',
  'testresults',
  '__pycache__',
  'venv',
]);

/** npm packages that mark a package.json as a backend service. */
export const NODE_BACKEND_PACKAGES = new Set([
  'express',
  '@nestjs/core',
  'fastify',
  'koa',
  '@hapi/hapi',
  'pg',
  'mysql2',
  'mongodb',
  'mongoose',
  'prisma',
  '@prisma/client',
  'typeorm',
  'sequelize',
  'knex',
  'kafkajs',
  'amqplib',
  'bullmq',
  'ioredis',
  'redis',
]);

export interface Counted {
  name: string;
  count: number;
}

export interface ScanSummary {
  filesScanned: number;
  /** True when the walk stopped at MAX_FILES. */
  truncated: boolean;
  stacks: {
    dotnet: { projects: number; solutions: number; targetFrameworks: Counted[] };
    node: { packageJsons: number; backendPackageJsons: string[] };
  };
  packages: { nuget: Counted[]; npm: Counted[] };
  folders: Array<{ path: string; files: number }>;
  docs: string[];
  migrations: string[];
  dockerfiles: string[];
  composeServices: Array<{ file: string; services: string[] }>;
}

export function parseCsproj(text: string): { targetFrameworks: string[]; packages: string[] } {
  const targetFrameworks = [...text.matchAll(/<TargetFrameworks?>([^<]+)<\/TargetFrameworks?>/g)].flatMap((m) =>
    (m[1] ?? '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const packages = [...text.matchAll(/<PackageReference\s+[^>]*Include="([^"]+)"/g)].map((m) => m[1] ?? '');
  return { targetFrameworks, packages: packages.filter(Boolean) };
}

/** Packages of a legacy packages.config. */
export function parsePackagesConfig(text: string): string[] {
  return [...text.matchAll(/<package\s+[^>]*id="([^"]+)"/g)].map((m) => m[1] ?? '').filter(Boolean);
}

/** Runtime dependencies of a package.json (not devDependencies). */
export function parsePackageJson(text: string): string[] {
  try {
    const json = JSON.parse(text) as { dependencies?: Record<string, string> };
    return Object.keys(json.dependencies ?? {});
  } catch {
    return [];
  }
}

export function parseComposeServices(text: string): string[] {
  try {
    const doc = YAML.parse(text) as { services?: Record<string, unknown> } | null;
    return Object.keys(doc?.services ?? {});
  } catch {
    return [];
  }
}

const isDocDir = (segment: string) => /^(docs?|adrs?|decisions|architecture)$/i.test(segment);
const isCompose = (name: string) => /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/i.test(name);
const isDockerfile = (name: string) => /^dockerfile(\..+)?$/i.test(name) || /\.dockerfile$/i.test(name);

function top(counts: Map<string, number>, limit: number): Counted[] {
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

function readSmall(file: string): string | null {
  try {
    if (fs.statSync(file).size > MAX_MANIFEST_BYTES) return null;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

/** Walks the repo at root and returns the summary. Reads only manifests and compose files. */
export function scanRepo(root: string, maxFiles = MAX_FILES): ScanSummary {
  const frameworks = new Map<string, number>();
  const nuget = new Map<string, number>();
  const npm = new Map<string, number>();
  const folderFiles = new Map<string, number>();
  const docs: string[] = [];
  const migrations: string[] = [];
  const dockerfiles: string[] = [];
  const composeServices: ScanSummary['composeServices'] = [];
  const backendPackageJsons: string[] = [];
  let projects = 0;
  let solutions = 0;
  let packageJsons = 0;
  let files = 0;
  let truncated = false;

  const stack: string[] = [''];
  while (stack.length > 0 && !truncated) {
    const rel = stack.pop() ?? '';
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name.toLowerCase())) continue;
        if (/migration/i.test(entry.name) && migrations.length < LIST_LIMIT) migrations.push(relPath);
        stack.push(relPath);
        continue;
      }
      if (!entry.isFile()) continue;
      files++;
      if (files > maxFiles) {
        truncated = true;
        files = maxFiles;
        break;
      }
      const segments = relPath.split('/');
      if (segments.length > 1) bump(folderFiles, segments[0] ?? '');
      if (segments.length > 2) bump(folderFiles, `${segments[0]}/${segments[1]}`);

      const name = entry.name;
      const lower = name.toLowerCase();
      const full = path.join(root, relPath);
      if (lower.endsWith('.csproj')) {
        projects++;
        const text = readSmall(full);
        if (text) {
          const parsed = parseCsproj(text);
          for (const f of parsed.targetFrameworks) bump(frameworks, f);
          for (const p of parsed.packages) bump(nuget, p);
        }
      } else if (lower.endsWith('.sln') || lower.endsWith('.slnx')) {
        solutions++;
      } else if (lower === 'packages.config') {
        const text = readSmall(full);
        if (text) for (const p of parsePackagesConfig(text)) bump(nuget, p);
      } else if (lower === 'package.json') {
        packageJsons++;
        const text = readSmall(full);
        const deps = text ? parsePackageJson(text) : [];
        for (const d of deps) bump(npm, d);
        if (deps.some((d) => NODE_BACKEND_PACKAGES.has(d)) && backendPackageJsons.length < LIST_LIMIT) {
          backendPackageJsons.push(relPath);
        }
      } else if (isCompose(name)) {
        const text = readSmall(full);
        const services = text ? parseComposeServices(text) : [];
        if (composeServices.length < 20) composeServices.push({ file: relPath, services });
        if (dockerfiles.length < LIST_LIMIT) dockerfiles.push(relPath);
      } else if (isDockerfile(name)) {
        if (dockerfiles.length < LIST_LIMIT) dockerfiles.push(relPath);
      } else if (lower.endsWith('.md') && docs.length < LIST_LIMIT) {
        if (
          segments.slice(0, -1).some(isDocDir) ||
          /^adr[-_]?\d/i.test(name) ||
          (lower === 'readme.md' && segments.length <= 2)
        ) {
          docs.push(relPath);
        }
      }
    }
  }

  return {
    filesScanned: files,
    truncated,
    stacks: {
      dotnet: { projects, solutions, targetFrameworks: top(frameworks, PACKAGE_LIMIT) },
      node: { packageJsons, backendPackageJsons },
    },
    packages: { nuget: top(nuget, PACKAGE_LIMIT), npm: top(npm, PACKAGE_LIMIT) },
    folders: top(folderFiles, LIST_LIMIT).map(({ name, count }) => ({ path: name, files: count })),
    docs: docs.sort(),
    migrations: migrations.sort(),
    dockerfiles: dockerfiles.sort(),
    composeServices,
  };
}
