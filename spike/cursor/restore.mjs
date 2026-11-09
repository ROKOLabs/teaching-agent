#!/usr/bin/env node
// Undoes apply.mjs: restores ~/.cursor/mcp.json from the backup and deletes ~/.cursor/hooks.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cursorDir = path.join(os.homedir(), '.cursor');
const mcpPath = path.join(cursorDir, 'mcp.json');
const backupPath = path.join(cursorDir, 'mcp.json.learning-probe-backup');
const hooksPath = path.join(cursorDir, 'hooks.json');

if (!fs.existsSync(backupPath)) {
  console.error('No backup found; nothing to restore.');
  process.exit(1);
}
const backup = fs.readFileSync(backupPath, 'utf8');
if (backup === '__NO_FILE__') fs.rmSync(mcpPath, { force: true });
else fs.writeFileSync(mcpPath, backup);
fs.rmSync(backupPath);
const hooks = fs.existsSync(hooksPath) ? JSON.parse(fs.readFileSync(hooksPath, 'utf8')) : null;
if (hooks && JSON.stringify(hooks).includes('probe-hook')) fs.rmSync(hooksPath);
else if (hooks) console.error(`${hooksPath} does not look like the probe file; left in place.`);
console.log('Restored Cursor config.');
