// Runs the committed bundle as a real child process, the way Claude Code starts it.
// `npm test` builds the bundle first.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { describe, expect, it } from 'vitest';
import { textOf } from './helpers';
import { tempProject } from './project-fixture';

const bundle = path.resolve(import.meta.dirname, '../../plugins/learning/dist/server.js');

// Only what Node needs to start. No CLAUDE_PROJECT_DIR or ROKO_LEARNING_PROJECT_DIR from the
// session that runs the tests.
const cleanEnv = (): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
};

describe('bundled server over stdio', () => {
  it.each([
    ['legacy', undefined],
    ['modern', { mode: { pin: '2026-07-28' } } as const],
  ])('answers ping in the %s era', async (era, versionNegotiation) => {
    const client = new Client({ name: 'test', version: '0.0.0' }, versionNegotiation ? { versionNegotiation } : {});
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [bundle] }));
    try {
      expect(client.getProtocolEra()).toBe(era);
      const result = await client.callTool({ name: 'ping', arguments: {} });
      expect(textOf(result)).toBe('pong');
    } finally {
      await client.close();
    }
  });

  it('writes only JSON-RPC to stdout and exits when stdin closes', async () => {
    const child = spawn(process.execPath, [bundle], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    const exited = new Promise<number | null>((resolve) => child.on('exit', resolve));
    const gotPong = new Promise<void>((resolve) => {
      child.stdout.on('data', () => {
        if (stdout.includes('"id":2')) resolve();
      });
    });

    const send = (msg: object) => child.stdin.write(`${JSON.stringify(msg)}\n`);
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'raw', version: '0.0.0' } },
    });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'ping', arguments: {} } });
    await gotPong;
    child.stdin.end();

    expect(await exited).toBe(0);
    const lines = stdout.split('\n').filter((l) => l.trim() !== '');
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines) {
      expect(JSON.parse(line)).toMatchObject({ jsonrpc: '2.0' });
    }
    const pong = lines.map((l) => JSON.parse(l)).find((m) => m.id === 2);
    expect(pong.result.content[0].text).toBe('pong');
  });

  it('finds the graphs next to the bundle and reads the project graph', async () => {
    const project = tempProject();
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [bundle],
        env: { ...cleanEnv(), ROKO_LEARNING_HOME: project.dataHome },
        cwd: project.outside,
      }),
    );
    try {
      const result = await client.callTool({
        name: 'graph_list_concepts',
        arguments: { projectRoot: project.repo, priority: 'required' },
      });
      expect(result.isError, textOf(result)).toBeFalsy();
      expect(result.structuredContent).toMatchObject({ repoRoot: project.repo, projectGraph: 'valid', count: 7 });
    } finally {
      await client.close();
      project.cleanup();
    }
  });
});
