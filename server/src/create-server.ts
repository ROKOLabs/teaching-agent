import { McpServer } from '@modelcontextprotocol/server';
import { registerPing } from './tools/ping';
import { PLUGIN_VERSION } from './version';

// Builds a fresh server with every tool registered. It must have no side effects: a 2026-era
// client can start a second copy of the server only to probe its protocol era.
export function createServer(): McpServer {
  const server = new McpServer({ name: 'learning', version: PLUGIN_VERSION });
  registerPing(server);
  return server;
}
