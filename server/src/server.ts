// Entry point of the bundled stdio server (plugins/learning/dist/server.js).
// stdout carries only MCP messages. Diagnostics go to stderr.
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './create-server';

const MIN_NODE_MAJOR = 24;
const nodeMajor = Number(process.versions.node.split('.')[0]);

if (nodeMajor < MIN_NODE_MAJOR) {
  process.stderr.write(
    `roko-learning: Node ${MIN_NODE_MAJOR} or newer is required, but this is Node ${process.versions.node}. ` +
      'Install a current Node LTS and make sure it is first on PATH.\n',
  );
  process.exit(1);
}

// Serves both protocol eras: the 2025 initialize handshake and 2026-07-28 server/discover.
serveStdio(() => createServer());
