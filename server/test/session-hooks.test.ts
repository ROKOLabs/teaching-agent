// The SessionStart and SessionEnd hooks: queue the session and inject the capture reminder, only
// in an enabled project.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { toolContext } from '../src/context';
import { enableProject, projectDirOf } from '../src/home/data-home';
import { foldSessions, PENDING_SESSIONS_FILE, readSessionEvents } from '../src/home/session-queue';
import { captureReminder, REMINDER_ENV, sessionEnded, sessionStarted } from '../src/hooks/session-hooks';
import { projectIdOf } from '../src/project/project-id';
import { FIXED_NOW, type TempProject, tempProject } from './project-fixture';

const pluginDir = path.resolve(import.meta.dirname, '../../plugins/learning');
const cli = path.join(pluginDir, 'dist/cli.js');
const SESSION = '3f2a9c1b-0d4e-4c1a-9b7e-2f1d0c3b4a5e';

let project: TempProject;
afterEach(() => project?.cleanup());

const startInput = (cwd: string, extra: Record<string, unknown> = {}) => ({
  hook_event_name: 'SessionStart',
  session_id: SESSION,
  transcript_path: `/t/${SESSION}.jsonl`,
  cwd,
  source: 'startup',
  ...extra,
});

function enabled(): { ctx: ReturnType<typeof toolContext>; dir: string } {
  project = tempProject('payments-api');
  const info = projectIdOf(project.repo);
  enableProject(project.dataHome, info, new Date(FIXED_NOW));
  return { ctx: toolContext(project.options), dir: projectDirOf(project.dataHome, info.id) };
}

describe('sessionStarted', () => {
  it('does nothing in a project that is not enabled', () => {
    project = tempProject('payments-api');
    expect(sessionStarted(startInput(project.repo), toolContext(project.options))).toBeNull();
    expect(fs.existsSync(path.join(project.dataHome, 'projects'))).toBe(false);
  });

  it('queues the session and injects the reminder in an enabled project', () => {
    const { ctx, dir } = enabled();
    expect(sessionStarted(startInput(path.join(project.repo, 'src')), ctx)).toEqual({
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: captureReminder(SESSION) },
    });
    expect(readSessionEvents(dir).events).toEqual([
      {
        event: 'started',
        sessionId: SESSION,
        transcriptPath: `/t/${SESSION}.jsonl`,
        cwd: path.join(project.repo, 'src'),
        source: 'startup',
        reminded: true,
        at: FIXED_NOW,
      },
    ]);
    expect(captureReminder(SESSION)).toContain(`sessionId ${SESSION}`);
    expect(captureReminder(SESSION).length).toBeLessThan(800);
    expect(captureReminder(SESSION)).toMatch(
      /While learning:onboard, learning:learn, learning:project-graph or learning:walkthrough runs, .* skip capture until it ends/,
    );
  });

  it(`queues without a reminder when ${REMINDER_ENV}=off`, () => {
    const { ctx, dir } = enabled();
    expect(sessionStarted(startInput(project.repo), { ...ctx, env: { [REMINDER_ENV]: 'OFF' } })).toBeNull();
    expect(readSessionEvents(dir).events[0]).toMatchObject({ event: 'started', reminded: false });
  });

  it('ignores bad input', () => {
    const { ctx, dir } = enabled();
    for (const bad of [null, 'x', {}, startInput(project.repo, { session_id: '../x' }), { session_id: SESSION }]) {
      expect(sessionStarted(bad, ctx)).toBeNull();
    }
    expect(fs.existsSync(path.join(dir, PENDING_SESSIONS_FILE))).toBe(false);
  });
});

describe('sessionEnded', () => {
  it('closes the queued session in an enabled project', () => {
    const { ctx, dir } = enabled();
    sessionStarted(startInput(project.repo), ctx);
    expect(sessionEnded({ session_id: SESSION, cwd: project.repo, reason: 'clear' }, ctx)).toBeNull();
    expect(foldSessions(readSessionEvents(dir).events)).toMatchObject([{ sessionId: SESSION, endReason: 'clear' }]);
  });

  it('does nothing in a project that is not enabled', () => {
    project = tempProject('payments-api');
    sessionEnded({ session_id: SESSION, cwd: project.repo, reason: 'other' }, toolContext(project.options));
    expect(fs.existsSync(path.join(project.dataHome, 'projects'))).toBe(false);
  });
});

describe('cli.js session hooks', () => {
  const run = (command: string, input: unknown, dataHome: string) =>
    spawnSync(process.execPath, [cli, command], {
      input: JSON.stringify(input),
      encoding: 'utf8',
      env: { ...process.env, ROKO_LEARNING_HOME: dataHome, CLAUDE_PROJECT_DIR: '' },
    });

  it('starts and ends a session end to end, within a generous time limit', () => {
    const { dir } = enabled();
    const begin = performance.now();
    const started = run('session-started', startInput(project.repo), project.dataHome);
    const ms = performance.now() - begin;
    console.log(`cli.js session-started: ${ms.toFixed(0)} ms`);
    expect(started.status).toBe(0);
    expect(JSON.parse(started.stdout).hookSpecificOutput.additionalContext).toBe(captureReminder(SESSION));
    expect(ms).toBeLessThan(2000);

    const ended = run('session-ended', { session_id: SESSION, cwd: project.repo, reason: 'other' }, project.dataHome);
    expect(ended.status).toBe(0);
    expect(ended.stdout).toBe('');
    expect(foldSessions(readSessionEvents(dir).events)).toMatchObject([{ starts: 1, endReason: 'other' }]);
  });

  it('exits 0 with a line on stderr when the input is not JSON', () => {
    project = tempProject('payments-api');
    const result = spawnSync(process.execPath, [cli, 'session-started'], { input: 'not json', encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/^roko-learning cli: /);
  });
});

describe('hooks.json', () => {
  it('runs the session hooks on every source, in exec form', () => {
    const hooks = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hooks/hooks.json'), 'utf8')).hooks;
    for (const [event, command] of [
      ['SessionStart', 'session-started'],
      ['SessionEnd', 'session-ended'],
    ]) {
      expect(hooks[event as string], event).toEqual([
        {
          hooks: [
            {
              type: 'command',
              command: 'node',
              // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's placeholder, not a template.
              args: ['${CLAUDE_PLUGIN_ROOT}/dist/cli.js', command],
              timeout: 10,
            },
          ],
        },
      ]);
    }
  });
});
