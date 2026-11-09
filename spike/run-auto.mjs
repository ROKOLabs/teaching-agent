#!/usr/bin/env node
// M0 spike: runs the non-interactive Claude Code experiment matrix and prints a summary.
// Usage: node spike/run-auto.mjs [--only case1,case2] [--installed]
//   --installed   use the installed learning-probe plugin instead of --plugin-dir spike/plugin
// Needs a signed-in `claude` CLI. Child sessions may call only the probe tool and the Skill tool.
// Each case writes probe logs to <out>/<case>/ via PROBE_LOG_DIR; the summary goes to <out>/results.json.

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const args = process.argv.slice(2);
const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? args[onlyIdx + 1].split(',') : null;
const installed = args.includes('--installed');
const defaultPluginDir = path.join(here, 'plugin');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = path.join(os.tmpdir(), `m0-spike-${process.platform}-${stamp}`);
fs.mkdirSync(out, { recursive: true });

// Only the probe tool and skills are allowed in child sessions.
const ALLOWED = ['mcp__plugin_learning-probe_probe__whereami', 'mcp__probe__whereami', 'Skill'];

function cleanEnv(extra) {
  // Drop variables inherited from a parent Claude Code session so the child behaves
  // like a session the developer starts in a fresh terminal.
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(CLAUDE|ANTHROPIC|MCP_|OTEL)/.test(k)) continue;
    env[k] = v;
  }
  return { ...env, ...extra };
}

function readLogs(dir) {
  const logs = {};
  if (!fs.existsSync(dir)) return logs;
  for (const f of fs.readdirSync(dir)) {
    logs[f] = fs
      .readFileSync(path.join(dir, f), 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  }
  return logs;
}

function runClaude(name, { cwd, prompt, model = 'haiku', extraArgs = [], killAfterMs = null, pluginDir = defaultPluginDir }) {
  const logDir = path.join(out, name);
  fs.mkdirSync(logDir, { recursive: true });
  const cli = ['-p', prompt, '--allowedTools', ALLOWED.join(','), '--output-format', 'stream-json', '--verbose'];
  if (model) cli.push('--model', model);
  if (!installed) cli.push('--plugin-dir', pluginDir);
  cli.push(...extraArgs);
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn('claude', cli, { cwd, env: cleanEnv({ PROBE_LOG_DIR: logDir }), stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    let killed = false;
    if (killAfterMs) {
      setTimeout(() => {
        killed = true;
        if (process.platform === 'win32') {
          try {
            execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
          } catch {}
        } else child.kill('SIGKILL');
      }, killAfterMs);
    }
    const timer = setTimeout(() => child.kill(), 180_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      setTimeout(() => resolve({ name, cwd, code, killed, ms: Date.now() - t0, stdout, stderr, logs: readLogs(logDir) }), killAfterMs ? 3000 : 500);
    });
  });
}

const whereamiPrompt =
  'Call the whereami tool of the probe MCP server with no arguments. Then reply with only the value of resolution.chosen.gitTop and nothing else.';

function parseStream(stdout) {
  const toolUses = [];
  const toolNames = [];
  let result = null;
  let init = null;
  for (const line of stdout.split('\n')) {
    if (!line.startsWith('{')) continue;
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      continue;
    }
    if (m.type === 'system' && m.subtype === 'init') init = m;
    if (m.type === 'result') result = m;
    for (const c of m?.message?.content ?? []) {
      if (c.type === 'tool_use') toolUses.push({ name: c.name, input: c.input });
    }
  }
  for (const t of init?.tools ?? []) if (/whereami|probe/i.test(t)) toolNames.push(t);
  return {
    toolUses,
    probeToolNames: toolNames,
    plugins: init?.plugins ?? null,
    skills: init?.skills?.filter((s) => /probe/.test(s)) ?? null,
    slashCommands: init?.slash_commands?.filter((s) => /probe/.test(s)) ?? null,
    reply: typeof result?.result === 'string' ? result.result.slice(0, 400) : null,
    permissionDenials: result?.permission_denials ?? null,
  };
}

function summarize(r) {
  const servers = Object.keys(r.logs)
    .filter((f) => f.includes('-server-'))
    .map((f) => {
      const recs = r.logs[f];
      const s = recs.find((x) => x.kind === 'startup')?.startup;
      const init = recs.find((x) => x.kind === 'initialize');
      const who = recs.find((x) => x.kind === 'whereami');
      return {
        pid: s?.pid,
        ppid: s?.ppid,
        cwd: s?.cwd,
        CLAUDE_PROJECT_DIR: s?.env?.CLAUDE_PROJECT_DIR ?? null,
        CLAUDE_PLUGIN_ROOT: s?.env?.CLAUDE_PLUGIN_ROOT ?? null,
        CLAUDE_PLUGIN_DATA: s?.env?.CLAUDE_PLUGIN_DATA ?? null,
        expandedRoot: s?.env?.PROBE_EXPANDED_PLUGIN_ROOT ?? null,
        expandedData: s?.env?.PROBE_EXPANDED_PLUGIN_DATA ?? null,
        markerFound: s?.markerViaImportMeta?.exists ?? null,
        firstMethod: recs.find((x) => x.kind === 'raw')?.msg?.method ?? null,
        protocolVersion: init?.protocolVersion ?? null,
        roots: recs.find((x) => x.kind === 'roots_response')?.roots?.map((x) => x.uri) ?? null,
        whereamiArgs: who?.args ?? null,
        resolved: who?.report?.resolution?.chosen ?? null,
        exit: recs.find((x) => x.kind === 'exit')?.reason ?? null,
      };
    });
  const hooks = {};
  for (const [f, recs] of Object.entries(r.logs)) {
    if (!f.includes('-hook-')) continue;
    hooks[f.replace(/^claude-hook-|\.jsonl$/g, '')] = recs.map((h) => ({
      variant: h.variant,
      reason: h.input?.reason ?? h.input?.source ?? null,
      cwd: h.cwd,
      inputKeys: h.input ? Object.keys(h.input) : null,
      transcriptExists: h.transcript?.exists ?? null,
      transcriptSize: h.transcript?.size ?? null,
      nodeUptimeMs: h.nodeUptimeMs,
      pluginRoot: h.env?.CLAUDE_PLUGIN_ROOT ?? null,
      pluginData: h.env?.CLAUDE_PLUGIN_DATA ?? null,
      projectDir: h.env?.CLAUDE_PROJECT_DIR ?? null,
    }));
  }
  return { name: r.name, cwd: r.cwd, exitCode: r.code, killed: r.killed, ms: r.ms, stderr: r.stderr.trim().slice(0, 400), ...parseStream(r.stdout), servers, hooks };
}

const mkTemp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

const cases = {
  'repo-root': () => runClaude('repo-root', { cwd: repo, prompt: whereamiPrompt }),
  subdir: () => runClaude('subdir', { cwd: path.join(repo, 'spike'), prompt: whereamiPrompt }),
  'non-git': () => runClaude('non-git', { cwd: mkTemp('m0-nongit-'), prompt: whereamiPrompt }),
  'add-dir': () => runClaude('add-dir', { cwd: mkTemp('m0-adddir-'), prompt: whereamiPrompt, extraArgs: ['--add-dir', repo] }),
  'explicit-arg': () =>
    runClaude('explicit-arg', {
      cwd: mkTemp('m0-explicit-'),
      prompt: `Call the whereami tool of the probe MCP server with projectRoot set to "${path.join(repo, 'spike')}". Reply with only resolution.chosen.source and resolution.chosen.gitTop.`,
    }),
  worktree: async () => {
    const wt = path.join(mkTemp('m0-wt-'), 'wt');
    execFileSync('git', ['-C', repo, 'worktree', 'add', '--detach', wt], { stdio: 'ignore' });
    try {
      return await runClaude('worktree', { cwd: wt, prompt: whereamiPrompt });
    } finally {
      execFileSync('git', ['-C', repo, 'worktree', 'remove', '--force', wt], { stdio: 'ignore' });
    }
  },
  'path-with-spaces': async () => {
    if (installed) return null;
    const dir = path.join(mkTemp('m0-space-'), 'plugin with spaces');
    fs.cpSync(defaultPluginDir, dir, { recursive: true });
    return runClaude('path-with-spaces', { cwd: repo, prompt: whereamiPrompt, pluginDir: dir });
  },
  concurrent: () =>
    Promise.all([
      runClaude('concurrent-a', { cwd: repo, prompt: whereamiPrompt }),
      runClaude('concurrent-b', { cwd: repo, prompt: whereamiPrompt }),
    ]),
  'hard-kill': () =>
    runClaude('hard-kill', {
      cwd: repo,
      prompt: 'Call the whereami tool of the probe MCP server, then write a 1500-word essay about the history of relational databases.',
      killAfterMs: 15_000,
    }),
  'skill-manual-namespaced': () => runClaude('skill-manual-namespaced', { cwd: repo, prompt: '/learning-probe:probe-manual' }),
  'skill-manual-bare': () => runClaude('skill-manual-bare', { cwd: repo, prompt: '/probe-manual' }),
  'skill-auto': async () => {
    const prompts = [
      ['yes', 'What color is a zebraffe?'],
      ['yes', 'My kid asked me about the zebraffe and its color. What should I say?'],
      ['yes', 'Quick one: zebraffe color?'],
      ['yes', 'Describe the colors of a zebraffe.'],
      ['yes', 'Is a zebraffe striped or something else?'],
      ['no', 'What color is a zebra?'],
      ['no', 'Report the plugin root of the learning-probe plugin.'],
    ];
    const runs = [];
    for (const [i, [kind, p]] of prompts.entries()) {
      // Default model: auto-invocation is a model behavior, so test it on the model developers use.
      runs.push(await runClaude(`skill-auto-${i}-${kind}`, { cwd: repo, prompt: p, model: null }));
    }
    return runs;
  },
};

const results = [];
for (const [name, fn] of Object.entries(cases)) {
  if (only && !only.includes(name)) continue;
  process.stderr.write(`running ${name}...\n`);
  const r = await fn();
  if (!r) continue;
  for (const x of [r].flat()) results.push(summarize(x));
}

let claudeVersion = null;
try {
  claudeVersion = execFileSync('claude', ['--version'], { env: cleanEnv({}) }).toString().trim();
} catch {}
const report = { platform: process.platform, node: process.version, claudeVersion, installed, outDir: out, results };
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.stderr.write(`\nresults: ${path.join(out, 'results.json')}\n`);
