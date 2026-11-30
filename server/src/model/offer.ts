// The just-in-time offer (docs/design.md §6): when a task touches a concept that is not assessed,
// the agent offers a quick check once. A "later" answer holds the offer back for offerCooldownDays.
import type { Band } from './confidence';
import { MODEL } from './config';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from one local date (YYYY-MM-DD) to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** True when the concept is not assessed and no "later" answer falls in the cooldown before today. */
export function offerDue(band: Band, declinedDays: readonly string[], today: string): boolean {
  if (band !== 'not-assessed') return false;
  return declinedDays.every((d) => daysBetween(d, today) >= MODEL.offerCooldownDays);
}

/** The first day the offer is due again after a decline on the given day. */
export function offerAgainOn(declinedDay: string): string {
  const next = new Date(Date.parse(`${declinedDay}T00:00:00Z`) + MODEL.offerCooldownDays * DAY_MS);
  return next.toISOString().slice(0, 10);
}
