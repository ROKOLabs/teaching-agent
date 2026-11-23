// The confidence model (docs/design.md §3.3) as pure functions over one concept's evidence.
// Confidence = ceiling × success, then the spacing and onboarding gates. Numbers: ./config.ts.
import { MODEL } from './config';
import type { EvidenceRecord } from './evidence';

export const BANDS = ['not-assessed', 'gap', 'introduced', 'familiar', 'proficient'] as const;
export type Band = (typeof BANDS)[number];

/** The fields the model reads. Stored records have more. */
export type Evidence = Pick<
  EvidenceRecord,
  'source' | 'level' | 'outcome' | 'selfConfidence' | 'context' | 'at' | 'day'
>;

export interface Assessment {
  confidence: number;
  band: Band;
  /** 0–4: the level the developer has shown, walking the evidence in time order. */
  level: number;
  /** The level of the next check (1–4). */
  nextCheckLevel: number;
  /** The highest confidence the evidence kinds allow (0 when nothing is correct or partial). */
  ceiling: number;
  /** Which gate held the confidence below the ceiling × success value, if any. */
  capReason: 'spacing' | 'onboarding' | null;
  evidenceCount: number;
  lastDay: string | null;
}

const isPositive = (e: Evidence) => e.outcome === 'correct' || e.outcome === 'partial';
const isNegative = (e: Evidence) => e.outcome === 'wrong' || e.outcome === 'dont_know';

/**
 * A sign of a wrong understanding seen in work (docs/design.md §3.3): low weight, no level change,
 * not a check for onboarding, and on its own no `gap`.
 */
export const isWeakSign = (e: Pick<Evidence, 'source' | 'outcome'>) => e.source === 'applied' && e.outcome === 'wrong';

/** Oldest first; records with the same time keep their order in the log. */
export function chronological<T extends Pick<Evidence, 'at'>>(evidence: readonly T[]): T[] {
  return evidence
    .map((e, i) => ({ e, i, t: Date.parse(e.at) }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map((x) => x.e);
}

/** The ceiling one item allows: 0 for wrong and "I don't know". */
export function itemCeiling(e: Evidence): number {
  if (!isPositive(e)) return 0;
  const table = e.outcome === 'correct' ? MODEL.ceilings : MODEL.partialCeilings;
  if (e.source === 'answer') return table.answer[(e.level ?? 1) as 1 | 2 | 3 | 4];
  return table[e.source];
}

function itemScore(e: Evidence): number {
  if (e.outcome === 'correct' && e.selfConfidence === 'low') return MODEL.lowConfidenceCorrectScore;
  return MODEL.outcomeScore[e.outcome];
}

function itemWeight(e: Evidence, ageRank: number): number {
  const misconception = e.outcome === 'wrong' && e.selfConfidence === 'high' ? MODEL.misconceptionWeight : 1;
  const source = isWeakSign(e) ? MODEL.appliedWrongWeight : MODEL.sourceWeight[e.source];
  return source * MODEL.ageDecay ** ageRank * misconception;
}

/** Weighted share of good outcomes, newest first, with a prior item that scores 0. */
export function success(ordered: readonly Evidence[]): number {
  let weighted = 0;
  let total = MODEL.priorWeight;
  ordered
    .slice()
    .reverse()
    .forEach((e, rank) => {
      const w = itemWeight(e, rank);
      weighted += w * itemScore(e);
      total += w;
    });
  return weighted / total;
}

/** The kind of evidence for the spacing gate: the level for answers, else the source. */
const kindOf = (e: Evidence) => (e.source === 'answer' ? `answer-${e.level}` : e.source);

export function passesSpacing(ordered: readonly Evidence[]): boolean {
  const correct = ordered.filter((e) => e.outcome === 'correct' && e.source !== 'self_rating');
  const { minKinds, minContexts, minDays } = MODEL.spacing;
  return (
    new Set(correct.map(kindOf)).size >= minKinds &&
    new Set(correct.map((e) => e.context)).size >= minContexts &&
    new Set(correct.map((e) => e.day)).size >= minDays
  );
}

export function levelOf(ordered: readonly Evidence[]): number {
  let level = 0;
  for (const e of ordered) {
    if (isWeakSign(e)) continue;
    const at =
      e.source === 'answer'
        ? e.level
        : e.source === 'applied'
          ? MODEL.levels.applied
          : e.source === 'preceptor'
            ? (e.level ?? MODEL.levels.preceptorDefault)
            : undefined;
    if (at === undefined) continue;
    if (e.outcome === 'correct') level = Math.max(level, at);
    else if (isNegative(e)) level = Math.min(level, at - 1);
  }
  return Math.max(0, level);
}

export function nextCheckLevel(ordered: readonly Evidence[]): number {
  const last = ordered.filter((e) => e.source === 'answer').at(-1);
  if (!last?.level) return MODEL.levels.firstCheck;
  const { max } = MODEL.levels;
  if (last.outcome === 'correct') return Math.min(max, last.level + 1);
  if (last.outcome === 'partial') return last.level;
  return Math.max(1, last.level - 1);
}

export function bandOf(confidence: number, ordered: readonly Evidence[]): Band {
  if (ordered.every(isWeakSign)) return 'not-assessed';
  if (!ordered.some(isPositive)) return 'gap';
  const { familiarMin, proficientMin } = MODEL.bands;
  if (confidence >= proficientMin) return 'proficient';
  if (confidence >= familiarMin) return 'familiar';
  return 'introduced';
}

/** Everything the harness knows about one concept, computed from its evidence. */
export function assess(evidence: readonly Evidence[]): Assessment {
  const ordered = chronological(evidence);
  const ceiling = Math.max(0, ...ordered.map(itemCeiling));
  let raw = ceiling * success(ordered);
  let capReason: Assessment['capReason'] = null;

  // The onboarding cap is the more specific reason, so it is checked first.
  const onboardingOnly = ordered.length > 0 && ordered.every((e) => e.context === 'onboarding');
  if (raw > MODEL.gatedCap && onboardingOnly) {
    raw = MODEL.gatedCap;
    capReason = 'onboarding';
  } else if (raw >= MODEL.bands.proficientMin && !passesSpacing(ordered)) {
    raw = Math.min(raw, MODEL.gatedCap);
    capReason = 'spacing';
  }

  // Positive evidence never rounds down to "no confidence": it shows at least "introduced".
  const confidence = ceiling > 0 ? Math.max(MODEL.bands.introducedMin, Math.round(raw)) : 0;
  return {
    confidence,
    band: bandOf(confidence, ordered),
    level: levelOf(ordered),
    nextCheckLevel: nextCheckLevel(ordered),
    ceiling,
    capReason,
    evidenceCount: ordered.length,
    lastDay: ordered.at(-1)?.day ?? null,
  };
}
