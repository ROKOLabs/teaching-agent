// walkthrough_context, session_digest from the start, and walkthrough feedback, against the
// payments-api fixture with synthetic transcripts, in both protocol eras.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectDirOf } from '../src/home/data-home';
import { readFeedback, writeHandoff } from '../src/home/handoff-store';
import { appendSessionEvent } from '../src/home/session-queue';
import { appendMoment, type Moment, momentsFileOf } from '../src/home/work-store';
import { projectIdOf } from '../src/project/project-id';
import { type Connected, connect, type Era, textOf } from './helpers';
import { FIXED_NOW, type TempProject, tempProject } from './project-fixture';

type Result = { isError?: boolean; structuredContent?: Record<string, unknown>; content?: unknown };
const MIN = 60_000;
const at = (minutesBeforeNow: number) => new Date(Date.parse(FIXED_NOW) - minutesBeforeNow * MIN).toISOString();
const BRANCH = 'dev/PAY-7';
const ids = {
  onBranch: 'aaaa-1',
  subBranch: 'bbbb-2',
  byWorkItem: 'cccc-3',
  other: 'dddd-4',
  noMoments: 'eeee-5',
  otherWorkOnBranch: 'gggg-7',
  current: 'ffff-6',
};

const moment = (sessionId: string, minutesBeforeNow: number, extra: Partial<Moment> = {}): Moment => ({
  id: `${sessionId}-${minutesBeforeNow}`,
  at: at(minutesBeforeNow),
  sessionId,
  type: 'decision',
  summary: 'Kept the key insert and the payment insert in one transaction.',
  conceptIds: [],
  codeRefs: ['src/Payments/PaymentService.cs:40'],
  stable: true,
  ...extra,
});

describe.each<Era>(['legacy', 'modern'])('walkthrough tools (%s era)', (era) => {
  let project: TempProject;
  let conn: Connected;

  beforeAll(async () => {
    project = tempProject('payments-api');
    conn = await connect(era, project.options);
  });
  afterAll(async () => {
    await conn.close();
    project.cleanup();
  });

  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await conn.client.callTool({ name, arguments: { projectRoot: project.repo, ...args } })) as Result;
  const okCall = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await call(name, args);
    expect(result.isError, textOf(result)).toBeFalsy();
    // biome-ignore lint/suspicious/noExplicitAny: tests read nested tool output freely
    return result.structuredContent as Record<string, any>;
  };
  const dir = () => projectDirOf(project.dataHome, projectIdOf(project.repo).id);

  /** A transcript on the given branches, one user entry per branch, then an edit. */
  const transcript = (name: string, branches: Array<string | undefined>) => {
    const file = path.join(project.outside, `${name}.jsonl`);
    const lines: object[] = branches.map((gitBranch, i) => ({
      type: 'user',
      timestamp: at(500 - i),
      ...(gitBranch === undefined ? {} : { gitBranch }),
      message: { content: `Message ${i} of ${name}.` },
    }));
    lines.push({
      type: 'assistant',
      timestamp: at(400),
      gitBranch: branches.at(-1),
      message: {
        content: [
          { type: 'text', text: 'Editing the service.' },
          {
            type: 'tool_use',
            id: 't1',
            name: 'Edit',
            input: { file_path: path.join(project.repo, 'src', 'Payments', 'PaymentService.cs') },
          },
        ],
      },
    });
    fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
    return file;
  };
  const started = (sessionId: string, minutesBeforeNow: number, transcriptPath: string | null) =>
    appendSessionEvent(dir(), {
      event: 'started',
      sessionId,
      transcriptPath,
      cwd: project.repo,
      source: 'startup',
      reminded: true,
      at: at(minutesBeforeNow),
    });

  it('needs an enabled project', async () => {
    const result = await call('walkthrough_context', { files: ['src/Payments/PaymentService.cs'] });
    expect(result.isError).toBe(true);
  });

  it('maps files to concepts and leaves the rest unmapped, with no overview area', async () => {
    await okCall('project_enable');
    const out = await okCall('walkthrough_context', {
      files: [path.join(project.repo, 'src', 'Payments', 'PaymentService.cs'), 'web/app.ts', 'src/Workers'],
    });
    const service = out.files.find((f: { file: string }) => f.file === 'src/Payments/PaymentService.cs');
    expect(service.areas).toEqual(['payments']);
    expect(service.concepts.map((c: { id: string }) => c.id)).toContain('project.payments.idempotency-keys');
    expect(service.concepts[0]).toMatchObject({ band: 'not-assessed', pathStatus: expect.any(String) });
    expect(out.files.map((f: { file: string }) => f.file)).toContain('src/Workers');
    expect(out.unmapped).toEqual(['web/app.ts']);
    expect(out.overview).toBe(false);
    expect(out.flow).toEqual([]);
    expect(out.areas.map((a: { id: string }) => a.id)).toEqual(['payments', 'settlement']);
    expect(out.sessions).toEqual([]);
  });

  it("finds the change's sessions by branch, sub-branch and ticket key, and nothing else", async () => {
    started(ids.onBranch, 600, transcript('on-branch', [undefined, 'main', BRANCH]));
    // Written before the glossary rename: the moment kind gap and developerReasoning.
    const { learnerReasoning: _, ...old } = moment(ids.onBranch, 450, { type: 'unknown' });
    const oldLine = { ...old, type: 'gap', developerReasoning: 'One transaction or a half-written refund.' };
    fs.mkdirSync(path.dirname(momentsFileOf(dir(), ids.onBranch)), { recursive: true });
    fs.appendFileSync(
      momentsFileOf(dir(), ids.onBranch),
      `${JSON.stringify(oldLine)}
`,
    );
    appendMoment(dir(), moment(ids.onBranch, 440, { stable: false, summary: 'Trying a retry loop.' }));
    started(ids.subBranch, 300, transcript('sub-branch', [`${BRANCH}-be`]));
    appendMoment(dir(), moment(ids.subBranch, 290));
    started(ids.byWorkItem, 200, transcript('by-work-item', ['main']));
    appendMoment(dir(), moment(ids.byWorkItem, 190, { workItem: 'PR 12 / PAY-7 review' }));
    started(ids.otherWorkOnBranch, 150, transcript('other-work', [BRANCH]));
    appendMoment(dir(), moment(ids.otherWorkOnBranch, 140, { workItem: 'Notification center concept' }));
    started(ids.other, 100, transcript('other', ['dev/PAY-8']));
    appendMoment(dir(), moment(ids.other, 90, { workItem: 'PAY-8' }));
    started(ids.noMoments, 80, transcript('no-moments', [BRANCH]));
    started(ids.current, 10, transcript('current', [BRANCH]));
    appendMoment(dir(), moment(ids.current, 5));
    writeHandoff(dir(), {
      id: 'hand-1',
      createdAt: at(50),
      sessionIds: [ids.onBranch],
      workItem: null,
      source: 'transcript',
      lessons: [
        {
          id: 'L1',
          kind: 'decision',
          title: 'Why one transaction',
          conceptIds: ['data.transactions.basics'],
          whatHappened: 'The refund and its key are written together.',
          keyPoint: 'A transaction makes both writes happen or neither.',
          codeRefs: ['src/Payments/PaymentService.cs:40'],
          momentIds: [],
        },
      ],
      done: {},
    });

    const out = await okCall('walkthrough_context', {
      files: ['src/Payments/PaymentService.cs'],
      branch: BRANCH,
      sessionId: ids.current,
    });
    const byId = Object.fromEntries(out.sessions.map((s: { sessionId: string }) => [s.sessionId, s]));
    expect(out.sessions.map((s: { sessionId: string }) => s.sessionId)).toEqual([
      ids.onBranch,
      ids.subBranch,
      ids.byWorkItem,
    ]);
    expect(byId[ids.onBranch]).toMatchObject({
      matchedBy: 'branch',
      transcript: 'present',
      editedFiles: ['src/Payments/PaymentService.cs'],
      unstableMoments: 1,
    });
    expect(byId[ids.onBranch].moments).toHaveLength(1);
    expect(byId[ids.onBranch].moments[0]).toMatchObject({
      type: 'unknown',
      learnerReasoning: 'One transaction or a half-written refund.',
    });
    expect(byId[ids.onBranch].lessons).toEqual([
      expect.objectContaining({ handoffId: 'hand-1', lessonId: 'L1', taught: false, learnerReasoning: null }),
    ]);
    expect(byId[ids.subBranch].matchedBy).toBe('branch');
    expect(byId[ids.byWorkItem].matchedBy).toBe('workItem');
    expect(out.sessionsWithoutMoments).toBe(1);
  });

  it('gives no sessions without a branch', async () => {
    const out = await okCall('walkthrough_context', { files: ['src/Payments/PaymentService.cs'] });
    expect(out.sessions).toEqual([]);
  });

  it('gives the overview area as the request flow once the project has one', async () => {
    const learning = path.join(project.repo, '.learning');
    const root = path.join(learning, 'project-graph.yaml');
    fs.writeFileSync(
      root,
      fs
        .readFileSync(root, 'utf8')
        .replace(
          'areas:\n',
          'areas:\n  - id: overview\n    name: Overview\n    summary: How the payments API is organized.\n',
        ),
    );
    fs.writeFileSync(
      path.join(learning, 'areas', 'overview.yaml'),
      [
        'area: overview',
        'validated: { by: null, date: null }',
        'concepts:',
        '  - id: project.overview.request-flow',
        '    name: One payment request',
        '    summary: A request goes from the controller to PaymentService and then to Postgres.',
        '    buildsOn: [architecture.web.request-lifecycle]',
        '    pointers: [src/Payments/PaymentService.cs]',
        '',
      ].join('\n'),
    );
    const out = await okCall('walkthrough_context', { files: ['web/app.ts'] });
    expect(out.overview).toBe(true);
    expect(out.flow).toEqual([
      expect.objectContaining({ id: 'project.overview.request-flow', pointers: ['src/Payments/PaymentService.cs'] }),
    ]);
    expect(out.areas[0].id).toBe('overview');
  });

  it('digests a consolidated session from the start when asked', async () => {
    appendSessionEvent(dir(), {
      event: 'consolidated',
      sessionId: ids.onBranch,
      handoffId: 'hand-1',
      through: at(440),
      at: at(50),
    });
    const after = await okCall('session_digest', { sessionId: ids.onBranch });
    expect(after.moments).toEqual([]);
    expect(after.page).not.toContain('Message 0 of on-branch');
    const whole = await okCall('session_digest', { sessionId: ids.onBranch, from: 'start' });
    expect(whole.moments).toHaveLength(2);
    expect(whole.page).toContain('Message 0 of on-branch');
    expect(whole.editedFiles).toEqual(['src/Payments/PaymentService.cs']);
  });

  it('records feedback on a walkthrough, and wants a target', async () => {
    await okCall('feedback_record', { walkthrough: BRANCH, rating: 'useful', note: 'Clear order.' });
    expect(readFeedback(dir()).feedback.at(-1)).toMatchObject({ walkthrough: BRANCH, rating: 'useful' });
    const none = await call('feedback_record', { rating: 'ok' });
    expect(none.isError).toBe(true);
    expect(textOf(none)).toContain('walkthrough for a change walkthrough');
  });
});
