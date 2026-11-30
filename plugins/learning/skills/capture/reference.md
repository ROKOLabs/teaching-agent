# Capture reference

## Moments

| Type | Record it when | Example summary |
| --- | --- | --- |
| `decision` | The developer made or agreed to a design decision | Kept the key insert and the payment insert in one transaction, so a retry can't charge twice |
| `concept` | A graph concept came up in the work | The refund path reuses the idempotency key check |
| `pattern` | The task follows a project pattern | New endpoint follows the service + repository split of PaymentService |
| `gap` | The developer didn't know something the task needed | Didn't know that a background service needs a scoped DbContext per batch |
| `agent_fix` | You fixed your own mistake, found by a test, the build, or the developer | Moved SaveChanges inside the transaction; the test showed a partial write |

`stable: true` only for an agreed decision or a verified step. Put the developer's own reasoning,
summarized, in `developerReasoning`. `workItem` is the ticket or CR id when there is one.

## Learning questions

Every learning question goes through `AskUserQuestion`. The panel adds an "Other" choice by
itself, where the developer types their own answer.

### Task-start panel

One call, in this order, 4 questions at most:

| Question | Header | Options |
| --- | --- | --- |
| Your own questions about the task, 2 at most | your own | your own |
| "I read this task's backend design as <state>: <reason in a few words>. Is that right?" | `Design` | "Decided", "Partly decided", "Open". Put your reading first and add "(my reading)" to it. |
| Only when a concept is due (SKILL.md, step 1): "This task uses <concept name>. Want a short learning check on it?" | `Learning` | "Quick check (about 2 min)", "I know this", "Later, in a learning session" |

Ask any further task questions after these answers. An offer at a design moment is the same
`Learning` question, alone or next to your design questions.

### Check panel

For the quick check and the inline check question. Ask it while you wait anyway (background
agents, a build, tests) or after the last step of the task, never in a turn that asks the
developer for a decision. One call, 2 questions:

| Question | Header | Options |
| --- | --- | --- |
| The check question at the concept's `nextCheckLevel`, by the question rules of the onboard skill (`../onboard/reference.md`, next to this file's folder). Keep it under about 300 characters. At level 2 and up, end it with "(type your answer in Other)". | `Check` | Level 1: its answer choices. Level 2 and up: "I don't know, show me the answer", "Later, in a learning session". |
| "How sure are you?" | `Confidence` | "Low", "Medium", "High" |

Grade the answer by the onboard rules and record `evidence_record` with `source: answer`, the
`level`, `selfConfidence`, `context: work` and `sessionId`. "I don't know" is `outcome: dont_know`.
Then start your next message with a "Learning" heading and the right answer in 1–2 sentences,
before anything about the task.

### Skipped or no panel

- A question the developer skips, answers with something unrelated, or that the panel continued
  past: record nothing, and ask no learning question again in this task. Never remind.
- Where `AskUserQuestion` is not available (another agent, `claude -p`), ask the same question in
  text, alone in the last section of your message under a "Learning check" heading. The offer is
  one line: "This task uses **<concept name>**. Quick check now (about 2 minutes), 'I know
  this', or 'later, in a learning session'?"

## The offer answers

| Answer | What you do |
| --- | --- |
| Quick check | Ask the check panel at the next wait or after the last step of the task. |
| "I know this" | `evidence_record` with `source: self_rating`, `outcome: correct`, `context: work`. |
| "Later, in a learning session" | `offer_decline` with the concept id. Record no evidence. The same answer to a check panel also calls `offer_decline`. |

Then go back to the task.

## Evidence from work

Record only what the developer did. One record per clear event.

| The developer… | `evidence_record` |
| --- | --- |
| made a design decision and justified it | `source: applied`, `outcome: correct` |
| caught or corrected a mistake of yours | `source: applied`, `outcome: correct` |
| explained a step in their own words, correctly | `source: applied`, `outcome: correct` |
| showed a clear wrong understanding (a wrong prediction, a wrong reason) | `source: applied`, `outcome: wrong` (a weak sign) |
| answered your inline check question | `source: answer`, the `level`, graded as a quick check |

Always `context: work`, the `sessionId`, and a short `note` on what they did, in your words.
Never record: code you wrote, a proposal they accepted without a reason, passing tests, or a
question they asked.

## Design moment

For an open design state (a Chorus CR, a business-only ticket), before writing code:

1. Ask an open question first: "How would you approach this? What matters most here?"
2. Add what they missed. Offer options only when they are stuck.
3. Ask them to justify the decision. Record it as a `decision` moment, and as `applied` evidence
   when the justification is sound.

When the decision touches a concept with level 1 or below for this developer, explain the
concept briefly first, then ask a narrower open question.

For a partly decided state, teach the gaps the developer must fill. For a decided state, explain
the decisions and ask the developer to predict or critique one of them.

## Tips

- One line, at a stable point, about the concept behind what just happened.
- Name the concept and, for a project concept, the file where it lives.
- Skip the tip when the developer already showed they know it (band `familiar` or `proficient`).
