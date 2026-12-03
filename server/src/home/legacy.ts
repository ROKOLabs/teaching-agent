// Older moment and handoff files on learners' machines use names that the glossary (CONTEXT.md)
// replaced: the moment kind `gap` is now `unknown`, and `developerReasoning` is now
// `learnerReasoning`. The readers pass the raw JSON through these functions before parsing, so
// old files still read. Writes use the new names only. Pure functions.

const OLD_KIND = 'gap';
const NEW_KIND = 'unknown';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Renames developerReasoning to learnerReasoning, unless learnerReasoning is already set. */
function upgradeReasoning(record: Record<string, unknown>): Record<string, unknown> {
  if (!('developerReasoning' in record)) return record;
  const { developerReasoning, ...rest } = record;
  return 'learnerReasoning' in rest ? rest : { ...rest, learnerReasoning: developerReasoning };
}

/** One moment line as it was stored, upgraded to the current names. */
export function upgradeMoment(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const moment = upgradeReasoning(raw);
  return moment.type === OLD_KIND ? { ...moment, type: NEW_KIND } : moment;
}

/** One handoff file as it was stored, upgraded to the current names in every lesson. */
export function upgradeHandoff(raw: unknown): unknown {
  if (!isRecord(raw) || !Array.isArray(raw.lessons)) return raw;
  return {
    ...raw,
    lessons: raw.lessons.map((lesson) => {
      if (!isRecord(lesson)) return lesson;
      const upgraded = upgradeReasoning(lesson);
      return upgraded.kind === OLD_KIND ? { ...upgraded, kind: NEW_KIND } : upgraded;
    }),
  };
}
