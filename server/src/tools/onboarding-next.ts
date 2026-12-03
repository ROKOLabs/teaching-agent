import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { loadProjectGraph } from '../graph/load';
import { Priority, StageId } from '../graph/schema';
import { readOnboarding, writeOnboarding } from '../home/personal-store';
import { MODEL } from '../model/config';
import { onboardingPlan, type PlanPart, requiredSize } from '../model/onboarding';
import { OVERVIEW_AREA } from '../model/path';
import { assessAll, NOT_ASSESSED } from '../model/profile';
import { pathForTool } from './learning-path';
import { BandOutput, personalForTool, skippedWarning } from './personal';
import { PreferencesOutputSchema, preferencesForTool } from './preferences-output';
import { fail, graphForTool, ok, ProjectGraphState, projectRootInput } from './shared';

const NO_GRAPH =
  'This project has no readable project graph, so there is nothing to onboard. Run /learning:project-graph first, ' +
  'or project_graph_status to see what is wrong.';

const PartConcept = z.object({
  id: z.string(),
  name: z.string(),
  layer: z.enum(['generic', 'stack', 'project']),
  subject: z.string().nullable().describe('The subject of a generic or stack concept.'),
  topic: z.string().nullable(),
  area: z.string().nullable().describe('The area of a project concept.'),
  priority: Priority.nullable(),
  domain: z.boolean(),
  neededBy: z.string().nullable().describe('Set when the concept is in the plan as a prerequisite of this one.'),
  band: BandOutput,
  nextCheckLevel: z.number(),
  stage: StageId.nullable().describe('The stage of the learning path: orientation, foundations, core or advanced.'),
});

export function registerOnboardingNext(server: McpServer, ctx: ToolContext): void {
  const { maxFocusAreas, minutesPerConcept } = MODEL.onboarding;
  server.registerTool(
    'onboarding_next',
    {
      description:
        'The next onboarding part for the developer in this project: 3-5 concepts to check, in the order of the ' +
        'learning path (orientation, foundations, core, advanced), with "part N of M". Onboarding covers the required generic concepts and the project concepts of 1-2 focus ' +
        'areas the developer picks; useful and optional concepts follow as extra parts. Pass focusAreas to set or ' +
        'change the focus (it is saved). Until a focus is set, part is null and areas lists the choices. Works only ' +
        'in an enabled project with a project graph.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        focusAreas: z
          .array(z.string())
          .min(1)
          .max(maxFocusAreas)
          .optional()
          .describe(
            `1-${maxFocusAreas} area ids of the project graph that the developer works in. Saved for later calls.`,
          ),
      }),
      outputSchema: z.object({
        repoRoot: z.string(),
        projectId: z.string(),
        projectGraph: ProjectGraphState,
        areas: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            summary: z.string(),
            requiredConcepts: z
              .number()
              .describe('Required concepts when this area alone is the focus, generic ones included.'),
            projectConcepts: z.number(),
            focus: z.boolean(),
          }),
        ),
        focusAreas: z.array(z.string()).nullable(),
        part: z
          .object({
            kind: z.enum(['required', 'extra']),
            minutes: z.number(),
            concepts: z.array(PartConcept),
          })
          .nullable(),
        progress: z
          .object({
            requiredTotal: z.number(),
            requiredChecked: z.number(),
            requiredPartsLeft: z.number(),
            extraPartsLeft: z.number(),
            partNumber: z.number(),
            partsOf: z.number(),
          })
          .nullable(),
        requiredDone: z.boolean(),
        warnings: z.array(z.string()),
        preferences: PreferencesOutputSchema,
      }),
    },
    async ({ projectRoot, focusAreas }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const { repoRoot, project, dir, records, skipped } = personal.value;
      const loaded = graphForTool(ctx, { projectRoot: repoRoot });
      if (!loaded.ok) return fail(loaded.message);
      const { graph, projectGraph } = loaded.value;
      const file = loadProjectGraph(repoRoot);
      if (!file.exists || !file.ok || (projectGraph !== 'valid' && projectGraph !== 'has-errors'))
        return fail(NO_GRAPH);
      const areaRefs = file.data.data.areas;
      const known = new Set(areaRefs.map((a) => a.id));
      const warnings = [...loaded.value.warnings, ...skippedWarning(skipped)];
      const learning = pathForTool(personal.value, loaded.value);
      warnings.push(...learning.warnings);

      if (focusAreas) {
        const unknown = focusAreas.filter((a) => !known.has(a));
        if (unknown.length > 0) {
          return fail(`Unknown area(s): ${unknown.join(', ')}. Areas of this project: ${[...known].join(', ')}.`);
        }
        writeOnboarding(dir, { version: 1, focusAreas: [...new Set(focusAreas)], updatedAt: ctx.now().toISOString() });
      }
      const saved = readOnboarding(dir);
      if (!saved.ok) return fail(saved.message);
      const savedFocus = saved.state?.focusAreas ?? [];
      const gone = savedFocus.filter((a) => !known.has(a));
      if (gone.length > 0) warnings.push(`Focus area(s) no longer in the project graph: ${gone.join(', ')}.`);
      const focus = savedFocus.filter((a) => known.has(a));

      const areas = areaRefs.map((a) => ({
        id: a.id,
        name: a.name,
        summary: a.summary,
        requiredConcepts: requiredSize(graph.concepts, [a.id], learning.onboarding),
        projectConcepts: graph.concepts.filter((c) => c.area === a.id).length,
        focus: focus.includes(a.id),
      }));
      const base = { repoRoot, projectId: project.id, projectGraph, areas };
      if (focus.length === 0) {
        return ok({ ...base, focusAreas: null, part: null, progress: null, requiredDone: false, warnings });
      }

      const plan = onboardingPlan({ concepts: graph.concepts, records, focusAreas: focus, path: learning.onboarding });
      const assessments = assessAll(records);
      const toPart = (kind: 'required' | 'extra', part: PlanPart) => ({
        kind,
        minutes: part.concepts.length * minutesPerConcept,
        concepts: part.concepts.map((c) => {
          const a = assessments.get(c.id) ?? NOT_ASSESSED;
          return { ...c, band: a.band, nextCheckLevel: a.nextCheckLevel };
        }),
      });
      const [nextRequired] = plan.required;
      const [nextExtra] = plan.extra;
      const part = nextRequired ? toPart('required', nextRequired) : nextExtra ? toPart('extra', nextExtra) : null;
      return ok({
        ...base,
        focusAreas: focus,
        part,
        progress: plan.progress,
        requiredDone: plan.required.length === 0,
        warnings,
        preferences: preferencesForTool(ctx, loaded.value, {
          areas: [...new Set([OVERVIEW_AREA, ...focus])],
          concepts: part?.concepts.map((c) => c.id) ?? [],
        }),
      });
    },
  );
}
