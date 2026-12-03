// What a change walkthrough needs beyond the diff (docs/design.md §5, §6): where each changed file
// sits in the project graph, the request flow to order the stops by, and the developer's own work
// sessions of the change with their reasoning. Runs no git and makes no network calls: the skill
// passes the changed files and the branch.
import fs from 'node:fs';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { loadProjectGraph } from '../graph/load';
import { StageId } from '../graph/schema';
import { readHandoffs } from '../home/handoff-store';
import { SESSION_ID } from '../home/session-queue';
import { readMoments } from '../home/work-store';
import { MODEL } from '../model/config';
import { OVERVIEW_AREA } from '../model/path';
import { assessAll, NOT_ASSESSED } from '../model/profile';
import { branchMatches, matchSession } from '../model/walkthrough';
import { conceptsByFile } from '../model/work';
import { transcriptBranches } from '../transcript/branches';
import { digestTranscript } from '../transcript/digest';
import { pathForTool } from './learning-path';
import { sessionViews } from './learning-session';
import { BandOutput, personalForTool, skippedWarning } from './personal';
import { PreferencesOutputSchema, preferencesForTool } from './preferences-output';
import { fail, graphForTool, ok, projectRootInput } from './shared';

const MAX_CONCEPTS_PER_FILE = 6;
const MAX_EDITED_FILES = 50;
/** A transcript larger than this is not digested for its edited files. */
const MAX_TRANSCRIPT_BYTES = 200 * 1024 * 1024;

const FileConcept = z.object({
  id: z.string(),
  name: z.string(),
  subject: z.string().nullable(),
  area: z.string().nullable(),
  band: BandOutput,
  stage: StageId.nullable(),
  pathStatus: z.enum(['passed', 'open', 'locked', 'skipped']).nullable(),
});

/** A path relative to the repo root with forward slashes; absolute paths inside the repo are made relative. */
function repoRelative(repoRoot: string, p: string): string {
  const relative = path.isAbsolute(p) ? path.relative(repoRoot, p) : p;
  return relative.split(path.sep).join('/');
}

export function registerWalkthroughContext(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'walkthrough_context',
    {
      description:
        'For a change walkthrough: give the changed files (from git diff --name-only) and the branch. Returns each ' +
        "mapped file's project concepts with the developer's band and path status (unmapped lists the rest), the " +
        'request flow to order the stops by (the overview area; overview: false when the project has none, then ' +
        "use areas in order), and the developer's work sessions of the change: by the ticket key of the branch in " +
        "their work items, or, for a session without work items or a branch without a key, by the transcript's " +
        'git branch (the branch or <branch>-*); each with its ' +
        'stable moments, handoff lessons and edited files. Read more of a session with session_digest, from: start.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        files: z
          .array(z.string().min(1).max(500))
          .min(1)
          .max(300)
          .describe('The changed files, relative to the repo root.'),
        branch: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe('The branch of the change, for its work sessions. Leave out for a change with no branch.'),
        sessionId: z
          .string()
          .regex(SESSION_ID)
          .optional()
          .describe('The id of this walkthrough session, so it is not returned as a work session.'),
      }),
      outputSchema: z.object({
        files: z.array(z.object({ file: z.string(), areas: z.array(z.string()), concepts: z.array(FileConcept) })),
        unmapped: z.array(z.string()),
        overview: z.boolean(),
        flow: z.array(
          z.object({ id: z.string(), name: z.string(), summary: z.string(), pointers: z.array(z.string()) }),
        ),
        areas: z.array(z.object({ id: z.string(), name: z.string(), summary: z.string() })),
        sessions: z.array(
          z.object({
            sessionId: z.string(),
            startedAt: z.string().nullable(),
            endedAt: z.string().nullable(),
            matchedBy: z.enum(['branch', 'workItem']),
            transcript: z.enum(['present', 'gone', 'none']),
            editedFiles: z.array(z.string()),
            moments: z.array(
              z.object({
                id: z.string(),
                at: z.string(),
                type: z.string(),
                summary: z.string(),
                developerReasoning: z.string().nullable(),
                codeRefs: z.array(z.string()),
                conceptIds: z.array(z.string()),
              }),
            ),
            unstableMoments: z.number(),
            lessons: z.array(
              z.object({
                handoffId: z.string(),
                lessonId: z.string(),
                title: z.string(),
                whatHappened: z.string(),
                keyPoint: z.string(),
                developerReasoning: z.string().nullable(),
                codeRefs: z.array(z.string()),
                taught: z.boolean(),
              }),
            ),
          }),
        ),
        sessionsWithoutMoments: z.number(),
        warnings: z.array(z.string()),
        preferences: PreferencesOutputSchema,
      }),
    },
    async ({ projectRoot, files, branch, sessionId }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const { dir, records, skipped, repoRoot } = personal.value;
      const loaded = graphForTool(ctx, { projectRoot });
      if (!loaded.ok) return fail(loaded.message);
      const { graph, projectGraph } = loaded.value;
      const warnings = [...loaded.value.warnings, ...skippedWarning(skipped)];
      if (projectGraph === 'missing' || projectGraph === 'unreadable') {
        warnings.push(
          'This checkout has no readable project graph, so files cannot be mapped to concepts. ' +
            'Run the walkthrough in the checkout that has .learning.',
        );
      }
      const ignoreCase = process.platform === 'win32';
      const learning = pathForTool(personal.value, loaded.value);
      warnings.push(...learning.warnings);
      const assessments = assessAll(records);

      // Files → concepts.
      const relative = [...new Set(files.map((f) => repoRelative(repoRoot, f)))];
      const mapped = conceptsByFile(graph.concepts, relative, ignoreCase);
      const fileOut = mapped
        .filter((m) => m.concepts.length > 0)
        .map((m) => ({
          file: m.file,
          areas: [...new Set(m.concepts.flatMap((c) => (c.area !== null ? [c.area] : [])))],
          concepts: m.concepts.slice(0, MAX_CONCEPTS_PER_FILE).map((c) => {
            const onPath = learning.path.concept(c.id);
            return {
              id: c.id,
              name: c.name,
              subject: c.subject,
              area: c.area,
              band: (assessments.get(c.id) ?? NOT_ASSESSED).band,
              stage: onPath?.stage ?? null,
              pathStatus: onPath?.status ?? null,
            };
          }),
        }));
      const unmapped = mapped.filter((m) => m.concepts.length === 0).map((m) => m.file);

      // The request flow.
      const flow = graph.concepts
        .filter((c) => c.area === OVERVIEW_AREA)
        .map((c) => ({ id: c.id, name: c.name, summary: c.summary, pointers: c.pointers }));
      const file = loadProjectGraph(repoRoot);
      const areas = file.exists && file.ok ? file.data.data.areas : [];

      // The work sessions of the change.
      const { handoffs, invalid } = readHandoffs(dir);
      if (invalid.length > 0) warnings.push(`Handoff file(s) that could not be read: ${invalid.join(', ')}.`);
      const { views, warnings: queueWarnings } = sessionViews(ctx, dir, sessionId ?? null);
      warnings.push(...queueWarnings);
      let sessionsWithoutMoments = 0;
      const sessions = [];
      const changeBranch = branch ?? '';
      for (const view of changeBranch ? views : []) {
        const id = view.session.sessionId;
        if (id === sessionId) continue;
        const moments = readMoments(dir, id).moments.sort((a, b) => a.at.localeCompare(b.at));
        const own = handoffs.filter((h) => h.sessionIds.includes(id));
        const lessons = own.flatMap((h) => h.lessons.map((l) => ({ handoff: h, lesson: l })));
        const workItems = [
          ...moments.flatMap((m) => (m.workItem ? [m.workItem] : [])),
          ...own.flatMap((h) => (h.workItem ? [h.workItem] : [])),
        ];
        const transcriptPath = view.session.transcriptPath;
        const matchedBy = matchSession({
          branch: changeBranch,
          workItems,
          sessionBranches: () =>
            transcriptPath ? (transcriptBranches(transcriptPath, (b) => branchMatches(b, changeBranch)) ?? []) : [],
        });
        if (matchedBy === null) continue;
        if (moments.length === 0 && lessons.length === 0) {
          sessionsWithoutMoments++;
          continue;
        }

        let editedFiles: string[] = [];
        if (view.transcript === 'present' && transcriptPath) {
          const size = fs.statSync(transcriptPath).size;
          if (size <= MAX_TRANSCRIPT_BYTES) {
            const digest = digestTranscript(fs.readFileSync(transcriptPath, 'utf8'), {
              repoRoot,
              ignoreCase,
              userChars: MODEL.learn.digestUserChars,
              assistantChars: MODEL.learn.digestAssistantChars,
            });
            editedFiles = digest.editedFiles.slice(0, MAX_EDITED_FILES);
          } else {
            warnings.push(`The transcript of ${id} is ${Math.round(size / 1e6)} MB, too large to read.`);
          }
        }
        const stable = moments.filter((m) => m.stable);
        sessions.push({
          sessionId: id,
          startedAt: view.session.firstStartedAt,
          endedAt: view.session.endedAt,
          matchedBy,
          transcript: view.transcript,
          editedFiles,
          moments: stable.map((m) => ({
            id: m.id,
            at: m.at,
            type: m.type,
            summary: m.summary,
            developerReasoning: m.developerReasoning ?? null,
            codeRefs: m.codeRefs,
            conceptIds: m.conceptIds,
          })),
          unstableMoments: moments.length - stable.length,
          lessons: lessons.map(({ handoff, lesson }) => ({
            handoffId: handoff.id,
            lessonId: lesson.id,
            title: lesson.title,
            whatHappened: lesson.whatHappened,
            keyPoint: lesson.keyPoint,
            developerReasoning: lesson.developerReasoning ?? null,
            codeRefs: lesson.codeRefs,
            taught: handoff.done[lesson.id] !== undefined,
          })),
        });
      }
      sessions.sort((a, b) => (a.startedAt ?? '').localeCompare(b.startedAt ?? ''));

      return ok(
        {
          files: fileOut,
          unmapped,
          overview: flow.length > 0,
          flow,
          areas: areas.map((a) => ({ id: a.id, name: a.name, summary: a.summary })),
          sessions,
          sessionsWithoutMoments,
          warnings,
          preferences: preferencesForTool(ctx, loaded.value, {
            areas: [...new Set(fileOut.flatMap((f) => f.areas))],
            concepts: fileOut.flatMap((f) => f.concepts.map((c) => c.id)),
          }),
        },
        true,
      );
    },
  );
}
