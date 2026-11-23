// The confidence model (docs/design.md §3.3). Every rule has a test, and the worked examples of
// the design text are checked with their exact numbers.
import { describe, expect, it } from 'vitest';
import { assess, type Evidence, levelOf, nextCheckLevel, passesSpacing, success } from '../src/model/confidence';
import { MODEL } from '../src/model/config';

let clock = 0;
/** One evidence item; each call is one minute later than the previous one. */
function ev(partial: Partial<Evidence> = {}): Evidence {
  clock += 1;
  const at = new Date(Date.UTC(2026, 10, 1, 9, clock)).toISOString();
  return {
    source: 'answer',
    level: 2,
    outcome: 'correct',
    context: 'learning_session',
    at,
    day: at.slice(0, 10),
    ...partial,
  };
}
const day = (d: number) => ({ day: `2026-11-${String(d).padStart(2, '0')}` });

describe('assess: worked examples from the design', () => {
  it('1. one correct level-2 answer gives 46, familiar', () => {
    expect(assess([ev()])).toMatchObject({ confidence: 46, band: 'familiar', ceiling: 55, capReason: null });
  });

  it('2. three correct level-3 answers in one session are capped at 69 by spacing', () => {
    const out = assess([ev({ level: 3 }), ev({ level: 3 }), ev({ level: 3 })]);
    expect(out).toMatchObject({ confidence: 69, band: 'familiar', ceiling: 80, capReason: 'spacing' });
  });

  it('3. a correct level-2 answer, then a confident wrong level-3 answer gives 16, introduced', () => {
    const out = assess([ev(), ev({ level: 3, outcome: 'wrong', selfConfidence: 'high' })]);
    expect(out).toMatchObject({ confidence: 16, band: 'introduced', level: 2, nextCheckLevel: 2 });
  });
});

describe('assess: bands', () => {
  it('is not assessed without evidence', () => {
    expect(assess([])).toEqual({
      confidence: 0,
      band: 'not-assessed',
      level: 0,
      nextCheckLevel: MODEL.levels.firstCheck,
      ceiling: 0,
      capReason: null,
      evidenceCount: 0,
      lastDay: null,
    });
  });

  it('is a gap with only wrong or "I don\'t know" evidence', () => {
    expect(assess([ev({ outcome: 'wrong' }), ev({ outcome: 'dont_know' })])).toMatchObject({
      confidence: 0,
      band: 'gap',
    });
    const neverHeard = assess([ev({ source: 'self_rating', level: undefined, outcome: 'dont_know' })]);
    expect(neverHeard.band).toBe('gap');
  });

  it('shows positive evidence as at least introduced, even when later failures outweigh it', () => {
    const out = assess([
      ev({ level: 1, outcome: 'partial' }),
      ...Array.from({ length: 6 }, () => ev({ outcome: 'wrong' })),
    ]);
    expect(out.confidence).toBe(1);
    expect(out.band).toBe('introduced');
  });

  it('reaches proficient with varied, spaced level-3 evidence', () => {
    const out = assess([
      ev({ level: 2, ...day(1) }),
      ev({ level: 3, context: 'work', ...day(2) }),
      ev({ level: 3, ...day(3) }),
      ev({ level: 3, context: 'work', ...day(4) }),
    ]);
    expect(out).toMatchObject({ band: 'proficient', capReason: null });
    expect(out.confidence).toBeLessThanOrEqual(80);
  });
});

describe('assess: ceilings', () => {
  it.each([
    [1, 30],
    [2, 55],
    [3, 80],
    [4, 100],
  ])('a correct level-%i answer allows %i', (level, ceiling) => {
    expect(assess([ev({ level })]).ceiling).toBe(ceiling);
  });

  it('a partial item counts one level lower', () => {
    expect(assess([ev({ level: 3, outcome: 'partial' })]).ceiling).toBe(55);
    expect(assess([ev({ level: 1, outcome: 'partial' })]).ceiling).toBe(15);
  });

  it('applied and preceptor evidence allow 100, a self-rating 30', () => {
    expect(assess([ev({ source: 'applied', level: undefined })]).ceiling).toBe(100);
    expect(assess([ev({ source: 'preceptor', level: undefined })]).ceiling).toBe(100);
    const selfRating = assess([ev({ source: 'self_rating', level: undefined })]);
    expect(selfRating).toMatchObject({ ceiling: 30, band: 'introduced' });
  });

  it('applied evidence next to a level-2 answer lifts the ceiling to 100', () => {
    expect(assess([ev(), ev({ source: 'applied', level: undefined, context: 'work' })]).ceiling).toBe(100);
  });
});

describe('assess: limits of each evidence kind (pin the effect of the prior)', () => {
  // Many correct items with enough variety to pass the spacing gate.
  const many = (make: (i: number) => Partial<Evidence>) =>
    Array.from({ length: 40 }, (_, i) =>
      ev({ context: i % 2 ? 'work' : 'learning_session', ...day(1 + (i % 20)), ...make(i) }),
    );

  it('level 1 ≈ 28, level 2 ≈ 52, level 3 ≈ 75, level 4 ≈ 94', () => {
    expect(assess(many(() => ({ level: 1 }))).confidence).toBe(28);
    expect(assess(many(() => ({ level: 2 }))).confidence).toBe(52);
    expect(assess(many((i) => ({ level: i === 0 ? 2 : 3 }))).confidence).toBe(75);
    expect(assess(many((i) => ({ level: i === 0 ? 3 : 4 }))).confidence).toBe(94);
  });

  it('the highest success of correct items is about 0.94', () => {
    expect(success(many(() => ({})))).toBeCloseTo(0.943, 3);
  });
});

describe('assess: success', () => {
  it('a later failure outweighs an earlier pass', () => {
    const passThenFail = assess([ev(), ev({ outcome: 'wrong' })]).confidence;
    const failThenPass = assess([ev({ outcome: 'wrong' }), ev()]).confidence;
    expect(passThenFail).toBeLessThan(failThenPass);
  });

  it('a correct answer given with low self-confidence counts less', () => {
    expect(assess([ev({ selfConfidence: 'low' })]).confidence).toBeLessThan(assess([ev()]).confidence);
  });

  it('a wrong answer given with high self-confidence counts more', () => {
    const unsure = assess([ev(), ev({ outcome: 'wrong', selfConfidence: 'low' })]).confidence;
    const sure = assess([ev(), ev({ outcome: 'wrong', selfConfidence: 'high' })]).confidence;
    expect(sure).toBeLessThan(unsure);
  });

  it('orders evidence by time, not by position in the log', () => {
    const pass = ev();
    const fail = ev({ outcome: 'wrong' });
    expect(assess([fail, pass]).confidence).toBe(assess([pass, fail]).confidence);
  });
});

describe('assess: gates', () => {
  const varied = [
    ev({ level: 3, ...day(1) }),
    ev({ level: 4, context: 'work', ...day(2) }),
    ev({ level: 4, ...day(3) }),
  ];

  it('passes the spacing gate with 2 kinds, 2 contexts and 2 days', () => {
    expect(passesSpacing(varied)).toBe(true);
    expect(assess(varied).band).toBe('proficient');
  });

  it.each([
    ['one kind', varied.map((e) => ({ ...e, level: 4 }))],
    ['one context', varied.map((e) => ({ ...e, context: 'learning_session' as const }))],
    ['one day', varied.map((e) => ({ ...e, day: '2026-11-01' }))],
  ])('caps at 69 with %s', (_name, evidence) => {
    expect(assess(evidence)).toMatchObject({ confidence: 69, capReason: 'spacing' });
  });

  it('ignores self-ratings for variety', () => {
    const evidence = [
      ev({ level: 4, ...day(1) }),
      ev({ source: 'self_rating', level: undefined, context: 'onboarding', ...day(2) }),
      ev({ level: 4, ...day(3) }),
    ];
    expect(passesSpacing(evidence)).toBe(false);
  });

  it('caps onboarding-only evidence at 69', () => {
    const onboarding = varied.map((e) => ({ ...e, context: 'onboarding' as const }));
    // Spacing fails too (one context); the onboarding cap is the reason reported.
    expect(assess(onboarding)).toMatchObject({ confidence: 69, capReason: 'onboarding' });
  });
});

describe('level and next check', () => {
  it('walks the evidence: correct raises, wrong lowers to one below', () => {
    expect(levelOf([ev({ level: 3 })])).toBe(3);
    expect(levelOf([ev({ level: 3 }), ev({ level: 2, outcome: 'wrong' })])).toBe(1);
    expect(levelOf([ev({ level: 3 }), ev({ level: 4, outcome: 'dont_know' })])).toBe(3);
    expect(levelOf([ev({ level: 2, outcome: 'partial' })])).toBe(0);
  });

  it('counts applied as level 3 and preceptor as level 4', () => {
    expect(levelOf([ev({ source: 'applied', level: undefined })])).toBe(3);
    expect(levelOf([ev({ source: 'preceptor', level: undefined })])).toBe(4);
    expect(levelOf([ev({ source: 'self_rating', level: undefined })])).toBe(0);
  });

  it('moves the next check up, keeps it, or moves it down', () => {
    expect(nextCheckLevel([])).toBe(2);
    expect(nextCheckLevel([ev({ level: 2 })])).toBe(3);
    expect(nextCheckLevel([ev({ level: 4 })])).toBe(4);
    expect(nextCheckLevel([ev({ level: 3, outcome: 'partial' })])).toBe(3);
    expect(nextCheckLevel([ev({ level: 3, outcome: 'wrong' })])).toBe(2);
    expect(nextCheckLevel([ev({ level: 1, outcome: 'dont_know' })])).toBe(1);
    expect(nextCheckLevel([ev({ level: 3 }), ev({ source: 'applied', level: undefined })])).toBe(4);
  });
});

describe('weak signs from work (applied + wrong)', () => {
  const sign = () => ev({ source: 'applied', level: undefined, outcome: 'wrong', context: 'work' });

  it('lowers confidence less than a wrong answer and keeps the level', () => {
    const afterSign = assess([ev(), sign()]);
    const afterWrong = assess([ev(), ev({ level: 3, outcome: 'wrong' })]);
    expect(afterSign).toMatchObject({ confidence: 28, level: 2, nextCheckLevel: 3 });
    expect(afterSign.confidence).toBeGreaterThan(afterWrong.confidence);
  });

  it('alone leaves the concept not assessed, not a gap', () => {
    expect(assess([sign()])).toMatchObject({ confidence: 0, band: 'not-assessed', level: 0, evidenceCount: 1 });
    expect(assess([sign(), ev({ source: 'answer', outcome: 'dont_know' })]).band).toBe('gap');
  });
});
