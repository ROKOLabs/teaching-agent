# Learn reference

## One lesson

About 4 minutes. A lesson from `next` in `handoffs_pending` has an `id`, a `title`, `whatHappened`, `keyPoint`,
`developerReasoning`, `codeRefs` and `conceptIds`; teach the first concept id, and name the
others only when they help.

1. **Prepare.** `graph_get_concept` for the concept: its band, `level`, `nextCheckLevel`,
   summary, `can` statements, `resources` and `pointers`. For a project concept, read 1–2 of its
   pointers (or the lesson's `codeRefs`) so you can talk about this project's code.
2. **The lesson message.** Head it "Lesson: <title> (<work item>)". Then:
   - **What happened:** `whatHappened` in 2–3 sentences, with the file, and the developer's own
     reasoning when there is one.
   - **The concept**, by the developer's band:

     | Band | Teach |
     | --- | --- |
     | `not-assessed`, `gap`, `introduced` | A plain explanation in 3–5 sentences, no assumed knowledge, tied to their code. Check at level 1 or 2. |
     | `familiar` | One or two sentences on the key point, then a level-3 scenario. |
     | `proficient` | The key point in one sentence, then a level-4 design question, or skip the check. |

   - When the handoff's `source` is `moments`, say once that the session's transcript is gone and
     the lesson rests on the recorded moments only.
3. **Check.** One check panel. Grade it, `evidence_record` with `source: answer`, the `level`,
   `selfConfidence`, `context: learning_session`, the `question`, a short `note`, and
   `sessionId`.
4. **Answer and reading.** Start the next message with the right answer in 1–2 sentences and
   `keyPoint` when the answer missed it. Then where to read more: the concept's `resources`
   (official docs for the project's versions) for a generic or stack concept, its `pointers` for
   a project concept.
5. **Feedback.** One feedback panel, then `feedback_record` and `handoffs_mark_done` with the
   lesson id. Done when both are recorded.

## Question rules

Write and grade questions by the onboard skill's rules (`../onboard/reference.md`, next to this
file's folder): levels, scenarios not definitions, the grading table, the re-ask for an answer
on another angle.

## Panels

Every question goes through `AskUserQuestion`. The panel adds an "Other" choice by itself, where
the developer types their own answer. Where `AskUserQuestion` is not available (another agent,
`claude -p`), ask the same questions in text, one panel per message, as the last section of the
message, and wait for the answer.

### Check panel

| Question | Header | Options |
| --- | --- | --- |
| The check question, under about 300 characters. At level 2 and up, end it with "(type your answer in Other)". | `Check` | Level 1: its answer choices. Level 2 and up: "I don't know, show me the answer", "Skip this one". |
| "How sure are you?" | `Confidence` | "Low", "Medium", "High" |

"I don't know" is `outcome: dont_know`. "Skip this one", or no answer: record nothing.

### Feedback panel

| Question | Header | Options |
| --- | --- | --- |
| "How useful was this lesson?" | `Useful?` | "Useful", "OK", "Not useful" |
| "Is anything in it wrong? If so, say what in Other." | `Wrong?` | "No, it's right", "Not sure" |

An answer in Other on the second question is `wrong: true` with that text as the `note`. With
no answer, record nothing and still mark the lesson done.

### Checkpoint panel

After every 3 lessons: "That's about 15 minutes. Continue, or stop here? Your progress is
saved." Header `Continue?`, options "Continue", "Stop here".
