// Helpers for the tools that read or write a developer's personal data.
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { type PersonalGraph, readEvidence, readPersonalGraph } from '../home/personal-store';
import { BANDS } from '../model/confidence';
import type { EvidenceRecord } from '../model/evidence';
import { NOT_ENABLED, projectForTool, type ToolProject } from './shared';

export interface Personal extends ToolProject {
  records: EvidenceRecord[];
  /** Lines of evidence.jsonl that could not be read. */
  skipped: number;
  graph: PersonalGraph;
}

/** The enabled project and its personal data, or the message to return as a tool error. */
export function personalForTool(
  ctx: ToolContext,
  projectRoot: string | undefined,
): { ok: true; value: Personal } | { ok: false; message: string } {
  const found = projectForTool(ctx, projectRoot);
  if (!found.ok) return found;
  if (!found.value.enabled) return { ok: false, message: NOT_ENABLED };
  const graph = readPersonalGraph(found.value.dir);
  if (!graph.ok) return graph;
  const { records, skipped } = readEvidence(found.value.dir);
  return { ok: true, value: { ...found.value, records, skipped, graph: graph.graph } };
}

/** Up to 5 known ids with the same parent (area.topic) as an unknown one, or with its last segment. */
export function similarIds(known: Iterable<string>, id: string): string[] {
  const parts = id.split('.');
  const last = parts.at(-1) ?? id;
  const parent = parts.slice(0, -1).join('.');
  return [...known].filter((k) => (parent !== '' && k.startsWith(`${parent}.`)) || k.includes(last)).slice(0, 5);
}

export const BandOutput = z.enum(BANDS);

export const AssessmentOutput = z.object({
  confidence: z.number(),
  band: BandOutput,
  level: z.number(),
  nextCheckLevel: z.number(),
  ceiling: z.number(),
  capReason: z.enum(['spacing', 'onboarding']).nullable(),
  evidenceCount: z.number(),
  lastDay: z.string().nullable(),
});

export const skippedWarning = (skipped: number): string[] =>
  skipped > 0 ? [`${skipped} line(s) of evidence.jsonl could not be read and were skipped.`] : [];
