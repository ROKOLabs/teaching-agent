# Roko Learning Harness

A local "teaching mode" for engineers who work with coding agents. While you work with Claude
Code, the `learning` plugin captures learning moments. Later it teaches them in separate
learning sessions and tracks what you know in a personal knowledge graph. Everything runs on
your machine, and no personal data leaves it. See [docs/design.md](docs/design.md).

Status: learning sessions (M7).
- **Not sure where to start?** Run `/learning:ask` for a short tour of the plugin and your next
  step, or `/learning:ask <what you want>` to get the command that fits.
- **Project graph.** Run `/learning:project-graph` in a project repo to draft its graph under
  `.learning/` with the agent: a root file plus one file per area of the repo. Then commit it on a
  branch and ask backend developers to validate the root and the areas they own in the PR. A hook
  keeps the agent's file tools out of `.learning/`, so the agent writes those files only through
  `project_graph_write`. To fill in `validated`, edit the file yourself.
- **Onboarding.** Run `/learning:onboard` for one short part (about 10 minutes) that checks what
  you already know. The first run asks for 1-2 areas you work in. Onboarding covers the required
  concepts and those areas, most important first; run it again whenever you have time.
- **Capture during work.** In a project you enabled, the agent uses the `capture` skill while you
  work: it records learning moments for later lessons, explains only decisions you agreed to and
  steps that were verified, and asks its learning questions in the question panel. At the start
  of a task it may offer one quick check on a concept you were never checked on; "later, in a
  learning session" holds the offer back for 3 days. A session hook reminds the agent of this
  and queues the session (with its transcript path) for your learning sessions. To turn the
  reminder off, set `ROKO_LEARNING_CAPTURE_REMINDER=off`. In a project you didn't enable, the
  hooks write nothing and the skill stays silent.
- **Learning sessions.** Run `/learning:learn` in the checkout that has `.learning`, when it suits
  you. It checks up to 3 concepts you met but were never checked on, then teaches lessons from
  your own work sessions, oldest first: a consolidator agent turns each session (its transcript
  and moments) into a handoff of backend lessons. Each lesson checks the concept at your level and
  asks for your feedback, all in plain text. After every 3 lessons (about 15 minutes) you choose to continue or stop;
  you can stop at any time, and the next run resumes at the next lesson. Handoffs are in
  `handoffs/` and your feedback in `feedback.jsonl`, both in the project's data folder.

The plugin's tools cover the backend knowledge graph (`graph_list_concepts`,
`graph_get_concept`), a project's graph (`project_scan`, `project_graph_status`,
`project_graph_validate`, `project_graph_write`), and your own progress (`project_enable`,
`onboarding_next`, `evidence_record`, `profile_progress`, `profile_add_discovered`), and work
sessions (`work_concepts`, `moments_record`, `offer_decline`), and learning sessions
(`handoffs_pending`, `session_digest`, `handoffs_save`, `handoffs_mark_done`,
`feedback_record`). A hook allows
the tools that only read or write your data home without asking; `project_graph_write` and
`project_enable` always ask. Personal data stays in `~/.roko-learning/` on your machine, and only
for projects you enable. The seed graph in `plugins/learning/graphs/` has a generic layer and the `node` and
`dotnet` stack layers. It is a draft until backend leads validate it. Test projects are in
`fixtures/`: `orders-service` (Node) and `payments-api` (C#).

## Install (pilot developers)

You need:
- Claude Code, signed in.
- Node 24 or newer on `PATH`. Claude Code starts the plugin's MCP server with `node`.
- GitHub access to `ROKOLabs/teaching-agent`. This is a private repo.

1. Let git use your GitHub login. Claude Code clones the marketplace with plain `git`, so it
   fails on a default setup. Do one of these:
   - Run `gh auth login`, then `gh auth setup-git`.
   - Add an SSH key to your GitHub account.
2. Add the marketplace and install the plugin:

   ```bash
   claude plugin marketplace add ROKOLabs/teaching-agent
   ```

   ```bash
   claude plugin install learning@roko-learning
   ```

3. Restart Claude Code.

To check that it works, ask Claude to "call the ping tool of the learning server". It should
answer `pong`.

**Updates.** Auto-update is off by default for third-party marketplaces, and an update that
fails because of git access only prints a warning. Either turn on auto-update for
`roko-learning` in the `/plugin` menu, or run these from time to time:

```bash
claude plugin marketplace update roko-learning
```

```bash
claude plugin update learning@roko-learning
```

## Develop

```bash
npm install
```

```bash
npm test
```

`npm test` builds the bundle first. Other scripts: `lint`, `typecheck`, `format`, `build`, and
`check-dist`. The bundle in `plugins/learning/dist/` is committed, so commit it together with
the source change. To try the plugin without installing it:

```bash
claude --plugin-dir ./plugins/learning
```
