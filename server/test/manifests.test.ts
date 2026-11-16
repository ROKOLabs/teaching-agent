import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const pluginDir = path.join(root, 'plugins/learning');
const readJson = (p: string) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

describe('plugin and marketplace manifests', () => {
  const marketplace = readJson('.claude-plugin/marketplace.json');
  const plugin = readJson('plugins/learning/.claude-plugin/plugin.json');
  const mcp = readJson('plugins/learning/.mcp.json');

  it('keeps the version only in plugin.json', () => {
    expect(plugin.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(marketplace.version).toBeUndefined();
    expect(marketplace.metadata?.version).toBeUndefined();
    for (const entry of marketplace.plugins) expect(entry.version).toBeUndefined();
  });

  it('lists the plugin under its directory', () => {
    expect(marketplace.plugins).toContainEqual(
      expect.objectContaining({ name: plugin.name, source: './plugins/learning' }),
    );
  });

  it('starts the MCP server in exec form from a file that exists', () => {
    const server = mcp.mcpServers.learning;
    expect(server.command).toBe('node');
    expect(server.args).toHaveLength(1);
    const prefix = '$' + '{CLAUDE_PLUGIN_ROOT}/'; // a literal Claude Code placeholder, not a template
    expect(server.args[0].startsWith(prefix)).toBe(true);
    const relative = server.args[0].slice(prefix.length);
    expect(fs.existsSync(path.join(pluginDir, relative))).toBe(true);
  });

  it('has no package.json in the plugin, so Claude Code runs no install in its cache', () => {
    expect(fs.existsSync(path.join(pluginDir, 'package.json'))).toBe(false);
  });
});
