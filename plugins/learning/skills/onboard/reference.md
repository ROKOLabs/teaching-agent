# Questions and grading

## Levels

| Level | Question | Shows |
| --- | --- | --- |
| 1 | Multiple choice after a one-line explanation | Recognizes the concept |
| 2 | "In your own words, what… and why…" | Can explain |
| 3 | A scenario: "what happens if…", "what fails when…" | Can apply |
| 4 | An open design question, or a short code review | Can decide |

`nextCheckLevel` is 2 for a concept without answers. Ask at that level; after a correct answer
go one level deeper.

## Writing a question

- Ask about a **scenario**, never for a definition. Good: "Two requests capture the same payment
  at once. What happens with our idempotency key, and why?" Weak: "What is an idempotency key?"
- Target one `can` statement and pass it as `canStatement`. For a project concept, build the
  scenario from the code you read in its pointers and name the files.
- Name the angle: say what the answer should be about (what fails, which component decides, why
  it is built this way). A scenario has several valid angles, and a developer who picks another
  one shows nothing about the one you meant.
- Keep it short enough to answer in a minute or two.
- Every question accepts "I don't know"; say so the first time.
- Multiple choice (level 1 only): 3–4 options, the wrong ones from common misconceptions, the
  right one not recognizable by length or hedging, and "I don't know" as the last option.

## Grading

| Outcome | When |
| --- | --- |
| `correct` | The main point and the reason are right |
| `partial` | The main point is right, the reason is missing or partly wrong |
| `wrong` | The main point is wrong |
| `dont_know` | The developer says they don't know, or skips |

Grade what was said, not what the developer probably meant. A correct answer with low
confidence is still `correct`; the model weighs the confidence itself.

- **Another angle.** When the answer is right but answers a different question than the one you
  meant, the question was unclear, not the developer. Say that the answer is right, name the
  angle you meant, and ask once more. Record only the second answer. The re-ask counts toward
  the 2 questions per concept.
- **How they would find out.** At levels 3 and 4, an answer that names the right place to look
  or the right next step, without the result, is `partial`.
