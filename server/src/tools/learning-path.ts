// The learning path for a tool call (docs/design.md §3.5): the merged graph, the default path, the
// project's path section, the developer's path.json, focus areas and evidence, put together.

import type { ToolContext } from '../context';
import type { StageId } from '../graph/schema';
import { readPersonalPath } from '../home/path-store';
import { readOnboarding } from '../home/personal-store';
import type { OnboardingPath } from '../model/onboarding';
import { type LearningPath, learningPath, onboardingPathOf, type PersonalPath, stagesOf } from '../model/path';
import { type Personal, personalForTool } from './personal';
import type { ToolGraph } from './shared';

export interface ToolPath {
  path: LearningPath;
  stages: Map<string, StageId>;
  onboarding: OnboardingPath;
  personalPath: PersonalPath;
  focusAreas: string[];
  warnings: string[];
}

/** The learning path in an enabled project, or null (not enabled, or the personal data cannot be read). */
export function pathIfEnabled(
  ctx: ToolContext,
  projectRoot: string | undefined,
  graph: ToolGraph,
): LearningPath | null {
  const personal = personalForTool(ctx, projectRoot);
  return personal.ok ? pathForTool(personal.value, graph).path : null;
}

export function pathForTool(personal: Personal, graph: ToolGraph): ToolPath {
  const warnings: string[] = [];
  const read = readPersonalPath(personal.dir);
  if (!read.ok) warnings.push(`${read.message} Your pins, skips and moves are ignored until it is fixed.`);
  const personalPath = read.ok ? read.path : { pins: [], skips: [], moves: {} };
  const onboarding = readOnboarding(personal.dir);
  const focusAreas = onboarding.ok ? (onboarding.state?.focusAreas ?? []) : [];
  const concepts = graph.graph.concepts;
  const discovered = personal.graph.discovered.map((d) => ({ id: d.id, name: d.name }));
  const input = {
    concepts,
    discovered,
    records: personal.records,
    shipped: graph.path,
    projectPath: graph.projectPath,
    personal: personalPath,
    focusAreas,
  };
  const stages = stagesOf({ ...input, discovered: discovered.map((d) => d.id) });
  return {
    path: learningPath(input),
    stages,
    onboarding: onboardingPathOf(concepts, stages, personalPath),
    personalPath,
    focusAreas,
    warnings,
  };
}
