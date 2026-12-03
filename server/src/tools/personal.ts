// Helpers for the tools that read or write a developer's personal data.
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { isEnabled, localDay, projectDirOf } from '../home/data-home';
import { type DiscoveredConcept, type PersonalGraph, readEvidence, readPersonalGraph } from '../home/personal-store';
import { readDeclines } from '../home/work-store';
import { type Assessment, BANDS } from '../model/confidence';
import type { EvidenceRecord } from '../model/evidence';
import { offerDue } from '../model/offer';
import { assessAll, NOT_ASSESSED } from '../model/profile';
import { projectIdOf } from '../project/project-id';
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

export interface PersonalLayer {
  enabled: boolean;
  projectId: string | null;
  assessments: Map<string, Assessment>;
  discovered: DiscoveredConcept[];
  /** Whether the just-in-time offer of a concept is due (docs/design.md §6). False when not enabled. */
  offerDue: (conceptId: string) => boolean;
  warnings: string[];
}

/** The personal layer for the graph tools. Empty, with enabled false, when the project is not enabled. */
export function personalLayer(ctx: ToolContext, repoRoot: string | null): PersonalLayer {
  const empty = { assessments: new Map<string, Assessment>(), discovered: [], offerDue: () => false, warnings: [] };
  if (repoRoot === null) return { enabled: false, projectId: null, ...empty };
  let projectId: string;
  try {
    projectId = projectIdOf(repoRoot).id;
  } catch (error) {
    return { enabled: false, projectId: null, ...empty, warnings: [`No project id: ${(error as Error).message}`] };
  }
  if (!isEnabled(ctx.dataHome, projectId)) return { enabled: false, projectId, ...empty };
  const dir = projectDirOf(ctx.dataHome, projectId);
  const { records, skipped } = readEvidence(dir);
  const graph = readPersonalGraph(dir);
  const assessments = assessAll(records);
  const { declines, skipped: badDeclines } = readDeclines(dir);
  const today = localDay(ctx.now());
  const declinedDays = (id: string) => declines.filter((d) => d.conceptId === id).map((d) => d.day);
  return {
    enabled: true,
    projectId,
    assessments,
    discovered: graph.ok ? graph.graph.discovered : [],
    offerDue: (id) => offerDue((assessments.get(id) ?? NOT_ASSESSED).band, declinedDays(id), today),
    warnings: [
      ...skippedWarning(skipped),
      ...(graph.ok ? [] : [graph.message]),
      ...(badDeclines > 0 ? [`${badDeclines} line(s) of offers.jsonl could not be read and were skipped.`] : []),
    ],
  };
}

/** Up to 5 known ids with the same parent (subject.topic) as an unknown one, or with its last segment. */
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
