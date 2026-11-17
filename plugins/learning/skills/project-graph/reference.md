# Project graph rules

## Shape

```yaml
project: payments-api                 # the repo name
stacks: [dotnet]                      # the stacks agreed in step 2
validated: { by: null, date: null }   # always null in a draft; a backend developer fills it in
priorities:                           # generic and stack concept ids from graph_list_concepts
  data.transactions.basics: required
  dotnet.async.cancellation: required
  data.indexes.basics: useful
concepts:                             # project-specific concepts
  - id: project.idempotency-keys
    name: Our idempotency keys
    summary: A payment and its idempotency key are inserted in one transaction, so a retried request returns the first payment instead of charging twice.
    buildsOn: [api.http.idempotency, data.transactions.basics]
    pointers: [src/Payments/PaymentService.cs, docs/adr/0003-idempotency-keys.md]
  - id: project.payment-states
    name: Payment states
    summary: A payment moves from authorized to captured to settled, or to refunded or failed.
    pointers: [db/migrations/001_init.sql]
    domain: true
```

Every priority key is an id that `graph_list_concepts` returned. Every `buildsOn` id is one too.

## Priorities

- **required**: the project uses the concept, *and* a frontend developer's backend task will
  touch it. Typical: the API contract (status codes, validation, error responses), the data
  access pattern that feature code uses, transactions in feature code, async and cancellation in
  request handlers. Aim for 8–12. Onboarding checks every required concept, in about 30 minutes.
- **useful**: the project uses it, but mostly in code the backend team owns: infrastructure,
  workers, deployment, tuning.
- **optional**: rarely; for concepts the project touches only at the edges.
- A concept that is **not seen** in step 4 gets no priority.

## Project concepts

Up to 6. A project concept is a mechanism or rule specific to this repo that a frontend
developer must understand to change it safely: an outbox, an idempotency scheme, a tenancy
rule, an auth flow, a calculation pipeline.

- `id`: `project.<kebab-name>`.
- `name`: a few words; "Our ..." helps.
- `summary`: one sentence on what it does and why, in the project's own terms.
- `buildsOn`: the generic or stack concepts it relies on.
- `pointers`: repo-relative paths of files or folders you opened in step 4.
- `domain: true` for business domain knowledge (states, pricing rules) rather than backend
  technique. Domain concepts default to optional; others default to required.

## Update mode

- Keep existing ids, so the developers' evidence stays attached to them.
- Set `validated` back to `{ by: null, date: null }` whenever anything changes.
- In step 6, list each added, removed or changed priority and project concept.
