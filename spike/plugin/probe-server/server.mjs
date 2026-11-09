#!/usr/bin/env node
// M0 spike probe: a zero-dependency stdio MCP server (raw JSON-RPC, newline-delimited).
// It records how the client starts it (cwd, env, argv), which protocol era the client speaks,
// what roots the client exposes, and how a project root can be resolved.
// Logs go to $PROBE_LOG_DIR or ~/.roko-learning-spike/logs. Never write to stdout except JSON-RPC.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const startedAt = new Date().toISOString();
const agent = process.env.PROBE_AGENT || 'unknown';
const logDir = process.env.PROBE_LOG_DIR || path.join(os.homedir(), '.roko-learning-spike', 'logs');
const logFile = path.join(logDir, `${agent}-server-${process.pid}.jsonl`);

function safeEnv() {
  const out = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!/^(CLAUDE|CURSOR|CODEX|PROBE|MCP|VSCODE)_|^(PWD|INIT_CWD|HOME|USERPROFILE)$/.test(k)) continue;
    out[k] = /TOKEN|KEY|SECRET|PASSWORD|AUTH|EMAIL|UUID|ACCOUNT|ORGANIZATION|SOCKET/i.test(k) ? '<redacted>' : v;
  }
  out.PATH_has_node_dir = (process.env.PATH || process.env.Path || '')
    .split(path.delimiter)
    .some((p) => p && fs.existsSync(path.join(p, process.platform === 'win32' ? 'node.exe' : 'node')));
  return out;
}

function log(kind, data) {
  try {
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(logFile, JSON.stringify({ t: new Date().toISOString(), kind, ...data }) + '\n');
  } catch {
    // never fail the server because of logging
  }
}

function gitTop(start) {
  if (!start) return null;
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir; // .git is a dir, or a file in worktrees
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function uriToPath(uri) {
  try {
    return fileURLToPath(uri);
  } catch {
    return null;
  }
}

const here = path.dirname(fileURLToPath(import.meta.url));
const markerPath = path.resolve(here, '..', 'graphs', 'marker.yaml');

const startup = {
  pid: process.pid,
  ppid: process.ppid,
  cwd: process.cwd(),
  cwdGitTop: gitTop(process.cwd()),
  execPath: process.execPath,
  argv: process.argv,
  platform: process.platform,
  serverFile: fileURLToPath(import.meta.url),
  markerViaImportMeta: { path: markerPath, exists: fs.existsSync(markerPath) },
  env: safeEnv(),
};
log('startup', { startup });

const state = {
  rawMessages: [],
  protocolVersion: null,
  clientInfo: null,
  clientCapabilities: null,
  roots: null,
  rootsError: null,
  rootsRequests: 0,
  listChangedCount: 0,
};

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

let rootsReqId = 0;
function requestRoots() {
  rootsReqId += 1;
  state.rootsRequests += 1;
  const id = `roots-${rootsReqId}`;
  log('roots_request', { id });
  send({ jsonrpc: '2.0', id, method: 'roots/list' });
}

function resolveProject(arg) {
  const candidates = [
    ['projectRoot argument', arg],
    ['CLAUDE_PROJECT_DIR', process.env.CLAUDE_PROJECT_DIR],
    ['CURSOR_PROJECT_DIR', process.env.CURSOR_PROJECT_DIR],
    ['first MCP root', state.roots?.[0]?.uri ? uriToPath(state.roots[0].uri) : null],
    ['server cwd', process.cwd()],
  ];
  const tried = candidates.map(([source, value]) => ({ source, value: value || null, gitTop: gitTop(value) }));
  const chosen = tried.find((c) => c.gitTop) || null;
  return { chosen, tried };
}

const whereamiTool = {
  name: 'whereami',
  description:
    'Spike probe. Returns how this MCP server was started (cwd, env, roots, protocol) and which project root it resolves. Pass projectRoot with the absolute path of your current working directory when asked to.',
  inputSchema: {
    type: 'object',
    properties: { projectRoot: { type: 'string', description: 'Absolute path of the current project or working directory.' } },
  },
};

function handleRequest(msg) {
  const { id, method, params } = msg;
  switch (method) {
    case 'initialize': {
      state.protocolVersion = params?.protocolVersion ?? null;
      state.clientInfo = params?.clientInfo ?? null;
      state.clientCapabilities = params?.capabilities ?? null;
      log('initialize', { protocolVersion: state.protocolVersion, clientInfo: state.clientInfo, capabilities: state.clientCapabilities });
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'learning-probe', version: '0.0.1' },
        },
      });
    }
    case 'ping':
      return send({ jsonrpc: '2.0', id, result: {} });
    case 'tools/list':
      return send({ jsonrpc: '2.0', id, result: { tools: [whereamiTool] } });
    case 'tools/call': {
      if (params?.name !== 'whereami') {
        return send({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool ${params?.name}` } });
      }
      const resolution = resolveProject(params?.arguments?.projectRoot);
      const report = {
        startup,
        protocolVersion: state.protocolVersion,
        clientInfo: state.clientInfo,
        clientCapabilities: state.clientCapabilities,
        roots: state.roots,
        rootsError: state.rootsError,
        listChangedCount: state.listChangedCount,
        resolution,
        firstMessages: state.rawMessages.map((m) => m.method ?? `response:${m.id}`),
      };
      log('whereami', { args: params?.arguments ?? null, report });
      return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(report, null, 2) }] } });
    }
    default:
      log('unknown_method', { method });
      return send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

function handleNotification(msg) {
  if (msg.method === 'notifications/initialized') {
    log('initialized', {});
    if (state.clientCapabilities?.roots) requestRoots();
    else log('roots_not_declared', {});
  } else if (msg.method === 'notifications/roots/list_changed') {
    state.listChangedCount += 1;
    log('roots_list_changed', {});
    requestRoots();
  } else {
    log('notification', { method: msg.method });
  }
}

function handleResponse(msg) {
  if (typeof msg.id === 'string' && msg.id.startsWith('roots-')) {
    if (msg.error) state.rootsError = msg.error;
    else state.roots = msg.result?.roots ?? null;
    log('roots_response', { id: msg.id, roots: state.roots, error: msg.error ?? null });
  } else {
    log('response', { msg });
  }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let nl;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch (e) {
      log('parse_error', { line: line.slice(0, 500) });
      continue;
    }
    if (state.rawMessages.length < 20) {
      state.rawMessages.push(msg);
      log('raw', { msg });
    }
    try {
      if (msg.method && msg.id !== undefined) handleRequest(msg);
      else if (msg.method) handleNotification(msg);
      else handleResponse(msg);
    } catch (e) {
      log('handler_error', { error: String(e?.stack || e) });
    }
  }
});

function onExit(reason) {
  log('exit', { reason, uptimeMs: Math.round(process.uptime() * 1000), startedAt });
}
process.stdin.on('end', () => {
  onExit('stdin_end');
  process.exit(0);
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    onExit(sig);
    process.exit(0);
  });
}
