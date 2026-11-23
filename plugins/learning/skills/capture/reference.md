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

## The offer

When a concept from `work_concepts` has `offerDue: true`, ask once, in one line:

> This task uses **<concept name>**. Quick check now (about 2 minutes), "I know this", or "not now"?

| Answer | What you do |
| --- | --- |
| Quick check | Ask one scenario question at the concept's `nextCheckLevel`, by the question rules of the onboard skill (`../onboard/reference.md`, next to this file's folder). Ask how sure they are, grade it, give the right answer in 1–2 sentences, and call `evidence_record` with `source: answer`, the `level`, `context: work` and `sessionId`. |
| "I know this" | `evidence_record` with `source: self_rating`, `outcome: correct`, `context: work`. |
| "Not now" | `offer_decline` with the concept id. Record no evidence. |

Then go back to the task.

## Evidence from work

Record only what the developer did. One record per clear event.

| The developer… | `evidence_record` |
| --- | --- |
| made a design decision and justified it | `source: applied`, `outcome: correct` |
| caught or corrected a mistake of yours | `source: applied`, `outcome: correct` |
| explained a step in their own words, correctly | `source: applied`, `outcome: correct` |
| showed a clear wrong understanding (a wrong prediction, a wrong reason) | `source: applied`, `outcome: wrong` (a weak sign) |
| answered your inline check question | `source: answer`, the `level`, graded as in the offer |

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
