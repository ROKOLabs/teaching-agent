// The data home (docs/design.md §4): ~/.roko-learning, or ROKO_LEARNING_HOME. A project is
// enabled when its folder exists there.
import fs from 'node:fs';
import path from 'node:path';
import type { ProjectInfo } from '../project/project-id';

export function dataHomeOf(env: Record<string, string | undefined>, homedir: string): string {
  const override = env.ROKO_LEARNING_HOME;
  return override ? path.resolve(override) : path.join(homedir, '.roko-learning');
}

export function projectDirOf(dataHome: string, projectId: string): string {
  return path.join(dataHome, 'projects', projectId);
}

export function isEnabled(dataHome: string, projectId: string): boolean {
  return fs.existsSync(projectDirOf(dataHome, projectId));
}

export interface ProjectFile {
  id: string;
  name: string;
  remote: string | null;
  enabledAt: string;
}

/** Creates the project folder and project.json. Does nothing when the folder exists. */
export function enableProject(dataHome: string, project: ProjectInfo, now: Date): { folder: string; created: boolean } {
  const folder = projectDirOf(dataHome, project.id);
  if (fs.existsSync(folder)) return { folder, created: false };
  fs.mkdirSync(folder, { recursive: true });
  const file: ProjectFile = {
    id: project.id,
    name: project.name,
    remote: project.remote,
    enabledAt: now.toISOString(),
  };
  fs.writeFileSync(path.join(folder, 'project.json'), `${JSON.stringify(file, null, 2)}\n`);
  return { folder, created: true };
}

/** The developer's local date (YYYY-MM-DD), used by the spacing rule. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
