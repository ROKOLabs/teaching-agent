import os from 'node:os';
import path from 'node:path';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { ServerOptions } from '../src/context';
import { createServer } from '../src/create-server';

export type Era = 'legacy' | 'modern';

export interface Connected {
  client: Client;
  close: () => Promise<void>;
}

// Connects an in-process client to a fresh server in the given protocol era.
// legacy: the 2025 initialize handshake over an in-memory pair (2025-era only, per the SDK docs).
// modern: 2026-07-28 through createMcpHandler, served in-process via the transport's fetch option.
// Tests never use the real data home: a server without one gets a folder that doesn't exist.
const NO_DATA_HOME = path.join(os.tmpdir(), `learning-test-no-data-home-${process.pid}`);

export async function connect(era: Era, given: ServerOptions = {}): Promise<Connected> {
  const options: ServerOptions = { dataHome: NO_DATA_HOME, ...given };
  if (era === 'legacy') {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createServer(options);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return {
      client,
      close: async () => {
        await client.close();
        await server.close();
      },
    };
  }
  const handler = createMcpHandler(() => createServer(options));
  const transport = new StreamableHTTPClientTransport(new URL('http://in-process.test/mcp'), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  });
  const client = new Client(
    { name: 'test', version: '0.0.0' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } },
  );
  await client.connect(transport);
  return {
    client,
    close: async () => {
      await client.close();
      await handler.close();
    },
  };
}

export function textOf(result: { content?: unknown }): string {
  const content = result.content as Array<{ type: string; text?: string }> | undefined;
  return (content ?? [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text)
    .join('');
}
