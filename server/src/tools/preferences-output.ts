// The team's teaching preferences in a tool answer (docs/design.md §3.2): the readers
// graph_get_concept, onboarding_next, work_concepts and walkthrough_context share this.
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { logPreferenceCuts } from '../home/limits-log';
import { type PreferencesOutput, preferenceLimits, preferencesFor } from '../model/preferences';
import type { ToolGraph } from './shared';

const Item = z.object({ text: z.string(), area: z.string(), concepts: z.array(z.string()) });

/** Present only when the project's preferences have approved items for the answer. */
export const PreferencesOutputSchema = z
  .object({
    rule: z.string(),
    terms: z.array(Item),
    stress: z.array(Item),
    skip: z.array(Item),
    conventions: z.array(Item),
    more: z.record(z.string(), z.number()),
  })
  .optional()
  .describe("The team's teaching preferences: follow rule.");

/** The preferences for an answer, with cuts logged to the data home; undefined when none apply. */
export function preferencesForTool(
  ctx: ToolContext,
  graph: Pick<ToolGraph, 'preferences' | 'projectName'>,
  scope: { areas: readonly string[]; concepts?: readonly string[] },
): PreferencesOutput | undefined {
  if (graph.preferences.length === 0) return undefined;
  const { output, cuts } = preferencesFor(graph.preferences, scope, preferenceLimits(graph.preferences));
  if (graph.projectName) logPreferenceCuts(ctx.dataHome, graph.projectName, cuts, ctx.now());
  return output ?? undefined;
}
