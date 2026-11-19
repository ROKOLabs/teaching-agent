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
  `remove`.
