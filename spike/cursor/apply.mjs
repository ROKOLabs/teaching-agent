#!/usr/bin/env node
// Adds the learning-probe MCP server to ~/.cursor/mcp.json and creates ~/.cursor/hooks.json.
// Backs up mcp.json first. Refuses to run if hooks.json already exists (we would lose user hooks).
// Undo with restore.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cursorDir = path.join(os.homedir(), '.cursor');
const mcpPath = path.join(cursorDir, 'mcp.json');
const backupPath = path.join(cursorDir, 'mcp.json.learning-probe-backup');
const hooksPath = path.join(cursorDir, 'hooks.json');
const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugin');
const server = path.join(pluginDir, 'probe-server', 'server.mjs');
const hook = path.join(pluginDir, 'probe-hook', 'hook.mjs');

if (fs.existsSync(hooksPath)) {
  console.error(`${hooksPath} already exists. Merge the probe hooks by hand; not touching it.`);
  process.exit(1);
}
if (fs.existsSync(backupPath)) {
  console.error(`${backupPath} exists. Run restore.mjs first.`);
  process.exit(1);
}

const original = fs.existsSync(mcpPath) ? fs.readFileSync(mcpPath, 'utf8') : null;
if (original !== null) fs.writeFileSync(backupPath, original);
else fs.writeFileSync(backupPath, '__NO_FILE__');

const mcp = original ? JSON.parse(original) : { mcpServers: {} };
mcp.mcpServers ??= {};
mcp.mcpServers['learning-probe'] = {
  command: 'node',
  args: [server],
  env: { PROBE_AGENT: 'cursor', PROBE_WORKSPACE: '${workspaceFolder}' },
};
fs.writeFileSync(mcpPath, JSON.stringify(mcp, null, 2) + '\n');

const cmd = (variant) => `node "${hook}" cursor ${variant}`;
const hooks = {
  version: 1,
  hooks: {
    sessionStart: [{ command: cmd('sessionStart') }],
    sessionEnd: [{ command: cmd('sessionEnd') }],
    stop: [{ command: cmd('stop') }],
  },
};
fs.writeFileSync(hooksPath, JSON.stringify(hooks, null, 2) + '\n');
console.log(`Patched ${mcpPath} (backup: ${backupPath}) and created ${hooksPath}.`);
