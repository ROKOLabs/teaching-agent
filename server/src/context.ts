// What tools need from the outside world. createServer fills it from the process; tests pass
// their own values, so a test never depends on the session it runs in.
import os from 'node:os';
import path from 'node:path';
import { dataHomeOf } from './home/data-home';

export interface ToolContext {
  /** Folder with generic/ and stacks/. */
  graphsDir: string;
  env: Record<string, string | undefined>;
  cwd: string;
  /** The data home (docs/design.md §4). */
  dataHome: string;
  now: () => Date;
}

export type ServerOptions = Partial<ToolContext>;

export function toolContext(options: ServerOptions = {}): ToolContext {
  const env = options.env ?? process.env;
  return {
    // In the bundle this file lives in plugins/learning/dist/, next to graphs/.
    graphsDir: options.graphsDir ?? path.resolve(import.meta.dirname, '../graphs'),
    env,
    cwd: options.cwd ?? process.cwd(),
    dataHome: options.dataHome ?? dataHomeOf(env, os.homedir()),
    now: options.now ?? (() => new Date()),
  };
}
