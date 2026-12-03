# Learning Harness v1: Design

Source of truth for the pilot implementation. Summarizes the "Teaching Mode" proposal
(Phase 1 tab). If something here conflicts with the code, raise it rather than guessing.

## 1. How it works

```
Work session ──► session hooks ─────► pending sessions ──► learning session ──► personal graph
 (capture skill:   (record session     (queue, local)       (consolidates         (level and
  moments + tips)   id and                                   transcripts into      confidence per
                    transcript path)                         handoffs, teaches,    concept)
                                                             records evidence)
        ▲                                                                                 │
        └──────────────── personal graph decides what to explain and ask ◄───────────────┘
Shared graphs (generic, stack, project) ground every lesson.
```

- **Work session.** The capture skill records learning moments via MCP tools and shows
  one-line tips only at stable points (agreed decisions, verified steps). In an enabled project
  (§4), a SessionStart hook injects a short reminder to use the capture skill.
- **Session hooks.** Hooks run the bundled CLI and make no model calls.
  - At **SessionStart** the CLI appends the session id and transcript path to the pending
    queue. Cursor's `sessionStart` has no transcript path, so in Cursor the CLI appends the
    entry at the first `stop` event instead. This needs hooks that run in Cursor, which
    depends on the Cursor path chosen in M10 (§5).
  - At **SessionEnd** the CLI marks the entry as ended.
  - Entries are deduplicated by session id, because `/clear` and `/resume` start new or repeated ids.
  - SessionEnd does not fire when the agent process is killed, and Cursor's `sessionEnd` did not
    fire in M0. So `learn` does not wait for SessionEnd: it treats a queued session as ready once
    its transcript has not changed for a quiet period (set in config). It skips entries whose
    transcript file was never created (sessions with no messages).
- **Learning session.** Started by the learner when it suits them. It first consolidates
  pending transcripts into handoffs (dropping notes later fixes invalidated, turning agent
  fixes into lessons), then teaches, then records evidence. A transcript can be gone (Claude Code
  deletes transcripts after 30 days by default, and Cursor's transcript path can be `null`). In
  that case `learn` uses the session's recorded moments only and warns the learner that the
  lesson is based on less context.
  - `learn` takes the work sessions one at a time, oldest first, with no cap. The learner can
    stop at any moment, and the next run resumes at the next lesson.
  - Only sessions with moments are consolidated. A session without moments had no capture, or
    nothing to teach.
  - A session resumed after its consolidation comes back with its newer moments only.

## 2. Work items and design state

The harness treats CRs (Chorus) and tickets the same way. When work starts, the agent reads
the work item and classifies its backend design state; the learner confirms.

| Design state | Typical source | Teaching approach |
| --- | --- | --- |
| Decided | Detailed ticket written by a lead | Explain the decisions; ask the learner to predict or critique them |
| Partly decided | Backend sub-task with some details | Teach the gaps the learner must fill |
| Open | Chorus CR, or a business-only ticket | A design question before implementation |

**Design question.** Open question first ("How would you approach this? What matters most?"),
then the agent adds what was missed, offers options only if the learner is stuck, and
always asks the learner to justify the decision. If the decision touches a concept at
level 1 or below for this learner, explain it briefly first, then ask a narrower open question.

## 3. Knowledge graph

Four layers, merged at read time:

| Layer | File(s) | Owner |
| --- | --- | --- |
| Generic backend | `plugins/learning/graphs/generic/*.yaml` | Experts validate |
| Stack layers | `plugins/learning/graphs/stacks/{node,dotnet,python}/*.yaml` | Stack experts validate |
| Project graph | `<project repo>/.learning/project-graph.yaml` and `.learning/areas/*.yaml` | Area experts validate via PR, per file |
| Teaching preferences | `<project repo>/.learning/preferences/*.yaml` | The area's expert, through the `project-graph` skill; reviewed in the same PR |
| Personal graph | `~/.roko-learning/projects/<project-id>/personal-graph.json` | The learner |

### 3.1 Concept schema (generic and stack layers)

Three levels: subject → topic → concept. A concept is teachable in one session and checkable
with one to three "explain it / predict what fails" questions. Finer details live inside it.

Every graph file has a header that says whether an expert has validated it. The tools return
`draft: true` for every concept from a draft file, so the agent can tell the learner.

```yaml
status: draft                                # draft | validated
validated: { by: null, date: null }          # filled in by the validating expert
concepts:
  - id: data.transactions.isolation-levels   # subject.topic.concept, stable, kebab-case
    name: Transaction isolation levels
    subject: data
    topic: transactions
    summary: How concurrent transactions see each other's changes, and what anomalies each level allows.
    prerequisites: [data.transactions.basics] # only real prerequisites
    can:                                       # grading statements: explain (level 2),
      - explain: why read-committed still allows non-repeatable reads  # predict (3), decide (4)
      - predict: what happens when two requests update the same row concurrently
    stacks: [any]                              # or [node], [dotnet], [python]
    resources:                                 # official docs only, no roadmap.sh content
      - https://www.postgresql.org/docs/current/transaction-iso.html
```

**Stack layers.** A stack's files live in `stacks/<stack>/`, and the folder name is the stack
name. A stack file can do two things:

- **Add concepts.** A stack concept uses the stack name as its subject, for example
  `node.event-loop.blocking-work` with `subject: node` and `stacks: [node]`. Then two stacks can
  cover the same idea without an id clash.
- **Extend a generic concept** under `extends:`, by its `id`. The merge appends the extension's
  `can` and `resources` to the concept, and keeps its `notes` per stack:

```yaml
extends:
  - id: data.access.connection-pooling
    can:
      - predict: what happens when a request never releases a pg client
    resources: [https://node-postgres.com/features/pooling]
    notes: Use one pg.Pool per process and release clients in finally.
```

**Which stacks apply.** The `stacks` argument of a tool comes first, then the project graph's
`stacks`. Without either, all stack layers apply, because the project-graph skill needs the full
list before a project graph exists.

### 3.2 Project graph schema

Generated by the agent as the first step on a project, then validated by area experts
through a PR.

The graph is split into a small root file and one file per area of the repo, so an area
expert can review and validate one area at a time:

```
.learning/
  project-graph.yaml        # project, stacks, validated, priorities, the list of areas
  areas/<area-id>.yaml      # the project concepts of one area, with its own validated
```

```yaml
# .learning/project-graph.yaml
project: acme-portal
stacks: [node]
validated: { by: null, date: null }        # filled in by the validating expert
priorities:                                 # generic/stack concepts for this project
  data.transactions.isolation-levels: required   # required | useful | optional
areas:                                      # file: areas/<id>.yaml
  - id: overview                            # always first: how the backend fits together
    name: Overview
    summary: The solution structure, the request flow and the deployables.
  - id: orders
    name: Orders
    summary: Order intake, the outbox and order states.
path:                                       # optional: move concepts or areas between stages (§3.5)
  area:orders: core
  data.indexes.basics: foundations
```

```yaml
# .learning/areas/orders.yaml
area: orders
validated: { by: null, date: null }
concepts:                                   # project-specific concepts of this area
  - id: project.orders.outbox               # project.<area>.<concept>
    name: Our transactional outbox
    summary: How we publish events reliably after DB writes.
    buildsOn: [data.transactions.basics, messaging.queues.delivery-guarantees]
    pointers: [src/outbox/, docs/adr/0007-outbox.md]  # code and docs where it lives
    domain: false                           # true for business-domain concepts
    priority: required                      # optional; see below
```

- An area file's path comes from its id; the root doesn't store paths. A project concept's
  topic is its area.
- The project's architecture lives here, not in the plugin. The `overview` area's flow concept
  (usually `request-flow`; `message-flow` or `job-flow` in a system driven by messages or jobs)
  names its hops in order in its summary and lists its pointers in the same order. The
  walkthrough orders its stops by them (§6), and the team fixes the order by editing the graph.
- Ids stay stable across updates, because the learners' evidence is attached to them.
- Priorities of generic and stack concepts live only in the root, so areas never conflict.
- Each file has its own `validated`. A changed file resets only its own `validated` to
  `{by: null, date: null}`, so an expert validates the root (stacks, priorities) and
  the areas they own separately.

"Required" means the project uses the concept and frontend developers' tasks touch it. A
project concept is `required` by default, or `optional` when it has `domain: true`. An optional
`priority` field on the concept overrides both. Priority orders onboarding (§6), so it matters
more than the number of concepts.
When a PR changes the architecture, the agent proposes a project-graph update.

**The `project-graph` skill** drafts these files. There is no limit on the number of concepts:
**coverage is the stop rule**. Every service and large folder from `project_scan` maps to an
area, or is listed as "nothing project-specific" in the review. Large repos are not read whole:
`project_scan` returns a bounded summary (stack signals, the most-used packages, folders, docs,
migrations, compose services). The skill then starts one read-only `learning:area-scanner`
subagent per area, in parallel, which reads that area's entry points and returns its concepts as
text. The skill merges the results, reviews them with the developer per area, and writes the
files only through `project_graph_write` (§5).

**Teaching preferences.** How an area is taught comes from the project, not the plugin. The
person who decides is the **area expert**: someone with expertise in it, not necessarily a
lead. Preferences live next to the graph, one file per area plus one for the whole project:

```yaml
# .learning/preferences/payments.yaml   (preferences/project.yaml has scope: project instead of area)
area: payments
expert: { name: Jane Doe, date: 2026-12-03 }   # null while every item is proposed
terms:                                          # the team's words
  - text: "idempotency key = the Idempotency-Key header value we store with each payment"
    concepts: [project.payments.idempotency-keys]   # optional
    status: approved                                # approved | proposed
    source: { kind: doc, path: docs/adr/0003-idempotency-keys.md }   # optional; doc | code
stress: []        # what newcomers must get right
skip: []          # what to keep brief unless the learner asks
conventions: []   # how the team writes code here
# project.yaml only, optional:  limits: { items: 25, chars: 300 }
```

- The files have an `expert` instead of `validated`, so changing a preference never resets an
  area's validation. The PR still shows them for review.
- Nobody edits them by hand. The `project-graph` skill asks "Do you have expertise in <area>?" and
  trusts the answer, taking the name from git. It collects candidates from the area's docs
  (CLAUDE.md, AGENTS.md, README, `docs/`, ADRs, analyzer rules) and code patterns, each marked
  `doc` or `code`. An expert reviews one table per list, accepts, drops or changes items and
  adds their own. A run by someone else writes the candidates as `proposed`, which no reader
  uses until an expert approves them.
- When a preference means a stage or a priority ("teach the outbox early"), the skill offers to
  change `path` or `priority` too; that area file then needs validation again.
- Soft limits (`MODEL.preferences`, 15 items per list and 200 characters per item by default;
  `project.yaml` can raise them): `project_graph_validate` warns, and readers return the first
  items plus how many more there are, logging each cut to `limits.jsonl` (§4).
- The area id `project` is reserved.

### 3.3 Personal graph: levels and confidence

| Level | Checked by | Shows |
| --- | --- | --- |
| 1 Recognizes | Explanation, then multiple choice | Recognizes the concept |
| 2 Can explain | Short answer in own words | Understands what and why |
| 3 Can apply | Scenario: "what happens if…" | Predicts behavior and failures |
| 4 Can decide | Open design question or code review | Makes and defends decisions |

Rules (all numbers are initial values in `server/src/model/config.ts`, tuned in the pilot):

- Confidence is 0–100 per concept, derived from the evidence log, never set directly.
- **Ceilings by evidence type:** level-1 evidence alone caps at 30, level 2 at 55, level 3 at
  80. Above 80 needs level-4 evidence, correct application in real work, or preceptor confirmation.
- **Variety and spacing:** the top band needs evidence from at least two levels, in different
  contexts, on at least two different days.
- **Wrong answers lower confidence;** a later failure outweighs an earlier pass.
- **Level moves both ways:** struggling at level N drops the next check to level N-1.
- **Onboarding cap:** onboarding evidence (single day) cannot exceed the "familiar" band.
- **Bands shown to the learner:** not assessed (no evidence), gap (only negative or
  "I don't know" evidence), introduced (1–34), familiar (35–69), proficient (70–100).

Evidence sources, strongest first: preceptor confirms > applied in real work > level 3–4 answer
> level 1–2 answer > self-rating.

**Applied in real work** means what the learner did themselves, because the agent writes the
code: a design decision they made and justified, an agent mistake they caught or corrected, or a
step they explained in their own words. Code the agent wrote, a proposal the learner accepted,
and passing tests are not evidence. Signs of a wrong understanding count as negative evidence
with low weight: an `applied` record with outcome `wrong` is a **weak sign**. It weighs 0.5,
doesn't change the level, doesn't count as checked for onboarding, and on its own doesn't make
the band `gap`: a concept with only weak signs stays `not-assessed`, so the just-in-time offer
stays due.

**The evidence record** (one JSON line in `evidence.jsonl`):

| Field | Content |
| --- | --- |
| `id`, `at`, `day` | Record id, ISO time, and the learner's local date (for the spacing rule) |
| `conceptId` | A concept of the merged graph or a discovered concept |
| `source` | `answer`, `applied`, `preceptor` or `self_rating` |
| `level` | 1–4; required for `answer` |
| `outcome` | `correct`, `partial`, `wrong` or `dont_know` |
| `selfConfidence` | The learner's rating: `low`, `medium` or `high` (optional) |
| `context` | `onboarding`, `learning_session`, `work` or `exercise` |
| `question`, `canStatement` | The generated question and the `can` item it targeted, so a wrong grade can be traced to a bad question |
| `note`, `sessionId` | A short note, and the session it came from (optional) |

The learner's own answer text is not stored; the note summarizes it.

A **self-rating** maps to an outcome: "I know it well" is `correct`, "I've heard of it" is
`partial`, and "never heard of it" is `dont_know`, which marks a gap without testing.

**The model.** Pure functions in `server/src/model/` compute everything from the evidence
list on every read. Confidence = ceiling × success, then the gates:

1. **Ceiling:** the highest ceiling among correct items. An answer at level 1–4 gives
   30 / 55 / 80 / 100, `applied` and `preceptor` give 100, and `self_rating` gives 30. A
   partial item counts one level lower (a partial level-1 answer gives 15).
2. **Success:** a weighted share of good outcomes, from 0 to 1. Items score 1 (`correct`),
   0.5 (`partial`) or 0 (`wrong`, `dont_know`); a correct answer with low `selfConfidence`
   scores 0.75. Weights: by source (answer 1, applied 1.5, preceptor 2, self_rating 0.5; a weak
   sign 0.5), by
   age (newest ×1, then ×0.7 per older item), and ×1.5 for a wrong answer given with high
   `selfConfidence`. A prior item scoring 0 with weight 0.2 is in the sum, so one answer is
   not full proof.
3. **Gates:** 70 or more needs correct evidence from 2+ levels or sources, in 2+ contexts, on
   2+ days, else the cap is 69 (spacing). When all evidence is from onboarding, the cap is 69.

The highest scores each evidence kind can reach: level 1 ≈ 28, level 2 ≈ 52, level 3 ≈ 75,
level 4 / applied / preceptor ≈ 94.

**Level** walks the evidence in time order: a correct answer at level L raises it to at least
L, a wrong answer or "I don't know" at L lowers it to at most L−1. `applied` counts as level
3 and `preceptor` as level 4. **The next check** follows the latest answer: correct → L+1 (up
to 4), partial → L, wrong or "I don't know" → L−1 (down to 1), no answers yet → 2.

Worked examples:
1. One correct level-2 answer: 55 × 1/1.2 = 46, familiar.
2. Three correct level-3 answers in one learning session: 80 × 2.19/2.39 = 73, capped at 69
   by the spacing gate, familiar.
3. A correct level-2 answer, then a wrong level-3 answer with high confidence:
   55 × 0.7/2.4 = 16, introduced.

No time decay in v1.

Multiple choice is the weakest evidence: wrong options come from common misconceptions,
every question includes "I don't know", and the correct option must not be identifiable by
length or hedging.

### 3.4 Growth

- A concept a task needs but no graph has → added to the personal graph as
  `discovered: true`, with the id `discovered.<kebab-name>`. Adding it again records another
  occurrence (date, note, work item), so repeated discoveries can be counted.
- Concepts discovered repeatedly are proposed for the project graph (or generic graph).
  An expert approves them.

### 3.5 Learning path

The path takes a learner from how a backend is organized to advanced topics, so a lesson never
assumes a map the learner doesn't have. Onboarding, learning sessions and check offers all
follow it.

**Stages:** `orientation` (how a backend is organized), `foundations`, `core`, `advanced`. We ship
the default in `plugins/learning/graphs/path.yaml`, which lists each generic and stack concept in
exactly one stage. Every other concept gets its stage by rule:
- a concept of the project's `overview` area: `orientation`;
- any other project concept: the latest stage among the concepts it builds on, and at least
  `foundations`;
- a generic or stack concept that the path doesn't list: the latest stage of its prerequisites,
  and at least `foundations`;
- a discovered concept: `core`.

**Configurable in 3 layers**, each one over the one before:
1. our default in `path.yaml`;
2. the project's optional `path` section in the root of its graph (§3.2): `<concept id>: <stage>`
   or `area:<area id>: <stage>`, changed by experts in a PR;
3. the learner's `path.json` in the data home (§4): **pins** (taught next, past the gate),
   **skips** (out of their path) and **moves** (like the project's `path`).

**The gate.** A stage opens when every gate concept of the stages before it has passed.
- A concept **passes** when its band is `introduced` or higher, when it has `learning_session`
  evidence (it was taught once), or when the learner skipped it. "I don't know" or "never heard
  of it" alone doesn't pass.
- **Gate concepts** are the required part of the onboarding scope (§6): `required` generic and stack
  concepts, the project concepts of the focus areas, and the `orientation` and `overview`
  concepts. Useful and optional concepts never block.
- A **lesson from work** opens once `orientation` has passed; a lesson whose first concept is in
  `advanced` waits for `core`.
- A locked concept gets no check offer during work, and `learn` doesn't check it first.

## 4. Data layout (data home)

```
~/.roko-learning/                        # ROKO_LEARNING_HOME overrides
  projects/<project-id>/
    project.json                         # id, repo name, normalized remote, enabledAt
    personal-graph.json                  # discovered concepts
    evidence.jsonl                       # append-only evidence log, the source of truth
    onboarding.json                      # the learner's focus areas (a preference, not the plan)
    moments/<session-id>.jsonl           # raw moments from work sessions
    pending-sessions.jsonl               # from the session hooks
    offers.jsonl                         # declined offers and checks ("later")
    handoffs/<handoff-id>.json           # consolidated, ready to teach
    feedback.jsonl                       # lesson ratings and "wrong lesson" flags
    path.json                            # the learner's pins, skips and moves (§3.5)
  progress/<project-id>.html             # the learning map, written by path_map (§3.5)
  limits.jsonl                           # preference lists cut at a soft limit: one line per file, list and day (§3.2)
```

`<project-id>` is `<repo-name>-<hash8>`, for example `acme-portal-3f2a9c1b`:
- The hash is SHA-256 of the normalized remote URL (`origin`, else the first remote), and the
  repo name is the URL's last path segment. Normalizing strips the protocol, any
  `user:token@` part and the `.git` suffix, and lowercases the URL, so `git@host:org/repo` and
  `https://host/org/repo` give the same id.
- Without a remote, the hash comes from the main repo path (lowercased on Windows).
- The server reads `.git/config` itself, following `gitdir:` and `commondir`, so every
  worktree of a repo maps to the same project. It never runs `git`.
- A move to a new remote host gives a new id; the old evidence stays in the old folder.

`pending-sessions.jsonl` is append-only, so two sessions can write at once. Each line is an
event:
- `started`: session id, transcript path, cwd, `source`, and whether the capture reminder was
  injected;
- `ended`: session id, `reason`;
- `consolidated`: session id, the handoff id (null when the session had nothing to teach), and
  `through`, the time of the last moment the handoff covered.

Readers fold the events by session id. An `ended` before a later start (`/resume`) doesn't close
the session. A session with moments after its last `through` is ready for `learn` again.

A **handoff** (`handoffs/<id>.json`) holds the lessons from one work session:
`{id, createdAt, sessionIds, workItem, source: transcript | moments, lessons, done}`. A lesson is
`{id, kind, title, conceptIds, whatHappened, keyPoint, learnerReasoning, codeRefs, momentIds}`,
where `kind` is a moment type, there are 1–5 concept ids, and a handoff has at most
`handoffMaxLessons` (config) lessons. `done` maps each taught lesson id to its time.
Older moment and handoff files use the moment kind `gap` and the field `developerReasoning`. The
server still reads them as `unknown` and `learnerReasoning`, and writes only the new names.
`feedback.jsonl` lines are `{handoffId, lessonId, conceptId, walkthrough, rating: useful | ok |
not_useful, wrong, note, sessionId, at}`: `handoffId` and `lessonId` for a lesson from work,
`conceptId` for a path lesson (§3.5), `walkthrough` (what was walked through, for example a branch
or `PR #412`) for a change walkthrough.

In `learn`, lessons from work wait while the current stage is `orientation`, so `learn` doesn't
consolidate work sessions then. After 2 consolidations in a row that give no open lesson, it
stops consolidating for that session.

Levels and confidence are not stored: the server computes them from `evidence.jsonl` on every
read, so deleting a line takes effect at once. Files are human-readable so a learner can
inspect or delete them.

**Per-project opt-in.** A user-scope plugin runs in every session of the agent, in every repo,
including client repos the pilot does not cover. So the harness is active in a project only
when `~/.roko-learning/projects/<project-id>/` exists. Without that folder:

- Hooks exit 0, write no files, and inject no context. The `.learning/` guard is the exception:
  it denies file-tool writes under `.learning/` in every repo, because the `project-graph` skill
  runs before the project is enabled.
- `graph_*`, `project_graph_*`, `project_scan` and `project_enable` work as usual, because the `project-graph`
  skill runs before the project is enabled.
- All other tools return a short "not enabled for this project" tool error. The graph tools
  return `enabled: false` and no personal state, and ignore the `band` filter with a warning.

`project_enable` creates the folder. Only the `onboard` and `project-graph` skills call it,
when the developer runs them in that repo.

## 5. MCP server

Stdio transport. Tools take explicit inputs validated with `zod`.

**Project context.** M0 found no automatic signal that works across agents. In Claude Code the
server's cwd, `CLAUDE_PROJECT_DIR` and the MCP roots all give the directory where the session
started, not the git root. Cursor starts the server in the home directory, with one server per
window. MCP roots are deprecated. So every tool in the table below accepts an optional
`projectRoot`, and the skills tell the agent to pass its working directory. The server
resolves the project in this order:

1. The `projectRoot` argument.
2. `ROKO_LEARNING_PROJECT_DIR`, then `CLAUDE_PROJECT_DIR`.
3. The server's cwd.

MCP roots are not in the chain. In Claude Code they give the same directory as
`CLAUDE_PROJECT_DIR`, and in the 2026-07-28 protocol a server can get them only through a
multi-round-trip `input_required` flow. M10 decides whether Cursor needs them.

For each candidate, the server walks up to the nearest `.git` (a directory, or a file in a
worktree) and uses the first candidate that is inside a repo. If none is, the `graph_*` tools
answer from the generic and stack layers and add a warning, and the other tools return an
error that tells the agent to pass `projectRoot`.

| Tool | Purpose |
| --- | --- |
| `graph_list_concepts` | Merged view of the graph, filterable by subject, topic, area, layer, priority, band |
| `graph_get_concept` | One concept: summary, prerequisites, `can` statements, pointers, personal state, and the team's preferences (the `overview` area, the concept's area or the areas that build on it, and items naming it) |
| `project_graph_status` | Does a project graph exist, is it validated, schema errors; the preferences files with their expert and approved and proposed counts |
| `project_graph_validate` | Validate a draft project graph (a set of files) against the schema and the shared graphs |
| `project_scan` | Read-only, bounded summary of a repo for drafting its project graph |
| `project_graph_write` | Write the project graph and preferences files under `.learning/`, only when the whole graph validates; the only code that writes into a project repo |
| `onboarding_next` | The next onboarding part and "part N of M"; takes the learner's 1–2 focus areas and saves them; the preferences of `overview` and the focus areas |
| `project_enable` | Opt the project in: create its folder in the data home (§4) |
| `evidence_record` | Append evidence for a concept; returns the recomputed level and band |
| `profile_progress` | Bands per required topic, plus discovered concepts |
| `profile_add_discovered` | Add a concept discovered during a task |
| `work_concepts` | The concepts of the files a task touches (through project-concept `pointers` and their `buildsOn`), with band and `offerDue` (false for a concept the path keeps locked), and the preferences of their areas; `enabled: false` in a project that is not enabled |
| `moments_record` | Record a learning moment (see below) for the session given by `sessionId` |
| `offer_decline` | Record a "later, in a learning session" answer to an offer or a check; writes no evidence |
| `handoffs_pending` | Open handoffs and ready work sessions, oldest first; the current stage and the next path concepts; the oldest handoff with an open lesson, each lesson marked open or with the stage it waits for; and up to `learn.checksFirst` (config) open concepts to check first |
| `session_digest` | A bounded, paged digest of one queued work session's transcript, with its moments and edited files; from the consolidation watermark (default, for `learn`) or from the start (`from: start`, for a walkthrough) |
| `walkthrough_context` | For the changed files of a diff: each file's area and concepts with band and path status (`unmapped` when none match); the project's flow (the `overview` area, or the areas in graph order when there is none); the preferences of the mapped files' areas; and the work sessions of the change, with their stable moments and handoff lessons. A work item is stronger evidence than the branch, because a checkout stays on a branch while the learner does other work in it: when the branch has a ticket key, a session with work items matches only by that key in `workItem`; a session without work items, or any session for a branch without a key, matches by `gitBranch` in its transcript (the branch or `<branch>-*`) |
| `handoffs_save` | Save a consolidated handoff and close the session with a `consolidated` event |
| `handoffs_mark_done` | Mark one lesson, or a whole handoff, as taught |
| `feedback_record` | Rate a lesson from work, a path lesson or a walkthrough, or flag it as wrong |
| `path_update` | Pin, skip or move a concept (or move an area) in the learner's own path (§3.5); returns the new next concepts |
| `path_map` | Write the learning map, `progress/<project-id>.html`: the stages, every concept with its band and status, and buttons that copy "teach me …" or "skip …" for the chat |

**Learning session tools.**
- A work session is **ready** when it has moments after its last `through`, and it ended or its
  transcript has not changed for `learn.sessionQuietMinutes` (config). The learning session itself is
  never ready: capture stays out of `learn`, so it has no moments.
- `session_digest` opens only the transcript path recorded in the queue, never a path from the
  agent. The transcript format is not documented, so the digest reads only `type`,
  `message.content`, `isSidechain`, `isMeta`, `isCompactSummary` and `timestamp`. It keeps the
  main chain: the learner's messages, assistant text cut short, question-panel questions with
  their answers, and learning tool calls, from where the last consolidation stopped, in pages of `learn.digestPageChars`
  (config). Edited files are listed repo-relative, without a `.claude/worktrees/<name>/` prefix.
- Most work runs in worktrees that may have no `.learning`, so moments often have no concept
  ids. The consolidator maps the edited files to concepts with `work_concepts`, through the
  project graph of the checkout where `learn` runs. `handoffs_pending` warns when that checkout
  has no project graph.

A **learning moment**:

```json
{
  "type": "decision | concept | pattern | unknown | agent_fix",
  "summary": "Chose to wrap the order update and event insert in one transaction",
  "conceptIds": ["data.transactions.basics", "project.outbox"],
  "workItem": "PROJ-123",
  "codeRefs": ["src/orders/service.ts:88"],
  "stable": true,
  "learnerReasoning": "optional, in the learner's words"
}
```

`moments_record` takes `sessionId` as an argument because one server process outlives session
ids (`/clear` and `/resume` in Claude Code, and one server per window in Cursor). The capture
skill passes `${CLAUDE_SESSION_ID}`. The server never infers the session. A session id must
match `[A-Za-z0-9_-]{1,100}`, because it becomes a file name. Limits: `summary` 500 characters,
`learnerReasoning` 1,000, at most 10 `conceptIds` and 10 `codeRefs`. An unknown concept id is
a warning, not an error, because moments are raw notes.

In a project that is not enabled, `moments_record` and `offer_decline` answer "capture is off"
and tell the agent to continue without capture and not to enable the project.

**MCP prompts** mirror each skill's instructions so Cursor and Codex users get the same flows.
A client that cannot pass `projectRoot` (or set `ROKO_LEARNING_PROJECT_DIR`) is not supported.

**Cursor.** Cursor already loads our MCP server when the Claude Code plugin is installed, so a
second entry in Cursor's `mcp.json` would start a duplicate server. M10 picks one path:

- **A. Plugin import only.** No extra setup. The agent must pass `projectRoot`. Cursor does not
  substitute `${CLAUDE_PLUGIN_DATA}`, which the harness does not use anyway.
- **B. A user-level `mcp.json` entry** with `ROKO_LEARNING_PROJECT_DIR=${workspaceFolder}`, plus
  Cursor hooks for the session queue. The plugin's MCP server must then not also load in Cursor.

A small **CLI** (`dist/cli.js`) shares code with the server. It's used by hooks, for example
`guard-graph`, `session-started` and `session-ended`, which read hook input from stdin. On any
error a command writes one line to stderr and exits 0.

## 6. Plugin components

| Component | Name | Role |
| --- | --- | --- |
| Skill (auto) | `capture` | During work: record moments, tips at stable points, design questions |
| Skill (command) | `onboard` | The next onboarding part (~10 min), in path order (§3.5) |
| Skill (command) | `learn` | Consolidate pending transcripts, teach by level, record evidence and feedback |
| Skill (command) | `ask` | The front door: with no words, a short tour of the plugin and the learner's next step; with words, the command that fits |
| Agent | `session-consolidator` | Started by `learn`, one per work session: reads the digest and the moments, and saves the handoff |
| Skill (command) | `map` | Write the learning map and give its link |
| Skill (command) | `walkthrough` | Explain a change top-down (own branch, a colleague's branch, a merged PR, an area's history), with the reasoning from work sessions, and answer questions about lines |
| Skill (command) | `project-graph` | Generate or update the project graph draft for validation, the `overview` area first; set or review an area's teaching preferences with its expert (§3.2) |
| Hook | PreToolUse | `cli.js allow-tools`: allow the learning tools that only read or write the data home, so multi-turn skills don't ask before each call; `project_graph_write` and `project_enable` keep asking |
| Hook | PreToolUse | `cli.js guard-graph`: deny `Write`, `Edit`, `MultiEdit` and `NotebookEdit` on paths under `.learning/` |
| Hook | SessionStart | `cli.js session-started`, on every `source` (so `compact` brings the reminder back): in an enabled project, queue the session and inject the capture reminder through `additionalContext`. `ROKO_LEARNING_CAPTURE_REMINDER=off` turns the reminder off, to measure it |
| Hook | SessionEnd | `cli.js session-ended`: in an enabled project, mark the queued session as ended |
| MCP server | `learning` | `dist/server.js` |

Hook and MCP commands use **exec form**, so paths with spaces work and `claude plugin validate`
does not warn:

```json
{ "type": "command", "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/dist/cli.js", "session-ended"] }
```

Claude Code gives SessionEnd hooks 1.5 s in total, and a plugin cannot raise that limit. Hooks
measured about 35 ms in M0. Keep every hook well under 100 ms.

**Install.** The marketplace is a private GitHub repo. On a default setup, `claude plugin
marketplace add` and updates fail (updates fail with only a warning). The pilot setup docs must
tell developers to run `gh auth login` and `gh auth setup-git`, or to set up an SSH key for
GitHub, and to run `claude plugin marketplace update` or turn on marketplace auto-update.

**Onboarding in parts.** The personal graph is not built in one interview. The learner runs
short parts when they have time, most important first. A large project has too many concepts to
check them all (rockport-val: 129 required), so onboarding covers a scope and leaves the rest to
the just-in-time offer and learning sessions.
- **Scope.** The generic and stack concepts with a priority in the root, plus the project
  concepts of 1–2 **focus areas** the learner picks (the areas they work in). A prerequisite
  (`prerequisites` or `buildsOn`) of a concept in scope joins the scope with the rank of the
  concept that needs it, also when it has no priority. The `orientation` concepts and the
  project's `overview` area are always required. Concepts the learner skipped leave the scope. A project concept from an area outside the
  focus joins as extra at most. Measured on rockport-val: one area gives 23–45 required concepts
  (7–11 parts), and the first 5–6 parts are generic concepts.
- **Required and extra.** The required part is everything `required`, including the
  prerequisites it pulled in. Extra is useful, then optional, and the learner may skip it.
  Domain concepts go last within their priority. "Part N of M" counts required parts.
- **The plan** is a pure function of the merged graph, the evidence log, the focus areas and the
  path (§3.5), never stored: the open concepts in scope, sorted by stage, then rank, with
  prerequisites first, grouped by
  area into parts of 3–5 concepts (about 10 minutes); a short last part is split evenly with
  the one before it. Concepts added to the graph later join the
  plan by themselves. A concept leaves the plan with any `answer`, `applied` or `preceptor`
  evidence, or with a "never heard of it" self-rating (a gap). "I know this" keeps it in the plan.
- **In a part:** a self-rating first (know it, heard of it, never heard of it). Never-heard-of
  concepts are marked as gaps without testing. The others get a check: start at the next check
  level; a good answer goes one level deeper; a wrong answer or "I don't know" checks one open
  prerequisite and stops the branch. At most 2 questions per concept. Scenario questions, not
  definitions. Confidence rating after each answer. Project concepts have no `can` statements, so
  the agent reads 1–2 of their pointers and asks about this project's code. The onboarding cap
  applies to all of it.
- **The review exercise** is its own part. Exercises are written by the preceptor and stored in
  the project graph folder (`.learning/exercises/`).

**Just-in-time offer.** When a task touches a concept that is not assessed, the agent offers
once, at the start of the task or at a design question, never in the middle of a step. It offers a
concept that the task's files point to directly, because that is what the learner is thinking
about. A prerequisite (`buildsOn`) is offered only after the learner showed a gap in it. The
choices:
- a quick check (about 2 minutes);
- "I know this", recorded as a self-rating; the concept stays in the plan for a later check;
- "later, in a learning session", which records no evidence. `offer_decline` keeps the day in
  `offers.jsonl`. The offer comes back in work after `offerCooldownDays` (config), and the next
  learning session checks the declined concepts first.

**Learning questions go through the question panel** (Claude Code's `AskUserQuestion`): the
offer, the quick check and the inline check question.
- At the start of a task, the design-state question, the offer and the agent's own questions
  about the task share **one** panel, so the offer can't be lost above a panel that follows it.
- A check panel holds the check question and "how sure are you?" (low, medium, high). The
  learner types an open answer through the panel's own free-text choice. The options are "I
  don't know, show me the answer" and "Later, in a learning session". A level-1 question shows its
  answer choices as options.
- A check never shares a turn with a decision the learner has to make, and it is never asked
  in the middle of a step. The agent asks it while it waits anyway (background agents, a build,
  tests) or after the last step of the task. An open panel stops the agent until the learner
  answers, so this keeps the check from holding up the work.
- The right answer comes in 1–2 sentences under a "Learning" heading at the **start** of the
  agent's next message. The agent asks once and never reminds.
- A question the learner skips, or that the panel auto-continues past, records nothing and is
  not asked again in that task.
- Where no question panel exists (other agents, `claude -p`), the agent asks in text, alone in
  the last section of its message under a "Learning check" heading.

The `capture` skill's description is in context in every session, in every repo. So its first
step is `work_concepts`: when the project is not enabled, it stops without a word and never
calls `project_enable`.

**Not assessed is taught as unfamiliar:** short explanations, no assumed knowledge. The agent may
ask one inline check question, recorded with `context: work`. "Later" never writes a `gap`,
because a gap is evidence the learner never produced.

**Learning session:** it starts with a quick check of the concepts the learner worked with but
was never checked on, the concepts declined with "later" first, then teaches at the level found. Pick the format by level (explanation and
multiple choice for new concepts, scenarios and open questions for familiar ones). Queue harder
checks for later. Recommend official docs for the project's versions and project-graph
pointers. Offer "this lesson is wrong" and a rating on every lesson.
- About 15 minutes, in this order: the learner's pins, then up to `path.nextConcepts` **path
  lessons** (the next open concepts of the current stage), then the open lessons of handoffs from
  the oldest work. A "continue or stop?" checkpoint comes after every
  `learn.lessonsPerCheckpoint` lessons. Checks first (declined and touched concepts) keep only
  open concepts.
- A path lesson teaches a concept from the graph (summary, `can` statements, pointers), with
  the learner's own work items as examples when there are any.
- The learner can say "teach me X", "skip X", "put X next" or "move area X to <stage>" at any
  time (`path_update`), also as notes after `/learning:learn`. A locked handoff lesson is never
  taught.
- When no handoff is open, `learn` starts the consolidator for the oldest ready session and
  waits. While it teaches, it consolidates the next session in the background.
- A lesson: what happened in the learner's work, the concept at their level, one check
  (`context: learning_session`), the right answer, where to read more, and a feedback question.
- Questions are plain text with a few emoji markers, one at the end of its message. Unlike
  work, nothing competes for the learner's attention in a learning session, and a check needs
  an open answer that a panel would push into "Other".
- Capture stays out of `learn`, `onboard`, `project-graph` and `walkthrough`: each records its own
  evidence, or none.

**Change walkthrough** (`/learning:walkthrough [what]`): a top-down explanation of a change, for
a learner who views the diff in their editor. It runs in the checkout that has `.learning`.
- What: nothing → the current branch against its merge base with `origin/HEAD` (else
  `origin/master` or `origin/main`); a branch → a local ref first, else `git fetch origin <branch>`,
  which the learner approves; `PR #N` or a commit → the merge commit (`git log --grep "pull
  request #N"`) against its first parent; `area <id>` → the last 10 merges that touched the area's
  pointers, to pick from. The skill runs read-only git; the server runs none.
- 🗺️ The big picture: what the change does, a diagram of the project's flow with the changed
  hops marked, and the stops.
- Stops in the order of the flow concept's hops (§3.2), callers before the code they call; with
  no `overview` area, by the areas in order. The plugin assumes no architecture: the hops and
  their names come from the project graph. Unmapped files next to mapped files get stops; other
  unmapped files (other parts of the product, docs, tooling) get one line. Each stop: the files as `path:line`, what
  changed, why, and the concepts met with the learner's band. Why comes from the learner's
  moments and lessons first, then from a digest of the sessions that edited those files, marked
  as theirs; for a colleague's change it is marked as read from the code.
- After each stop the learner asks about any line or says next. In the Claude Code extension
  (Cursor, VS Code), and in the CLI connected with `/ide`, the selected lines reach the agent
  directly; in the desktop app the learner pastes `path:line`.
- Committed code only (rule 7): uncommitted changes are listed as in progress, not explained.
- No checks and no evidence, so a walkthrough never passes a gate. It ends with a table of the
  stops and concepts, an offer to pin concepts (`path_update`), and one feedback question.

## 7. Privacy

- No network calls, no telemetry.
- The learning map stays in the data home. Any export contains bands per topic only: no answers,
  scores, or code.
- Managers and preceptors see only what the learner chooses to share.

## 8. Milestones

**M0 Spike: verify assumptions.** Done. Findings are in `docs/spike.md`, and the changes it
proposed are applied in this document. Open items (a macOS run, Codex, Chorus daemon sessions)
are listed in its §9.
1. How does a stdio MCP server started by a Claude Code plugin learn the current project?
   (Working directory, MCP roots, an environment variable?) Same question for Cursor and Codex.
2. Which hook event fires at session end, does its input include the transcript path, and how
   long are transcripts kept?
3. How are plugin skills named and invoked (namespacing), and can a skill be auto-invoked?
4. Install from a private git marketplace on macOS and Windows.
5. Confirm `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}` behavior.

**M1 Scaffold.** Marketplace and plugin manifests, TypeScript server with one `ping` tool,
esbuild bundle into `dist/`, vitest, lint, CI check for stale `dist/`. Verify with
`claude --plugin-dir ./plugins/learning`. Choose the MCP TypeScript SDK line: v1
(`@modelcontextprotocol/sdk`, maintenance only) or v2 (`@modelcontextprotocol/server`, which
serves both the legacy `initialize` handshake and the 2026-07-28 protocol over stdio). The spike
recommends v2. Verify against its README before using it.

**M2 Graph.** Zod schemas, YAML loaders, merge of the generic, stack and project layers,
`graph_*` and `project_graph_*` tools. A small seed generic graph (~20 concepts) and a Node
stack layer, clearly marked as draft until an expert validates it. A fixture project in
`fixtures/`.

**M2.1 dotnet layer.** The pilot projects use C#. A draft `dotnet` stack layer (runtime
concepts and extensions covering Npgsql, Dapper and EF Core), generic document-database
concepts for MongoDB, and a C# fixture project. Graph tools warn about a requested stack that
has no layer.

**M3 Personal model.** Evidence log, confidence and level computation as pure functions with
thorough tests, `evidence_record`, `profile_*` tools. `project_enable` and the project id. The
personal layer in the graph tools: the `band` filter of `graph_list_concepts` and the personal
state in `graph_get_concept`.

**M4 Project-graph skill.** `project_scan` → draft `.learning/project-graph.yaml` with the developer → `project_graph_validate` → `project_graph_write` → `project_enable`.

**M4.1 Split graph.** The project graph is split into a root file and area files, each with its
own `validated`. No limit on concepts; coverage is the stop rule. The skill scans areas with
parallel read-only `learning:area-scanner` subagents. `project_graph_validate` and
`project_graph_write` take sets of files. A PreToolUse guard keeps the agent's file tools out of
`.learning/`: a skill's `disallowed-tools` ends with the turn, so after the developer's first reply
only the hook enforces constraint 3, in every permission mode and in subagents. Bash commands are
not checked.

**M5 Onboarding in parts.** The onboarding plan as a pure function over 1–2 focus areas, with
required and extra parts; `onboarding_next`, which saves the focus areas; the `onboard` skill, which
runs one part at a time; and the `allow-tools` hook, because a skill's `allowed-tools` end after
the learner's first reply and onboarding takes many replies.

**M6 Capture.** `capture` skill, `work_concepts`, `moments_record`, `offer_decline`,
SessionStart and SessionEnd hooks and CLI, per-project opt-in check. The just-in-time offer for
concepts that are not assessed, and evidence from work by the rule in §3.3, with weak signs of
a wrong understanding. Measure how often the capture skill runs with and without the
SessionStart reminder.

**M7 Learning session.** Transcript consolidation into handoffs (`session_digest`, the
`session-consolidator` agent), the `learn` skill (starting with a check of touched, unchecked
concepts, declined ones first), feedback, stop and resume.

**M8 Learning path and map.** The stages and the default `path.yaml`, orientation concepts, the
gate, the project's `path` and the `overview` area, the learner's pins, skips and moves
(`path_update`), onboarding in path order, and the local learning map (`path_map`,
`/learning:map`), which replaces the progress page.

**M9 Change walkthrough.** `/learning:walkthrough` explains a branch, a colleague's PR, a merged
PR or an area's history top-down, with the reasoning from work sessions, and answers questions
about specific lines (`walkthrough_context`, `session_digest` from the start).

**M10 Other agents.** MCP prompts mirroring the skills; setup docs for Cursor and Codex. Pick
one Cursor path (§5). Test whether Cursor expands `${workspaceFolder}` inside an imported
plugin's `.mcp.json`, whether it runs the plugin's hooks, and where a Cursor agent gets the
`sessionId` for `moments_record` (`${CLAUDE_SESSION_ID}` is Claude Code only).

**M11 Area preferences.** Teaching preferences per area and for the project (§3.2), set by the
area expert through `/learning:project-graph`: the skill starts with a menu (update the graph,
or set or review preferences; `preferences <area>` skips it), collects candidates from docs and
code, and writes through `project_graph_write`. `graph_get_concept`, `onboarding_next`,
`work_concepts` and `walkthrough_context` return the approved items with one usage rule, so
`learn`, `onboard`, `walkthrough`, the consolidator and `capture` follow them: the team's word
with the general name on first use, stress what the team stresses, keep `skip` brief unless the
learner asks (the learner wins), and follow the conventions. Soft limits with a cut log;
evals to tune them are backlog ticket `.scratch/learning-ux/issues/03`.

**M12 Tracks.** A track is what a learner learns: backend, frontend, operations and so on. One
project's `.learning/` can serve several tracks, so learners of one project can learn
different things. The plugin ships a generic graph and a default path per track
(`graphs/<track>/`); the project graph gains a track per overview and area (shape decided in the
milestone plan); onboarding asks the learner what they want to learn and connects the track;
`project-graph` asks which track to create or update; skill text reads the track instead of
saying "backend". Needs a validated graph for a second track first.

## 9. Out of scope for v1

Questions at PR time, Chorus integration, central storage of personal graphs, juniors, and
tracks other than backend (M12 adds them).
