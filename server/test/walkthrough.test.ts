// The pure parts of the change walkthrough: ticket keys, branch and session matching, files to
// concepts, and the branches of a transcript file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { MergedConcept } from '../src/graph/model';
import { branchMatches, matchSession, ticketKeys } from '../src/model/walkthrough';
import { conceptsByFile } from '../src/model/work';
import { branchOfLine, transcriptBranches } from '../src/transcript/branches';

describe('ticketKeys', () => {
  it('finds keys in branch names and free-text work items', () => {
    expect(ticketKeys('mryabov/RV-25625')).toEqual(['RV-25625']);
    expect(ticketKeys('mryabov/RV-25625-be')).toEqual(['RV-25625']);
    expect(ticketKeys('PR 32778 / RV-25567 review')).toEqual(['RV-25567']);
    expect(ticketKeys('VTA-2860-2861 client questions')).toEqual(['VTA-2860']);
    expect(ticketKeys('closing-costs-bulk-upsert')).toEqual([]);
    expect(ticketKeys('Notification center concept')).toEqual([]);
  });
});

describe('branchMatches', () => {
  it('takes the branch and its <branch>-<suffix> sub-branches, nothing else', () => {
    expect(branchMatches('mryabov/RV-25625', 'mryabov/RV-25625')).toBe(true);
    expect(branchMatches('mryabov/RV-25625-be', 'mryabov/RV-25625')).toBe(true);
    expect(branchMatches('mryabov/RV-256250', 'mryabov/RV-25625')).toBe(false);
    expect(branchMatches('master', 'mryabov/RV-25625')).toBe(false);
  });
});

describe('matchSession', () => {
  const branch = 'dev/PAY-7';
  it('matches by branch first, then by a ticket key in a work item', () => {
    expect(matchSession({ branch, sessionBranches: ['main', 'dev/PAY-7'], workItems: [] })).toBe('branch');
    expect(matchSession({ branch, sessionBranches: ['main'], workItems: ['PR 12 / PAY-7 review'] })).toBe('workItem');
    expect(matchSession({ branch, sessionBranches: ['dev/PAY-8'], workItems: ['PAY-8'] })).toBeNull();
  });
  it('never matches by work item for a branch without a ticket key', () => {
    expect(matchSession({ branch: 'feature/refunds', sessionBranches: [], workItems: ['refunds'] })).toBeNull();
  });
});

describe('conceptsByFile', () => {
  const concept = (id: string, pointers: string[], extra: Partial<MergedConcept> = {}): MergedConcept => ({
    id,
    name: id,
    area: 'project',
    topic: 'payments',
    summary: '',
    prerequisites: [],
    can: [],
    resources: [],
    stacks: [],
    stackNotes: [],
    pointers,
    domain: false,
    priority: null,
    layer: 'project',
    source: 'x.yaml',
    draft: false,
    ...extra,
  });
  const concepts = [
    concept('project.payments.folder', ['src/Payments']),
    concept('project.payments.service', ['src/Payments/PaymentService.cs'], { priority: 'required' }),
    concept('data.transactions.basics', ['src/Payments'], { layer: 'generic', topic: null }),
  ];

  it('maps a file to the project concepts whose pointers cover it, required first', () => {
    const [service, web] = conceptsByFile(concepts, ['src/Payments/PaymentService.cs', 'web/app.ts'], false);
    expect(service?.concepts.map((c) => c.id)).toEqual(['project.payments.service', 'project.payments.folder']);
    expect(web?.concepts).toEqual([]);
  });

  it('compares case by the platform rule', () => {
    expect(conceptsByFile(concepts, ['SRC/payments/x.cs'], true)[0]?.concepts).toHaveLength(1);
    expect(conceptsByFile(concepts, ['SRC/payments/x.cs'], false)[0]?.concepts).toHaveLength(0);
  });
});

describe('transcript branches', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roko-branches-'));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name: string, lines: string[]) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, lines.join('\n'));
    return file;
  };
  const entry = (gitBranch?: string, text = 'x') =>
    JSON.stringify({ type: 'user', ...(gitBranch === undefined ? {} : { gitBranch }), message: { content: text } });

  it('reads the branch of one line, and none from a line without one', () => {
    expect(branchOfLine(entry('dev/PAY-7'))).toBe('dev/PAY-7');
    expect(branchOfLine(entry(undefined))).toBeNull();
    expect(branchOfLine(entry(''))).toBeNull();
    expect(branchOfLine(entry('feature/"quoted"'))).toBe('feature/"quoted"');
  });

  it('lists every branch in order of first use, also after a first entry without one', () => {
    const file = write('a.jsonl', [entry(undefined), entry('main'), entry('main'), entry('dev/PAY-7'), 'not json']);
    expect(transcriptBranches(file)).toEqual(['main', 'dev/PAY-7']);
  });

  it('stops at the first branch the caller wants', () => {
    const file = write('b.jsonl', [entry('dev/PAY-7'), entry('main')]);
    expect(transcriptBranches(file, (b) => b === 'dev/PAY-7')).toEqual(['dev/PAY-7']);
  });

  it('reads a line longer than one chunk', () => {
    const file = write('c.jsonl', [entry('main', 'é'.repeat(700_000)), entry('dev/PAY-7')]);
    expect(transcriptBranches(file)).toEqual(['main', 'dev/PAY-7']);
  });

  it('gives null for a missing file', () => {
    expect(transcriptBranches(path.join(dir, 'missing.jsonl'))).toBeNull();
  });
});
