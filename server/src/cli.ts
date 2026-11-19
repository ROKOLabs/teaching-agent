// Entry point of the bundled hook CLI (plugins/learning/dist/cli.js): `node cli.js <command>`
// with the hook input on stdin. Soft mode (CLAUDE.md constraint 5): on any error it writes a
// line to stderr and exits 0, so a hook never fails the session.
import { allowTools } from './hooks/allow-tools';
import { guardGraph } from './hooks/guard-graph';

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

const COMMANDS: Record<string, (input: unknown) => unknown> = {
  'allow-tools': allowTools,
  'guard-graph': guardGraph,
};

async function main(): Promise<void> {
  const name = process.argv[2] ?? '';
  const command = COMMANDS[name];
  if (!command) {
    process.stderr.write(`roko-learning cli: unknown command "${name}"\n`);
    return;
  }
  const output = command(JSON.parse(await readStdin()));
  if (output) process.stdout.write(`${JSON.stringify(output)}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`roko-learning cli: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 0;
});
