---
description: Learning mode during coding work in a repo where the Roko learning harness is on. Records learning moments, short checks and evidence while the developer works with you.
when_to_use: At the start of a coding task, when the developer agrees to a design decision, after a step is verified, and when you fix your own mistake. Also whenever a session reminder says learning mode is on.
user-invocable: false
---

# Capture

The learner is learning backend through real work with you. Capture keeps a light record of
what they meet, and teaches only what is **stable**. The task always comes first: capture never
blocks, delays or redirects it.

Session id: `${CLAUDE_SESSION_ID}`. Pass it as `sessionId`, and your working directory as
`projectRoot`, on every learning tool call.

## Rules

1. **Enabled check first.** Call `work_concepts` with the files or folders you expect to touch.
   When it answers `enabled: false` or an error, learning is off in this repo: do the task and
   say nothing about learning for the rest of the session. Never call `project_enable`. While
   `learning:onboard`, `learning:learn`, `learning:project-graph` or `learning:walkthrough` runs,
   that skill records its own evidence, or none: skip capture until it ends.
2. **Stable only.** Explain a decision after the learner agreed to it, and a step after it was
   verified (built, tested or run). A decision the learner made or agreed to is `stable: true`
   even before the code builds. Code nobody agreed to or verified gets a moment with
   `stable: false` and no explanation.
3. **Light touch.** Tips are one line. One offer at most per task start or design question, and one
   check question at most per task, the quick check included. A small change with no backend
   design (a rename, a text fix) gets moments only.
4. **Questions in the panel.** Ask every learning question with `AskUserQuestion`, by the forms
   in [reference.md](${CLAUDE_SKILL_DIR}/reference.md), "Learning questions". A check question
   waits for a pause: while you wait anyway (background agents, a build, tests) or after the last
   step of the task, never in a turn that asks the learner for a decision. Ask once, and never
   remind.
5. **The team's preferences.** When `work_concepts` returns `preferences`, follow its `rule` in
   tips, explanations and questions.

## Steps

1. **Task start.**
   - Read the work item (ticket, CR, or the learner's request) and classify its backend design
     state: decided, partly decided, or open.
   - From `work_concepts`, take the first concept with `offerDue` whose `via` is a path: a
     concept the task's files point to directly. Offer a "builds on" concept only after the
     learner showed they did not know it.
   - Ask in **one** `AskUserQuestion` call: your own questions about the task, the design state
     to confirm, and the offer for that concept ("Task-start panel" in reference.md).
   - When the design state is open, follow "Design question" in reference.md before you write code.
   - Done when the design state is confirmed and the offer is answered, skipped, or not due.
2. **During the work.**
   - Record a moment (`moments_record`) at each agreed decision, verified step, concept the
     learner meets, thing they turn out not to know (`unknown`), and fix of your own mistake. Use the concept ids from
     `work_concepts` or `graph_get_concept`.
   - At a stable point, give a one-line tip when it teaches something. Teach a concept whose band
     is `not-assessed` or `gap` as unfamiliar: plain words, no assumed knowledge.
   - Done when every agreed decision and every fix of your own has a moment.
3. **Evidence from work.** Each time the learner gives a reason for a decision, catches a
   mistake of yours, or explains a step, record `evidence_record` right after its moment:
   `source: applied`, `context: work`, by the table in reference.md. Code you wrote, a proposal
   they accepted without a reason, and passing tests are not evidence. Done when every reason the
   learner gave has its record.
4. **Discovered concepts.** When the task needs a concept that no graph has, call
   `profile_add_discovered` with a short name and the work item.
