---
description: Run a learning session (about 15 minutes) along the developer's learning path, from how the backend is organized to their own recent work, at their level. They can stop at any time; the next run resumes.
argument-hint: "[notes, for example 'teach me Transactions (data.transactions.basics)' or 'skip <id>']"
disable-model-invocation: true
allowed-tools: mcp__plugin_learning_learning__handoffs_pending mcp__plugin_learning_learning__graph_get_concept mcp__plugin_learning_learning__evidence_record mcp__plugin_learning_learning__feedback_record mcp__plugin_learning_learning__handoffs_mark_done mcp__plugin_learning_learning__path_update Read Glob Grep
disallowed-tools: Write Edit NotebookEdit
---

# Learn

A learning session teaches the developer backend along their **learning path**: first how the
backend is organized, then foundations, core and advanced topics, and lessons from their own
work once they have the map for them. Each lesson explains a concept at their level, checks it
once, and asks for feedback. Nothing here is a test of the developer's performance; the results
stay on their machine.

Session id: `${CLAUDE_SESSION_ID}`. Pass it as `sessionId`, and your working directory as
`projectRoot`, on every learning tool call.

Notes from the developer: $ARGUMENTS

## Rules

1. **Stop means stop.** When the developer says stop, end at once with the summary of step 6.
   Progress is saved per lesson, so the next run resumes where they stopped.
2. **Questions in text.** Ask every question in plain text, one at the end of its message, by
   the forms in [reference.md](${CLAUDE_SKILL_DIR}/reference.md), "Questions". Ask once, and
   never remind.
3. **Map first.** Teach along the path: the current stage before lessons from work, and never a
   lesson from work that `handoffs_pending` marks `open: false`. A pin is the developer's own
   choice and goes first.
4. **Their choices, any time.** In the notes or at any point: "teach me X" → `path_update` pin,
   then teach it next; "skip X" → `path_update` skip; "move X (or area X) to <stage>" →
   `path_update` move. Confirm in one line and go on.
5. **The team's preferences.** When a tool returns `preferences`, follow its `rule` in every
   lesson, check and answer.

## Steps

1. **Start.** Apply the notes (rule 4). Call `handoffs_pending`.
   - Learning not enabled: tell the developer to run `/learning:onboard` first, and stop.
   - A warning that this checkout has no project graph: tell the developer to run the session in
     the checkout that has `.learning`, and stop.
   - Say where they are in one line: "📍 <currentName>: <gatePassed> of <gateTotal> key concepts",
     and what waits: lessons from work that are open, and `lessonsWaiting` with the stage they
     wait for.
   - Then this tip, as is: "💡 If the message box pre-fills an answer, that is Claude Code's
     prompt suggestion. Turn it off: Settings → Claude Code in the desktop app, `/config` in the
     CLI, or `promptSuggestionEnabled` set to `false` in `~/.claude/settings.json` for the Cursor
     or VS Code extension."
2. **Path lessons.** Teach each concept of `path.next` (pins first, then the current stage), by
   "Path lesson" in reference.md. Done when each has a lesson, or the developer chose to stop.
3. **Checks first.** For each `checkFirst` concept: `graph_get_concept`, one check question at
   `nextCheckLevel`, grade it, `evidence_record` with `source: answer`,
   `context: learning_session`, then the right answer in 1–2 sentences.
4. **Lessons from work, oldest first.** Skip this step, background consolidation included,
   while `path.current` is `orientation`: every lesson from work waits for it, so consolidating
   now would only cost time and money.
   - Take `next` from `handoffs_pending`: the oldest handoff with an open lesson. Teach only its
     lessons with `open: true`, by "Lesson from work" in reference.md.
   - After 2 consolidations in a row that give no open lesson, stop consolidating for this
     session and go to step 5.
   - When `next` is null and `readySessions` is not empty, start the
     `learning:session-consolidator` agent for the oldest ready session and wait for its reply.
     Its prompt: "Consolidate work session <sessionId>. projectRoot: <your working directory>."
     Then call `handoffs_pending` again. A reply with no handoff, or a handoff whose lessons all
     wait, means: take the next ready session.
   - While you teach, start the consolidator for the next ready session in the background, so
     the next lesson doesn't wait. Run one consolidator at a time: when one is already running,
     wait for its reply instead of starting another.
   - Done when no open lesson and no ready session is left.
5. **Checkpoint.** After every 3 lessons of any kind, ask the checkpoint question; "stop" goes to
   step 6. When everything open is taught, call `handoffs_pending` again: a stage may have
   opened, which brings new path lessons (step 2) and opens waiting lessons from work.
6. **End.** Show a table of this session: lesson or check, concept, result (the band from
   `evidence_record`). Say the current stage, what is left, and that `/learning:learn` resumes
   there and `/learning:map` shows the whole path.
