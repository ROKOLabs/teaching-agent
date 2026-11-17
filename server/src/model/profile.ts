// Assessments for many concepts at once, and grouping for the progress view. Pure.
import { type Assessment, assess, BANDS, type Band } from './confidence';
import type { EvidenceRecord } from './evidence';

/** One assessment per concept id that has evidence. */
export function assessAll(records: readonly EvidenceRecord[]): Map<string, Assessment> {
  const byConcept = new Map<string, EvidenceRecord[]>();
  for (const r of records) {
    const list = byConcept.get(r.conceptId);
    if (list) list.push(r);
    else byConcept.set(r.conceptId, [r]);
  }
  return new Map([...byConcept].map(([id, list]) => [id, assess(list)]));
}

/** The assessment of a concept without evidence. */
export const NOT_ASSESSED: Assessment = assess([]);

export function countBands(bands: readonly Band[]): Record<Band, number> {
  const counts = Object.fromEntries(BANDS.map((b) => [b, 0])) as Record<Band, number>;
  for (const b of bands) counts[b]++;
  return counts;
}
