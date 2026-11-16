import { McpServer } from '@modelcontextprotocol/server';
import { type ServerOptions, toolContext } from './context';
import { registerGraphGetConcept } from './tools/graph-get-concept';
import { registerGraphListConcepts } from './tools/graph-list-concepts';
import { registerPing } from './tools/ping';
import { registerProjectGraphStatus } from './tools/project-graph-status';
import { registerProjectGraphValidate } from './tools/project-graph-validate';
import { PLUGIN_VERSION } from './version';

// Builds a fresh server with every tool registered. It must have no side effects: a 2026-era
// client can start a second copy of the server only to probe its protocol era.
export function createServer(options: ServerOptions = {}): McpServer {
  const ctx = toolContext(options);
  const server = new McpServer({ name: 'learning', version: PLUGIN_VERSION });
  registerPing(server);
  registerGraphListConcepts(server, ctx);
  registerGraphGetConcept(server, ctx);
  registerProjectGraphStatus(server, ctx);
  registerProjectGraphValidate(server, ctx);
  return server;
}
