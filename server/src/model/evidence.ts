// The evidence record (docs/design.md §3.3). One JSON line per record in evidence.jsonl.
import * as z from 'zod/v4';

export const SOURCES = ['answer', 'applied', 'preceptor', 'self_rating'] as const;
export const OUTCOMES = ['correct', 'partial', 'wrong', 'dont_know'] as const;
export const SELF_CONFIDENCE = ['low', 'medium', 'high'] as const;
export const CONTEXTS = ['onboarding', 'learning_session', 'work', 'exercise'] as const;

export const Source = z.enum(SOURCES);
export const Outcome = z.enum(OUTCOMES);
export const SelfConfidence = z.enum(SELF_CONFIDENCE);
export const EvidenceContext = z.enum(CONTEXTS);
export const Level = z.number().int().min(1).max(4);

/** The fields a caller provides. The store adds id, at and day. */
export const EvidenceFields = z.object({
  conceptId: z.string().min(1).max(200),
  source: Source,
  level: Level.optional(),
  outcome: Outcome,
  selfConfidence: SelfConfidence.optional(),
  context: EvidenceContext,
  question: z.string().max(2000).optional(),
  canStatement: z.string().max(500).optional(),
  note: z.string().max(500).optional(),
  sessionId: z.string().max(200).optional(),
});

const levelRequiredForAnswers = (e: { source: string; level?: number }) =>
  e.source !== 'answer' || e.level !== undefined;
const LEVEL_MESSAGE = { message: 'level is required when source is answer.', path: ['level'] };

export const EvidenceInput = EvidenceFields.refine(levelRequiredForAnswers, LEVEL_MESSAGE);

export const EvidenceRecord = EvidenceFields.extend({
  id: z.string().min(1),
  at: z.iso.datetime({ offset: true }),
  day: z.iso.date(),
}).refine(levelRequiredForAnswers, LEVEL_MESSAGE);

export type EvidenceInput = z.infer<typeof EvidenceInput>;
export type EvidenceRecord = z.infer<typeof EvidenceRecord>;
