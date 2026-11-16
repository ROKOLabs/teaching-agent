// What tools need from the outside world. createServer fills it from the process; tests pass
// their own values, so a test never depends on the session it runs in.
import path from 'node:path';

export interface ToolContext {
  /** Folder with generic/ and stacks/. */
  graphsDir: string;
  env: Record<string, string | undefined>;
  cwd: string;
}

export type ServerOptions = Partial<ToolContext>;

export function toolContext(options: ServerOptions = {}): ToolContext {
  return {
    // In the bundle this file lives in plugins/learning/dist/, next to graphs/.
    graphsDir: options.graphsDir ?? path.resolve(import.meta.dirname, '../graphs'),
    env: options.env ?? process.env,
    cwd: options.cwd ?? process.cwd(),
  };
}
