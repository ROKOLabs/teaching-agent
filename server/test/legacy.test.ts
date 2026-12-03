// Old moment and handoff files (moment kind gap, developerReasoning) still read under the new names.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readHandoff, readHandoffs } from '../src/home/handoff-store';
import { upgradeHandoff, upgradeMoment } from '../src/home/legacy';
import { readMoments } from '../src/home/work-store';

const OLD_MOMENT = {
  id: 'm1',
  at: '2026-11-02T10:00:00.000Z',
  sessionId: 's1',
  type: 'gap',
  summary: 'Did not know what an outbox is',
  conceptIds: [],
  codeRefs: [],
  stable: true,
  developerReasoning: 'Thought events were sent after commit',
};

const OLD_HANDOFF = {
  id: 's1',
  createdAt: '2026-11-02T11:00:00.000Z',
  sessionIds: ['s1'],
  workItem: null,
  source: 'moments',
  lessons: [
    {
      id: 'L1',
      kind: 'gap',
      title: 'Outbox',
      conceptIds: ['data.transactions.basics'],
      whatHappened: 'Asked what an outbox is.',
      keyPoint: 'The event row commits with the data.',
      developerReasoning: 'Thought events were sent after commit',
      codeRefs: [],
      momentIds: ['m1'],
    },
    {
      id: 'L2',
      kind: 'decision',
      title: 'One transaction',
      conceptIds: ['data.transactions.basics'],
      whatHappened: 'Chose one transaction.',
      keyPoint: 'Both writes or neither.',
      codeRefs: [],
      momentIds: [],
    },
  ],
  done: {},
};

describe('upgradeMoment', () => {
  it('renames the kind gap and developerReasoning', () => {
    expect(upgradeMoment(OLD_MOMENT)).toMatchObject({
      type: 'unknown',
      learnerReasoning: OLD_MOMENT.developerReasoning,
    });
    expect(upgradeMoment(OLD_MOMENT)).not.toHaveProperty('developerReasoning');
  });

  it('keeps learnerReasoning when both names are set, and leaves new records and non-objects alone', () => {
    expect(upgradeMoment({ ...OLD_MOMENT, learnerReasoning: 'new' })).toMatchObject({ learnerReasoning: 'new' });
    expect(upgradeMoment({ type: 'decision', summary: 'x' })).toEqual({ type: 'decision', summary: 'x' });
    expect(upgradeMoment(null)).toBeNull();
    expect(upgradeMoment('text')).toBe('text');
  });
});

describe('upgradeHandoff', () => {
  it('upgrades every lesson and nothing else', () => {
    const up = upgradeHandoff(OLD_HANDOFF) as typeof OLD_HANDOFF;
    expect(up.lessons[0]).toMatchObject({
      kind: 'unknown',
      learnerReasoning: OLD_HANDOFF.lessons[0]?.developerReasoning,
    });
    expect(up.lessons[0]).not.toHaveProperty('developerReasoning');
    expect(up.lessons[1]).toEqual(OLD_HANDOFF.lessons[1]);
    expect({ ...up, lessons: [] }).toEqual({ ...OLD_HANDOFF, lessons: [] });
  });

  it('leaves values without lessons alone', () => {
    expect(upgradeHandoff({ id: 'x' })).toEqual({ id: 'x' });
    expect(upgradeHandoff(null)).toBeNull();
  });
});

describe('readers', () => {
  const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-'));

  it('reads every old moment line, upgraded', () => {
    const dir = home();
    fs.mkdirSync(path.join(dir, 'moments'));
    const lines = [OLD_MOMENT, { ...OLD_MOMENT, id: 'm2', type: 'decision' }].map((m) => JSON.stringify(m));
    fs.writeFileSync(path.join(dir, 'moments', 's1.jsonl'), `${lines.join('\n')}\n`);
    const { moments, skipped } = readMoments(dir, 's1');
    expect(skipped).toBe(0);
    expect(moments).toHaveLength(2);
    expect(moments.map((m) => m.type)).toEqual(['unknown', 'decision']);
    expect(moments[0]?.learnerReasoning).toBe(OLD_MOMENT.developerReasoning);
  });

  it('reads an old handoff file, upgraded', () => {
    const dir = home();
    fs.mkdirSync(path.join(dir, 'handoffs'));
    fs.writeFileSync(path.join(dir, 'handoffs', 's1.json'), JSON.stringify(OLD_HANDOFF));
    const read = readHandoff(dir, 's1');
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.handoff.lessons.map((l) => l.kind)).toEqual(['unknown', 'decision']);
    expect(read.handoff.lessons[0]?.learnerReasoning).toBe(OLD_HANDOFF.lessons[0]?.developerReasoning);
    expect(readHandoffs(dir)).toMatchObject({ invalid: [], handoffs: [{ id: 's1' }] });
  });
});
