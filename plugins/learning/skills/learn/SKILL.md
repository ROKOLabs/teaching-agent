---
description: Run a learning session (about 15 minutes) with lessons from the developer's own recent work, at their level. They can stop at any time; the next run resumes.
argument-hint: "[notes]"
disable-model-invocation: true
allowed-tools: mcp__plugin_learning_learning__handoffs_pending mcp__plugin_learning_learning__graph_get_concept mcp__plugin_learning_learning__evidence_record mcp__plugin_learning_learning__feedback_record mcp__plugin_learning_learning__handoffs_mark_done Read Glob Grep
disallowed-tools: Write Edit NotebookEdit
---

# Learn

A learning session teaches the developer backend through their own recent work: each lesson
starts from what happened in a work session, explains the concept at their level, checks it
once, and asks for feedback. Nothing here is a test of the developer's performance; the results
stay on their machine.

Session id: `${CLAUDE_SESSION_ID}`. Pass it as `sessionId`, and your working directory as
`projectRoot`, on every learning tool call.

Notes from the developer: $ARGUMENTS

## Rules

1. **Stop means stop.** When the developer says stop, end at once with the summary of step 5.
   Progress is saved per lesson, so the next run resumes at the next lesson.
2. **Questions in text.** Ask every question in plain text, one at the end of its message, by
   the forms in [reference.md](${CLAUDE_SKILL_DIR}/reference.md), "Questions". Ask once, and
   never remind.
3. **Their work first.** Every lesson starts from what happened in their session, never from a
   textbook definition.

## Steps

1. **Start.** Call `handoffs_pending`.
   - Learning not enabled: tell the developer to run `/learning:onboard` first, and stop.
   - A warning that this checkout has no project graph: tell the developer to run the session in
     the checkout that has `.learning`, and stop.
   - No open handoffs, no ready sessions and no `checkFirst`: say there is nothing to learn yet
     (mention `runningSessions` when it is above 0, because those become ready later), suggest
     `/learning:onboard`, and stop.
   - Otherwise say in one line what is waiting: lessons left, work sessions to go through.
2. **Checks first.** For each `checkFirst` concept: `graph_get_concept`, one check question at
   `nextCheckLevel` ("Questions" in reference.md), grade it, `evidence_record` with
   `source: answer`, `context: learning_session`, then the right answer in 1–2 sentences. Done
   when each `checkFirst` concept has an answer or was skipped.
3. **The next handoff, oldest work first.**
   - Take `next` from `handoffs_pending`: the oldest open handoff with its lessons left.
   - When none is open, start the `learning:session-consolidator` agent for the oldest ready
     session and wait for its reply. Its prompt: "Consolidate work session <sessionId>.
     projectRoot: <your working directory>." Then call `handoffs_pending` again. A reply with no
     handoff means that session had nothing backend to teach: take the next one.
   - While you teach a handoff, start the consolidator for the next ready session in the
     background, so the next lesson doesn't wait. Run one consolidator at a time: when one is
     already running, wait for its reply instead of starting another.
   - Done when you have a handoff with lessons left, or none is left: then go to step 5.
4. **Lessons.** Teach each lesson that is not done, in order, by "One lesson" in reference.md.
   After every 3 lessons ask the checkpoint question; "stop" goes to step 5. When the handoff
   is done, call `handoffs_pending` again and go back to step 3.
5. **End.** Show a table of this session: lesson or check, concept, result (the band from
   `evidence_record`). Say what is left (lessons, work sessions) and that `/learning:learn`
   resumes there.
