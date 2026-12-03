// Every number of the confidence model (docs/design.md §3.3). Initial values, tuned in the pilot.
// Change them here only; tests in server/test/confidence.test.ts pin their effect.

export const MODEL = {
  /** The highest confidence a correct item allows, by source (and by level for answers). */
  ceilings: {
    answer: { 1: 30, 2: 55, 3: 80, 4: 100 },
    applied: 100,
    preceptor: 100,
    self_rating: 30,
  },
  /** The same for a partial item: one level lower. */
  partialCeilings: {
    answer: { 1: 15, 2: 30, 3: 55, 4: 80 },
    applied: 80,
    preceptor: 80,
    self_rating: 15,
  },
  /** How much each outcome counts toward success (0–1). */
  outcomeScore: { correct: 1, partial: 0.5, wrong: 0, dont_know: 0 },
  /** A correct answer given with low self-confidence may be a guess. */
  lowConfidenceCorrectScore: 0.75,
  sourceWeight: { answer: 1, applied: 1.5, preceptor: 2, self_rating: 0.5 },
  /** A weak sign: an `applied` + `wrong` record, a sign of a wrong understanding seen in work. */
  appliedWrongWeight: 0.5,
  /** The newest item weighs 1, each older one this factor more: a later failure outweighs a pass. */
  ageDecay: 0.7,
  /** A wrong answer given with high self-confidence shows a misconception. */
  misconceptionWeight: 1.5,
  /** A prior item that scores 0, so one answer is not full proof. */
  priorWeight: 0.2,
  bands: { introducedMin: 1, familiarMin: 35, proficientMin: 70 },
  /** Reaching proficientMin needs correct evidence of this much variety. */
  spacing: { minKinds: 2, minContexts: 2, minDays: 2 },
  /** The cap when the spacing gate or the onboarding cap applies (top of "familiar"). */
  gatedCap: 69,
  levels: { applied: 3, preceptorDefault: 4, firstCheck: 2, max: 4 },
  /** The onboarding plan (docs/design.md §6): part size, time per concept, focus areas. */
  onboarding: { partMin: 3, partMax: 5, minutesPerConcept: 2, maxFocusAreas: 2 },
  /** Days a "later" answer holds back the just-in-time offer of a concept (docs/design.md §6). */
  offerCooldownDays: 3,
  /** The most concepts work_concepts returns for one task. */
  workConceptsMax: 12,
  /** Learning sessions (docs/design.md §5, §6). */
  learn: {
    /** A work session without an end is ready once its transcript is unchanged this long. */
    sessionQuietMinutes: 30,
    /** One page of session_digest, and the cuts of the developer's and the agent's messages. */
    digestPageChars: 30000,
    digestUserChars: 2000,
    digestAssistantChars: 400,
    /** Concepts checked at the start of a learning session, and lessons between checkpoints. */
    checksFirst: 3,
    lessonsPerCheckpoint: 3,
  },
  handoffMaxLessons: 8,
  /** The learning path (docs/design.md §3.5): how many next concepts a learning session gets. */
  path: { nextConcepts: 3 },
  /**
   * Soft limits of the teaching preferences (docs/design.md §3.2): items per list and characters per
   * item. A project can change them in .learning/preferences/project.yaml; validation warns above
   * them, and readers cut there and log the cut.
   */
  preferences: { items: 15, chars: 200 },
} as const;
