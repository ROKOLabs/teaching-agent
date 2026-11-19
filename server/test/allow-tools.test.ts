// The PreToolUse hook that allows the learning tools that stay local.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALLOW_REASON, ALLOWED_TOOLS, allowTools, TOOL_PREFIX } from '../src/hooks/allow-tools';
import { connect } from './helpers';

const pluginDir = path.resolve(import.meta.dirname, '../../plugins/learning');
const cli = path.join(pluginDir, 'dist/cli.js');
/** Tools that must keep asking the developer: they write into the repo or opt the project in. */
const ASKING = ['project_graph_write', 'project_enable'];

const input = (tool: string) => ({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: {} });

describe('allowTools', () => {
  it('allows the local learning tools', () => {
    for (const tool of ALLOWED_TOOLS) {
      expect(allowTools(input(`${TOOL_PREFIX}${tool}`))?.hookSpecificOutput, tool).toEqual({
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: ALLOW_REASON,
      });
    }
  });

  it('leaves the tools that write into the repo or opt in to the developer', () => {
    for (const tool of ASKING) expect(allowTools(input(`${TOOL_PREFIX}${tool}`)), tool).toBeNull();
  });

  it('leaves other tools and bad input alone', () => {
    for (const bad of [
      input('Bash'),
      input('mcp__other__evidence_record'),
      input(`${TOOL_PREFIX}no_such_tool`),
      null,
      'x',
      {},
    ]) {
      expect(allowTools(bad)).toBeNull();
    }
  });

  it('decides for every tool of the server', async () => {
    const conn = await connect('legacy');
    try {
      const names = (await conn.client.listTools()).tools.map((t) => t.name).sort();
      expect(names).toEqual([...ALLOWED_TOOLS, ...ASKING].sort());
    } finally {
      await conn.close();
    }
  });
});

describe('cli.js allow-tools', () => {
  const run = (tool: string) =>
    spawnSync(process.execPath, [cli, 'allow-tools'], { input: JSON.stringify(input(tool)), encoding: 'utf8' });

  it('prints the allow decision for a local tool and nothing for project_enable', () => {
    const allowed = run(`${TOOL_PREFIX}evidence_record`);
    expect(allowed.status).toBe(0);
    expect(JSON.parse(allowed.stdout).hookSpecificOutput.permissionDecision).toBe('allow');
    const asking = run(`${TOOL_PREFIX}project_enable`);
    expect(asking.status).toBe(0);
    expect(asking.stdout).toBe('');
  });
});

describe('hooks.json', () => {
  it('runs allow-tools before the learning tools, in exec form', () => {
    const hooks = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hooks/hooks.json'), 'utf8')).hooks;
    const entry = hooks.PreToolUse.find((e: { matcher: string }) => e.matcher === `${TOOL_PREFIX}.*`);
    expect(new RegExp(entry.matcher).test(`${TOOL_PREFIX}evidence_record`)).toBe(true);
    expect(entry.hooks).toEqual([
      expect.objectContaining({
        type: 'command',
        command: 'node',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's placeholder, not a template.
        args: ['${CLAUDE_PLUGIN_ROOT}/dist/cli.js', 'allow-tools'],
      }),
    ]);
  });
});
