// The PreToolUse guard that keeps .learning/ written only through project_graph_write.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DENY_REASON, guardGraph, isGraphPath } from '../src/hooks/guard-graph';

const pluginDir = path.resolve(import.meta.dirname, '../../plugins/learning');
const cli = path.join(pluginDir, 'dist/cli.js');

const input = (tool: string, toolInput: Record<string, unknown>) => ({
  hook_event_name: 'PreToolUse',
  permission_mode: 'bypassPermissions',
  tool_name: tool,
  tool_input: toolInput,
});

describe('isGraphPath', () => {
  it.each([
    ['C:\\work\\repo\\.learning\\project-graph.yaml', true],
    ['C:\\work\\repo\\.learning\\areas\\payments.yaml', true],
    ['/home/dev/repo/.learning/areas/payments.yaml', true],
    ['/home/dev/repo/.learning/notes.md', true],
    ['.learning/project-graph.yaml', true],
    ['C:/work/repo/src/Program.cs', false],
    ['/home/dev/repo/.learning', false],
    ['/home/dev/repo/.learning-old/project-graph.yaml', false],
    ['/home/dev/repo/docs/learning/x.md', false],
  ])('%s → %s', (filePath, expected) => {
    expect(isGraphPath(filePath)).toBe(expected);
  });
});

describe('guardGraph', () => {
  it('denies the file tools under .learning/', () => {
    for (const [tool, field] of [
      ['Write', 'file_path'],
      ['Edit', 'file_path'],
      ['MultiEdit', 'file_path'],
      ['NotebookEdit', 'notebook_path'],
    ] as const) {
      const out = guardGraph(input(tool, { [field]: '/repo/.learning/areas/a.yaml' }));
      expect(out?.hookSpecificOutput, tool).toEqual({
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: DENY_REASON,
      });
    }
  });

  it('lets other paths and other tools through', () => {
    expect(guardGraph(input('Write', { file_path: '/repo/src/a.cs' }))).toBeNull();
    expect(guardGraph(input('Read', { file_path: '/repo/.learning/project-graph.yaml' }))).toBeNull();
    expect(guardGraph(input('Bash', { command: 'cat .learning/project-graph.yaml' }))).toBeNull();
  });

  it('lets malformed input through without throwing', () => {
    for (const bad of [null, 'text', 42, {}, { tool_name: 'Write' }, input('Write', { file_path: 7 })]) {
      expect(guardGraph(bad)).toBeNull();
    }
  });
});

describe('cli.js guard-graph', () => {
  const run = (stdin: string, command = 'guard-graph') =>
    spawnSync(process.execPath, [cli, command], { input: stdin, encoding: 'utf8' });

  it('prints the deny decision and exits 0', () => {
    const r = run(JSON.stringify(input('Write', { file_path: 'C:\\repo\\.learning\\areas\\a.yaml', content: 'x' })));
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
  });

  it('prints nothing for other paths', () => {
    const r = run(JSON.stringify(input('Edit', { file_path: 'C:\\repo\\src\\a.cs' })));
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
  });

  it('exits 0 on bad input and unknown commands, with a line on stderr', () => {
    for (const r of [run('not json'), run('{}', 'no-such-command')]) {
      expect(r.status).toBe(0);
      expect(r.stdout).toBe('');
      expect(r.stderr).toMatch(/^roko-learning cli: /);
    }
  });
});

describe('hooks.json', () => {
  it('runs the guard before every file tool, in exec form', () => {
    const hooks = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hooks/hooks.json'), 'utf8')).hooks;
    const [entry] = hooks.PreToolUse;
    expect(entry.matcher.split('|')).toEqual(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
    expect(entry.hooks).toEqual([
      expect.objectContaining({
        type: 'command',
        command: 'node',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's placeholder, not a template.
        args: ['${CLAUDE_PLUGIN_ROOT}/dist/cli.js', 'guard-graph'],
      }),
    ]);
  });
});
