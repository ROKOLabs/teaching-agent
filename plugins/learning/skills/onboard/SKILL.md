---
description: Run the next short onboarding part (about 10 minutes) that checks what the developer already knows about this project's backend.
argument-hint: "[notes, for example 'areas calc-engine' to change the focus]"
disable-model-invocation: true
allowed-tools: mcp__plugin_learning_learning__project_graph_status mcp__plugin_learning_learning__onboarding_next mcp__plugin_learning_learning__graph_get_concept mcp__plugin_learning_learning__evidence_record Read Glob Grep
disallowed-tools: Write Edit NotebookEdit
---

# Onboard

Onboarding finds out what the developer already knows, one short part at a time, so later
lessons start at the right level. It is a **check**, not a lesson: ask, grade, give the right
answer in a sentence or two, and move on. Nothing here is a test of the developer's performance;
the results stay on their machine.

Pass your working directory as `projectRoot` on every learning tool call. When a tool returns
`preferences`, follow its `rule` in every question and answer.

Notes from the developer: $ARGUMENTS

## Steps

1. **Project.** Call `project_graph_status`. Without a project graph, tell the developer to run
   `/learning:project-graph` first, and stop. Done when the graph exists.

2. **Focus.** Call `onboarding_next`. When it answers that learning is not enabled for this
   project, call `project_enable` (the developer approves it once per project) and call
   `onboarding_next` again. When `focusAreas` is null, or the notes name areas, show
   the `areas` as a table (name, summary, `requiredConcepts`) and ask which 1–2 areas the developer
   works in. Call `onboarding_next` again with their `focusAreas`. Done when `part` is set, or
   when `part` is null because everything is checked: then say so and stop.

3. **Triage.** Show "Part N of M, <stage>, about X minutes" (`progress.partNumber`,
   `progress.partsOf`, the concepts' `stage`, `part.minutes`; for an extra part say "extra part,
   K left"). Parts follow the learning path: orientation (how the backend is organized) first,
   then foundations, core and advanced. Show this tip once per run, as is: "💡 If the message
   box pre-fills an answer, that is Claude Code's prompt suggestion. Turn it off: Settings →
   Claude Code in the desktop app, `/config` in the CLI, or `promptSuggestionEnabled` set to
   `false` in `~/.claude/settings.json` for the Cursor or VS Code extension." List the part's concepts by name. Ask once, for all of them: know it, heard of it, or never heard of it. Record each
   "never heard of it" with `evidence_record` (`source: self_rating`, `outcome: dont_know`,
   `context: onboarding`) and skip its questions. "Know it" and "heard of it" only send the
   concept to the checks; the checks record the evidence. Done when every concept has a triage
   answer.

4. **Checks.** For each remaining concept, in the part's order:
   - Prepare: `graph_get_concept` gives the `can` statements and `nextCheckLevel`. A project
     concept has no `can` statements: read 1–2 of its `pointers` and ask about this project's
     code.
   - Ask one question at `nextCheckLevel`, by the rules in [reference.md](${CLAUDE_SKILL_DIR}/reference.md).
     Then ask how sure they are: low, medium or high.
   - Grade it by the rules in reference.md (`correct`, `partial`, `wrong`, `dont_know`; an
     answer on another angle gets a re-ask, not a grade), give the right answer in 1–2
     sentences, and call `evidence_record` with `source: answer`, the `level`, `outcome`,
     `selfConfidence`, `context: onboarding`, the `question`, the `canStatement` it targeted,
     and a short `note` on what the answer showed (not the developer's own words).
   - Correct: ask one question a level deeper (up to 4). Wrong or "I don't know": when
     `graph_get_concept` lists prerequisites, ask one question on the most basic one, record it,
     and move on.
   - At most 2 questions per concept, a re-ask included.

   Done when every concept of the part has at least one record.

5. **End of part.** Show a table: concept, result (the band from the last `evidence_record`).
   Call `onboarding_next` and tell the developer what is left: required parts, or that the required
   parts are done and extra parts remain. Offer the next part now or later; they can run
   `/learning:onboard` any time. Done when the developer has chosen.
