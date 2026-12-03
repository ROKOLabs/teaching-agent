# Project graph format

## Files

```
.learning/
  project-graph.yaml        # the root
  areas/<area-id>.yaml      # one file per area; the path comes from the area id
```

```yaml
# .learning/project-graph.yaml
project: payments-api                 # the repo name
stacks: [dotnet]                      # the stacks agreed in step 2
validated: { by: null, date: null }   # always null in a draft; a backend developer fills it in
priorities:                           # generic and stack concept ids from graph_list_concepts
  data.transactions.basics: required
  dotnet.async.cancellation: required
  data.indexes.basics: useful
areas:
  - id: payments
    name: Payments
    summary: The payments API, idempotency keys and payment states.
  - id: settlement
    name: Settlement
    summary: The background worker that settles captured payments.
```

```yaml
# .learning/areas/payments.yaml
area: payments                        # the same id as in the root's list
validated: { by: null, date: null }
concepts:
  - id: project.payments.idempotency-keys
    name: Our idempotency keys
    summary: A payment and its idempotency key are inserted in one transaction, so a retried request returns the first payment instead of charging twice.
    buildsOn: [api.http.idempotency, data.transactions.basics]
    pointers: [src/Payments/PaymentService.cs, docs/adr/0003-idempotency-keys.md]
  - id: project.payments.payment-states
    name: Payment states
    summary: A payment moves from authorized to captured to settled, or to refunded or failed.
    pointers: [db/migrations/001_init.sql]
    domain: true
```

- Every priority key and every `buildsOn` id is an id that `graph_list_concepts` returned, or a
  project concept id from any area.
- Priorities of generic concepts live only in the root. Project concepts carry their own
  defaults (required, or optional with `domain: true`) and an optional `priority`.
- There is no limit on concepts or areas. The coverage checklist decides when the graph is
  complete.

## Update mode

- Keep existing ids, so the developers' evidence stays attached to them. A concept that moves to
  another area gets the new area's id prefix; mention the move in the review.
- Pass only changed files to validate and write. Every changed file has
  `validated: { by: null, date: null }`, so a backend developer reviews it again; unchanged files
  keep their validation.
- An area that no longer exists: drop it from the root's `areas` list and pass its id in
  `remove`. Its preferences file goes with it.

## Preferences

How the team wants an area taught. One file per area, `preferences/<area-id>.yaml`, and one for
the whole project, `preferences/project.yaml`. Each item is one line in the team's words.

```yaml
# .learning/preferences/payments.yaml
area: payments                        # project.yaml has  scope: project  instead
expert: { name: Jane Doe, date: 2026-12-03 }   # null while every item is proposed
terms:                                # the team's words, and what they mean here
  - text: "idempotency key = the Idempotency-Key header value we store with each payment"
    concepts: [project.payments.idempotency-keys]   # optional: the concepts it is about
    status: approved                  # approved by the expert, or proposed
    source: { kind: doc, path: docs/adr/0003-idempotency-keys.md }   # doc or code; optional
stress:                               # what a newcomer must get right
  - text: Insert the payment and its key in one transaction.
    status: approved
skip: []                              # what to keep brief unless the developer asks
conventions: []                       # how the team writes code here
# project.yaml only, optional: limits: { items: 25, chars: 300 }
```

- **The expert.** Someone with expertise in the area; it doesn't have to be a lead. Ask, and
  trust the answer. Take the name from `git config user.name`, confirm it with the developer,
  and set `expert` to that name and today's date. Approved items need an expert.
- **Candidates** come from the scanners (part 3 of their output) or your own reading, by step 5
  of [area-scanner.md](${CLAUDE_PLUGIN_ROOT}/agents/area-scanner.md). A candidate that holds for
  every area (a root `CLAUDE.md` rule, a repo-wide naming pattern) goes to `project.yaml`
  instead of an area file. Drop candidates the file already has.
- **Review with an expert.** Show one table per list that has items: #, the item, its status
  (approved, proposed or new) and its source (`doc` or `code` with the path). Ask in text:
  "Answer 'accept all', 'drop 3, 5', 'change 2 to …', or add your own." Apply the answer: the
  kept items become `approved`, and the expert's own items are `approved` with no `source`.
- **Structure.** When an item means a stage or a priority ("teach the outbox early", "this is
  optional for frontend developers"), offer to set the area's `path` in the root or the
  concept's `priority` as well. Say that the changed graph file then needs validation again.
- **Without an expert.** Write the candidates as `proposed`, keep `expert` as it is (null for a
  new file), and change no approved item.
- **Limits.** Validation warns above 15 items per list or 200 characters per item (unless
  `project.yaml` sets `limits`), because readers show only that many. Show the warning, and let
  the expert merge items, drop some, or raise the limits in `project.yaml`.

## Preferences mode

For the notes "preferences <area id>" or "preferences project", or the menu's second choice.

1. **The area.** It must be in the root's area list, or be `project`. Read its preferences file
   when there is one. Done when you know the area and its current items.
2. **The expert.** Ask in text whether the developer has expertise in the area (for `project`:
   in the project as a whole). Done when you know, and have the confirmed name for an expert.
3. **Candidates.** Call `project_scan`. When the area's folders hold fewer than 100 files, read
   its docs and code yourself by step 5 of area-scanner.md; otherwise start one
   `learning:area-scanner` with the area, its folders, its current preferences file, and
   "preference candidates only". For `project`, read the repo's root docs. Done when you have
   the candidates.
4. **Review**, by "Preferences" above: tables for an expert; for anyone else, the candidates
   become `proposed`. Done when the expert accepts, or the candidates are kept as proposed.
5. **Validate and write.** Call `project_graph_validate`, then `project_graph_write` with the
   preferences file (and any graph file the expert changed), with `replace: true` when it
   exists. Done when it is written, or nothing changed.
6. **Hand off.** Say what was written. Proposed items wait for the expert's run; ask them to
   commit `.learning/` on a branch and open a PR as usual.
