// The transcript digest on a synthetic transcript (no real session data in the repo).
import { describe, expect, it } from 'vitest';
import { digestPage, digestTranscript, repoRelative } from '../src/transcript/digest';

const ROOT = 'C:\\work\\shop';
const t = (minute: number) => `2026-11-27T10:${String(minute).padStart(2, '0')}:00.000Z`;
const user = (minute: number, content: unknown, extra: object = {}) =>
  JSON.stringify({ type: 'user', timestamp: t(minute), message: { role: 'user', content }, ...extra });
const assistant = (minute: number, content: unknown[], extra: object = {}) =>
  JSON.stringify({ type: 'assistant', timestamp: t(minute), message: { role: 'assistant', content }, ...extra });
const toolUse = (id: string, name: string, input: object) => ({ type: 'tool_use', id, name, input });

const TRANSCRIPT = [
  JSON.stringify({ type: 'queue-operation', timestamp: t(0) }),
  user(1, 'Add a refund endpoint to the payments API.'),
  user(1, '<system-reminder>noise</system-reminder>'),
  user(1, 'Caveat: meta text', { isMeta: true }),
  assistant(2, [{ type: 'text', text: `I will read the service first. ${'x'.repeat(100)}` }]),
  assistant(3, [
    toolUse('q1', 'AskUserQuestion', { questions: [{ question: 'Partial refunds?' }] }),
    toolUse('w1', 'Edit', { file_path: `${ROOT}\\.claude\\worktrees\\refund\\src\\refund.ts` }),
    toolUse('w2', 'Write', { file_path: `${ROOT}\\src\\payments\\service.ts` }),
    toolUse('w3', 'Write', { file_path: 'C:\\Users\\me\\Downloads\\notes.md' }),
    toolUse('a1', 'Agent', { description: 'Trace the payment insert' }),
    toolUse('m1', 'mcp__plugin_learning_learning__moments_record', { summary: 'skip me' }),
    toolUse('e1', 'mcp__plugin_learning_learning__evidence_record', {
      projectRoot: ROOT,
      sessionId: 's',
      conceptId: 'data.transactions.basics',
      outcome: 'correct',
    }),
  ]),
  user(4, [
    { type: 'tool_result', tool_use_id: 'q1', content: 'The user answered: "Partial refunds?"="yes, up to the total"' },
  ]),
  user(4, [{ type: 'tool_result', tool_use_id: 'w1', content: 'file updated' }]),
  assistant(5, [{ type: 'text', text: 'sidechain work' }], { isSidechain: true }),
  'not json',
  user(6, 'This session is being continued from a previous conversation…', { isCompactSummary: true }),
  user(7, '<command-message>review</command-message>\n<command-name>/review</command-name>'),
  user(8, [{ type: 'text', text: 'Why one transaction and not two?' }, { type: 'image' }]),
].join('\n');

const options = { repoRoot: ROOT, ignoreCase: true, userChars: 2000, assistantChars: 40 };

describe('digestTranscript', () => {
  it('keeps the main chain: the developer, the agent cut short, panels, learning calls and delegations', () => {
    const d = digestTranscript(TRANSCRIPT, options);
    expect(d.items.map((i) => [i.kind, i.text])).toEqual([
      ['developer', 'Add a refund endpoint to the payments API.'],
      ['agent', `I will read the service first. ${'x'.repeat(9)}…`],
      ['delegated', 'Trace the payment insert'],
      ['learning', 'evidence_record {"conceptId":"data.transactions.basics","outcome":"correct"}'],
      ['panel', 'The user answered: "Partial refunds?"="yes, up to the total"'],
      ['compacted', '[the conversation was compacted here]'],
      ['command', '/review'],
      ['developer', 'Why one transaction and not two? [image]'],
    ]);
    expect(d.editedFiles).toEqual(['src/refund.ts', 'src/payments/service.ts']);
    expect(d.skippedLines).toBe(1);
  });

  it('starts after the watermark of a resumed session', () => {
    const d = digestTranscript(TRANSCRIPT, { ...options, since: t(4) });
    expect(d.items.map((i) => i.kind)).toEqual(['compacted', 'command', 'developer']);
    expect(d.editedFiles).toEqual([]);
  });

  it('copes with an empty transcript and with lines that are not objects', () => {
    expect(digestTranscript('', options)).toEqual({ items: [], editedFiles: [], skippedLines: 0 });
    expect(digestTranscript('42\nnull\n"x"', options).skippedLines).toBe(3);
  });
});

describe('repoRelative', () => {
  it('strips a worktree prefix or the repo root, and drops paths outside the repo', () => {
    expect(repoRelative('/home/me/shop/.claude/worktrees/x/api/a.cs', null, false)).toBe('api/a.cs');
    expect(repoRelative('c:\\WORK\\shop\\api\\a.cs', ROOT, true)).toBe('api/a.cs');
    expect(repoRelative('c:\\WORK\\shop\\api\\a.cs', ROOT, false)).toBeNull();
    expect(repoRelative('C:\\work\\shopping\\a.cs', ROOT, true)).toBeNull();
  });
});

describe('digestPage', () => {
  it('pages by size with a cursor, and always gives at least one item', () => {
    const items = Array.from({ length: 5 }, (_, i) => ({ at: t(i), kind: 'agent' as const, text: 'y'.repeat(50) }));
    const first = digestPage(items, 0, 160);
    expect(first.page.split('\n')).toHaveLength(2);
    expect(first.nextCursor).toBe(2);
    const last = digestPage(items, 4, 160);
    expect(last.nextCursor).toBeNull();
    expect(digestPage(items, 0, 10).page.split('\n')).toHaveLength(1);
    expect(digestPage([], 0, 100)).toEqual({ page: '', nextCursor: null });
  });
});
