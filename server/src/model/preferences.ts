// The team's teaching preferences for one tool answer (docs/design.md §3.2). Pure: the tools pass
// the parsed preferences files, the scope of the answer and the limits, and log the cuts.
import type { PreferencesLayer } from '../graph/model';
import { PREFERENCE_LISTS, PROJECT_PREFERENCES_ID, type PreferenceList } from '../graph/schema';
import { MODEL } from './config';

export interface PreferenceLimitValues {
  items: number;
  chars: number;
}

/** How agents use the preferences. One source, so every reader and every agent gets the same rule. */
export const PREFERENCES_RULE =
  "The team's preferences for teaching this project. terms: use the team's words, and the first time " +
  'each one appears in a message, add what it means here in a few words, for example "the relay (the ' +
  'worker that publishes outbox rows)". stress: make sure these points come ' +
  'through. skip: keep these brief by default; when the developer asks about one, say in one line that ' +
  'the team keeps it brief, then teach it. conventions: follow them when you explain or show how code is ' +
  'written here. more: items not shown.';

/** The soft limits: the defaults of MODEL.preferences, changed by the project file's limits. */
export function preferenceLimits(prefs: readonly PreferencesLayer[]): PreferenceLimitValues {
  const project = prefs.find((p) => p.id === PROJECT_PREFERENCES_ID)?.data;
  const own = project && 'limits' in project ? project.limits : undefined;
  return {
    items: own?.items ?? MODEL.preferences.items,
    chars: own?.chars ?? MODEL.preferences.chars,
  };
}

export interface PreferenceOut {
  text: string;
  /** The area id, or "project". */
  area: string;
  concepts: string[];
}

export type PreferencesOutput = { rule: string; more: Partial<Record<PreferenceList, number>> } & Record<
  PreferenceList,
  PreferenceOut[]
>;

/** One place where a soft limit cut an answer: items of a list, or characters of its items. */
export interface PreferenceCut {
  file: string;
  list: PreferenceList;
  kind: 'items' | 'chars';
  /** How many items the file has (kind items), or how many items were too long (kind chars). */
  count: number;
  limit: number;
}

/**
 * The approved preferences for an answer: the project file, the files of the given areas, and the
 * items of other areas that name one of the given concepts. Each list of each file is cut at the
 * item limit and each item at the character limit. Null when nothing applies.
 */
export function preferencesFor(
  prefs: readonly PreferencesLayer[],
  scope: { areas: readonly string[]; concepts?: readonly string[] },
  limits: PreferenceLimitValues,
): { output: PreferencesOutput | null; cuts: PreferenceCut[] } {
  const concepts = new Set(scope.concepts ?? []);
  // The project file first, then the given areas in their order, then the others.
  const rank = (id: string) => {
    if (id === PROJECT_PREFERENCES_ID) return -1;
    const i = scope.areas.indexOf(id);
    return i === -1 ? scope.areas.length : i;
  };
  const files = [...prefs].sort((a, b) => rank(a.id) - rank(b.id));

  const output = { rule: PREFERENCES_RULE, more: {} } as PreferencesOutput;
  for (const list of PREFERENCE_LISTS) output[list] = [];
  const cuts: PreferenceCut[] = [];
  let any = false;

  for (const file of files) {
    const whole = file.id === PROJECT_PREFERENCES_ID || scope.areas.includes(file.id);
    for (const list of PREFERENCE_LISTS) {
      const approved = file.data[list].filter((item) => item.status === 'approved');
      const items = whole ? approved : approved.filter((item) => item.concepts.some((c) => concepts.has(c)));
      if (items.length === 0) continue;
      any = true;
      const shown = items.slice(0, limits.items);
      if (items.length > shown.length) {
        cuts.push({ file: file.file, list, kind: 'items', count: items.length, limit: limits.items });
        output.more[list] = (output.more[list] ?? 0) + items.length - shown.length;
      }
      const long = shown.filter((item) => item.text.length > limits.chars).length;
      if (long > 0) cuts.push({ file: file.file, list, kind: 'chars', count: long, limit: limits.chars });
      for (const item of shown) {
        const text = item.text.length > limits.chars ? `${item.text.slice(0, limits.chars - 1)}…` : item.text;
        output[list].push({ text, area: file.id, concepts: item.concepts });
      }
    }
  }
  return { output: any ? output : null, cuts };
}
