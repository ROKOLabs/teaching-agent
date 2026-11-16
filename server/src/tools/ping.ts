import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

export function registerPing(server: McpServer): void {
  server.registerTool(
    'ping',
    {
      description: 'Health check for the learning server. Returns "pong", or echoes the message when one is given.',
      inputSchema: z.object({
        message: z.string().max(1000).optional().describe('Text to echo back instead of "pong".'),
      }),
    },
    async ({ message }) => ({ content: [{ type: 'text', text: message ?? 'pong' }] }),
  );
}
