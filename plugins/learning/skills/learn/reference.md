# Learn reference

## Path lesson

About 4 minutes, for a concept of `path.next`.

1. **Prepare.** `graph_get_concept`: band, `nextCheckLevel`, summary, `can` statements,
   `resources`, `pointers`. For a project concept, read 1–2 of its pointers. For an orientation
   concept, find where this project does it, starting from the pointers of the `overview` area's
   concepts: the hosts, an entry point, the code it calls, a worker (`Glob` and `Read`, a few
   files).
2. **The lesson message.** Head it "🧭 **<stage>: <concept name>**". Then:
   - **The idea** in plain words, 3–5 sentences, no assumed knowledge. For an orientation concept,
     draw the flow as a small text diagram with this project's real names.
   - **In this project:** where it lives, with 1–2 file paths, and the developer's work items from
     `path.next` when there are any ("you met this in PAY-123").
3. **Check, answer and reading** as in "Lesson from work", steps 3–4.
4. **Feedback.** The feedback question, then `feedback_record` with `conceptId`. Done when the
   check and the feedback are recorded; the `learning_session` evidence moves the concept on.

## Lesson from work

About 4 minutes, for a lesson of `next` with `open: true`. It has an `id`, a `title`,
`whatHappened`, `keyPoint`, `developerReasoning`, `codeRefs` and `conceptIds`; teach the first
concept id, and name the others only when they help.

1. **Prepare.** `graph_get_concept` for the concept: its band, `level`, `nextCheckLevel`,
   summary, `can` statements, `resources` and `pointers`. For a project concept, read 1–2 of its
   pointers (or the lesson's `codeRefs`) so you can talk about this project's code.
2. **The lesson message.** Head it "📘 **Lesson: <title>** (<work item>)". Then:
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
3. **Check.** One check question (see "Questions"). Grade it, `evidence_record` with
   `source: answer`, the `level`, `selfConfidence`, `context: learning_session`, the
   `question`, a short `note`, and `sessionId`.
4. **Answer and reading.** Start the next message with the grade and the right answer in 1–2
   sentences, and `keyPoint` when the answer missed it. Then where to read more: the concept's
   `resources` (official docs for the project's versions) for a generic or stack concept, its
   `pointers` for a project concept.
5. **Feedback.** The feedback question, then `feedback_record` and `handoffs_mark_done` with the
   lesson id. Done when both are recorded.

## Question rules

Write and grade questions by the onboard skill's rules (`../onboard/reference.md`, next to this
file's folder): levels, scenarios not definitions, the grading table, the re-ask for an answer
on another angle.

## Questions

Ask in plain text: a learning session has nothing else competing for the developer's attention.
Put one question at the end of its message, then wait for the answer. Ask once, and never remind.
Keep the emojis to these markers.

**Check** (also the checks of step 3 in SKILL.md), under about 300 characters:

> ❓ **Check** - **<concept name>**: <the question>
>
> How sure are you: low, medium or high? "I don't know" is a fine answer.

A level-1 question lists its choices as A, B, C. "I don't know" is `outcome: dont_know`. "Skip",
or a reply about something else: record nothing.

**After the answer**, at the start of the next message:

> ✅ Correct / 🟡 Partly / ❌ Not quite - 💡 <the right answer in 1–2 sentences>
>
> 📚 Read more: <resources or pointers>

**Feedback**, after the reading:

> 🗳️ **Feedback** - How useful was this lesson: useful, OK or not useful? Is anything in it wrong?

Map the reply to `rating`. When they say something is wrong, record `wrong: true` with their
words as the `note`. A reply without feedback: record nothing and still mark the lesson done.

**Checkpoint**, after every 3 lessons:

> ⏸️ That's about 15 minutes. Continue, or stop here? Your progress is saved.
