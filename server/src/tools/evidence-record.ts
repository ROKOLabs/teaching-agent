import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { localDay } from '../home/data-home';
import { appendEvidence } from '../home/personal-store';
import { assess } from '../model/confidence';
import { EvidenceFields, type EvidenceRecord } from '../model/evidence';
import { AssessmentOutput, personalForTool, similarIds, skippedWarning } from './personal';
import { fail, graphForTool, ok, projectRootInput } from './shared';

export function registerEvidenceRecord(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'evidence_record',
    {
      description:
        'Record one piece of evidence about what the developer knows of a concept, and get back the recomputed ' +
        'confidence (0-100), band, level and the level of the next check. source: answer (a graded answer, ' +
        'level required: 1 multiple choice, 2 explain, 3 predict, 4 decide), applied (used it correctly in real ' +
        'work), preceptor (a preceptor confirmed it), self_rating ("I know it well" = correct, "heard of it" = ' +
        'partial, "never heard of it" = dont_know). Pass the generated question and the can statement it ' +
        "targeted. Do not pass the developer's answer text; summarize it in note. Works only in an enabled project.",
      inputSchema: EvidenceFields.extend({
        projectRoot: projectRootInput,
        conceptId: EvidenceFields.shape.conceptId.describe(
          'A concept id from graph_list_concepts, or discovered.<name>.',
        ),
        question: EvidenceFields.shape.question.describe('The question the developer answered.'),
        canStatement: EvidenceFields.shape.canStatement.describe('The can statement of the concept it checked.'),
        note: EvidenceFields.shape.note.describe('A short summary of the answer and what was missing.'),
      }),
      outputSchema: z.object({
        projectId: z.string(),
        record: z.object({ id: z.string(), conceptId: z.string(), at: z.string(), day: z.string() }),
        assessment: AssessmentOutput,
        warnings: z.array(z.string()),
      }),
    },
    async ({ projectRoot, ...fields }) => {
      if (fields.source === 'answer' && fields.level === undefined) {
        return fail('level is required when source is answer (1-4).');
      }
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const { project, dir, records, skipped, graph } = personal.value;

      const known = new Set(graph.discovered.map((d) => d.id));
      const loaded = graphForTool(ctx, { projectRoot });
      if (loaded.ok) for (const c of loaded.value.graph.concepts) known.add(c.id);
      if (!known.has(fields.conceptId)) {
        const similar = similarIds(known, fields.conceptId);
        const hint = similar.length > 0 ? ` Similar ids: ${similar.join(', ')}.` : '';
        return fail(
          `Unknown concept id ${fields.conceptId}.${hint} Use graph_list_concepts, or profile_add_discovered first.`,
        );
      }

      const now = ctx.now();
      const record: EvidenceRecord = { id: randomUUID(), at: now.toISOString(), day: localDay(now), ...fields };
      appendEvidence(dir, record);
      const forConcept = [...records, record].filter((r) => r.conceptId === record.conceptId);
      return ok({
        projectId: project.id,
        record: { id: record.id, conceptId: record.conceptId, at: record.at, day: record.day },
        assessment: assess(forConcept),
        warnings: skippedWarning(skipped),
      });
    },
  );
}
