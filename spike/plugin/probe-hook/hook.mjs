#!/usr/bin/env node
// M0 spike probe: a hook command that records its stdin JSON and environment.
// Usage: node hook.mjs <agent> <variant>   e.g. node hook.mjs claude exec
// Always exits 0 and prints nothing for Claude Code (stdout of SessionStart becomes context).
// For Cursor it prints "{}" because Cursor hooks read JSON from stdout.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const t0 = Date.now();
const agent = process.argv[2] || 'unknown';
const variant = process.argv[3] || 'default';
const logDir = process.env.PROBE_LOG_DIR || path.join(os.homedir(), '.roko-learning-spike', 'logs');

function safeEnv() {
  const out = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!/^(CLAUDE|CURSOR|CODEX|PROBE)_|^(PWD)$/.test(k)) continue;
    out[k] = /TOKEN|KEY|SECRET|PASSWORD|AUTH|EMAIL|UUID|ACCOUNT|ORGANIZATION|SOCKET/i.test(k) ? '<redacted>' : v;
  }
  return out;
}

function fileInfo(p) {
  if (!p) return null;
  try {
    const s = fs.statSync(p);
    return { path: p, exists: true, size: s.size, mtime: s.mtime.toISOString() };
  } catch {
    return { path: p, exists: false };
  }
}

function finish(raw) {
  let input = null;
  try {
    input = raw ? JSON.parse(raw) : null;
  } catch {
    input = { unparsed: raw.slice(0, 2000) };
  }
  const event = input?.hook_event_name || 'unknown-event';
  const record = {
    t: new Date().toISOString(),
    agent,
    variant,
    event,
    pid: process.pid,
    ppid: process.ppid,
    cwd: process.cwd(),
    argv: process.argv,
    input,
    transcript: fileInfo(input?.transcript_path),
    envTranscript: fileInfo(process.env.CURSOR_TRANSCRIPT_PATH),
    env: safeEnv(),
    nodeUptimeMs: Math.round(process.uptime() * 1000),
    handlerMs: Date.now() - t0,
  };
  try {
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, `${agent}-hook-${event}.jsonl`), JSON.stringify(record) + '\n');
  } catch {
    // soft mode: never fail
  }
  if (agent === 'cursor') process.stdout.write('{}\n');
  process.exit(0);
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => finish(raw));
process.stdin.on('error', () => finish(raw));
// Safety net: if stdin never closes, record what we have after 1 s.
setTimeout(() => finish(raw), 1000).unref();
