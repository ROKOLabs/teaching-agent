import fs from 'node:fs';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { ToolContext } from '../context';
import { SESSION_ID } from '../home/session-queue';
import { readMoments } from '../home/work-store';
import { MODEL } from '../model/config';
import { digestPage, digestTranscript } from '../transcript/digest';
import { sessionViews } from './learning-session';
import { personalForTool } from './personal';
import { fail, ok, projectRootInput } from './shared';

/** A transcript larger than this is not read: the lesson uses the moments only. */
const MAX_TRANSCRIPT_BYTES = 200 * 1024 * 1024;
const MAX_EDITED_FILES = 50;

export function registerSessionDigest(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'session_digest',
    {
      description:
        "A bounded digest of one queued work session, for its consolidation into a handoff: the session's new " +
        "moments and edited files (first page only), then pages of the transcript (the developer's messages, the " +
        "agent's text cut short, question-panel answers, learning calls, delegated work). Call again with " +
        'nextCursor until it is null. transcript: gone means the moments are all there is. from: start reads the whole ' +
        'session and all its moments, for a change walkthrough; the default starts after the last consolidation.',
      inputSchema: z.object({
        projectRoot: projectRootInput,
        sessionId: z.string().regex(SESSION_ID).describe('The work session, from handoffs_pending.'),
        cursor: z.number().int().min(0).default(0).describe('nextCursor of the previous page; 0 for the first.'),
        from: z
          .enum(['watermark', 'start'])
          .default('watermark')
          .describe('watermark: after the last consolidation (learn). start: the whole session (walkthrough).'),
      }),
      outputSchema: z.object({
        sessionId: z.string(),
        transcript: z.enum(['present', 'gone', 'none']),
        moments: z.array(z.record(z.string(), z.unknown())),
        editedFiles: z.array(z.string()),
        page: z.string(),
        nextCursor: z.number().nullable(),
        totalItems: z.number(),
        warnings: z.array(z.string()),
      }),
    },
    async ({ projectRoot, sessionId, cursor, from }) => {
      const personal = personalForTool(ctx, projectRoot);
      if (!personal.ok) return fail(personal.message);
      const { views, warnings } = sessionViews(ctx, personal.value.dir, null);
      const view = views.find((v) => v.session.sessionId === sessionId);
      if (!view) return fail(`Session ${sessionId} is not in the queue. Take a session id from handoffs_pending.`);

      const first = cursor === 0;
      const all = from === 'start' ? readMoments(personal.value.dir, sessionId).moments : view.newMoments;
      const moments = first ? all.map(({ sessionId: _s, ...m }) => m) : [];
      const path = view.session.transcriptPath;
      let transcript = view.transcript;
      let page = '';
      let nextCursor: number | null = null;
      let totalItems = 0;
      let editedFiles: string[] = [];
      if (transcript === 'present' && path) {
        const size = fs.statSync(path).size;
        if (size > MAX_TRANSCRIPT_BYTES) {
          warnings.push(`The transcript is ${Math.round(size / 1e6)} MB, too large to read: use the moments only.`);
          transcript = 'gone';
        } else {
          // The last consolidation digested the transcript up to when it ran. Start there, unless a
          // new moment is older than that run (the session went on while it ran).
          const { consolidatedAt, consolidatedThrough } = view.session;
          const firstNew = view.newMoments[0]?.at;
          const since =
            from === 'start'
              ? null
              : consolidatedAt && firstNew && firstNew < consolidatedAt
                ? consolidatedThrough
                : consolidatedAt;
          const digest = digestTranscript(fs.readFileSync(path, 'utf8'), {
            since,
            repoRoot: personal.value.repoRoot,
            ignoreCase: process.platform === 'win32',
            userChars: MODEL.learn.digestUserChars,
            assistantChars: MODEL.learn.digestAssistantChars,
          });
          if (digest.skippedLines > 0) warnings.push(`${digest.skippedLines} transcript line(s) were not JSON.`);
          ({ page, nextCursor } = digestPage(digest.items, cursor, MODEL.learn.digestPageChars));
          totalItems = digest.items.length;
          if (first) editedFiles = digest.editedFiles.slice(0, MAX_EDITED_FILES);
        }
      }
      return ok({ sessionId, transcript, moments, editedFiles, page, nextCursor, totalItems, warnings }, true);
    },
  );
}
