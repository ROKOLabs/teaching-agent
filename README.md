# Roko Learning Harness

A local "teaching mode" for engineers who work with coding agents. While you work with Claude
Code, the `learning` plugin captures learning moments. Later it teaches them in separate
learning sessions and tracks what you know in a personal knowledge graph. Everything runs on
your machine, and no personal data leaves it. See [docs/design.md](docs/design.md).

Status: area teaching preferences (M11).
- **Not sure where to start?** Run `/learning:ask` for a short tour of the plugin and your next
  step, or `/learning:ask <what you want>` to get the command that fits.
- **Learning path.** Everything follows one path in 4 stages: orientation (how the backend is
  organized and how a request flows), foundations, core and advanced. A stage opens when the key
  concepts before it have passed: introduced or better, taught in a learning session, or skipped.
  Our default is `plugins/learning/graphs/path.yaml`. A project can move concepts or whole areas
  with a `path` section in `.learning/project-graph.yaml` (backend leads change it in a PR), and
  you can pin, skip or move concepts for yourself in a learning session ("teach me X", "skip X",
  "move area X to core"); that is kept in `path.json` in your data folder.
- **Learning map.** Run `/learning:map` for a local page with your whole path: every stage and
  concept, its band and status, and what a locked concept waits for. Copy "teach me …" from it
  into `/learning:learn` to learn that concept next.
- **Change walkthrough.** Run `/learning:walkthrough` to have a change explained top-down: your
  current branch (no words), a colleague's branch (its name), a merged PR (`PR #412`), or an
  area's history (`area <id>`). It starts with the big picture on the project's flow (from the project graph), then goes
  stop by stop along that flow, with the reasons from your own work sessions
  (marked 🧠) or read from the code (marked 📝). It explains committed code only and asks no
  checks. View the diff in your editor and ask about any line: in the Claude Code extension
  (Cursor or VS Code) your selection goes with your message; elsewhere paste `path:line`. It runs
  only read-only git, plus `git fetch` for a colleague's branch you don't have, which you approve.
- **Project graph.** Run `/learning:project-graph` in a project repo to draft its graph under
  `.learning/` with the agent: a root file, an `overview` area (the solution structure and the
  request flow, the first stage of the path), plus one file per area of the repo. On an existing
  graph, `/learning:project-graph area overview` adds the overview area. Then commit it on a
  branch and ask backend developers to validate the root and the areas they own in the PR. A hook
  keeps the agent's file tools out of `.learning/`, so the agent writes those files only through
  `project_graph_write`. To fill in `validated`, edit the file yourself.
- **Teaching preferences.** An area's expert (someone with expertise in it, not necessarily a
  lead) sets how the area is taught: the team's terms, what to stress, what to keep brief, and
  the conventions. `/learning:project-graph` asks for them while it drafts an area, and
  `/learning:project-graph preferences <area id>` (or `preferences project`) sets or reviews them
  later. The agent finds candidates in the repo's docs and code; the expert accepts, drops or
  changes them and adds their own. A run by someone else keeps the candidates as proposed until
  the expert approves them. They live in `.learning/preferences/` and are reviewed in the same PR.
  Lessons, onboarding, capture and walkthroughs follow them; when you ask about something the
  team keeps brief, the agent still teaches it.
- **Onboarding.** Run `/learning:onboard` for one short part (about 10 minutes) that checks what
  you already know. The first run asks for 1-2 areas you work in. Onboarding covers the required
  concepts and those areas in path order, orientation first; run it again whenever you have time.
- **Capture during work.** In a project you enabled, the agent uses the `capture` skill while you
  work: it records learning moments for later lessons, explains only decisions you agreed to and
  steps that were verified, and asks its learning questions in the question panel. At the start
  of a task it may offer one quick check on a concept you were never checked on; "later, in a
  learning session" holds the offer back for 3 days. A session hook reminds the agent of this
  and queues the session (with its transcript path) for your learning sessions. To turn the
  reminder off, set `ROKO_LEARNING_CAPTURE_REMINDER=off`. In a project you didn't enable, the
  hooks write nothing and the skill stays silent.
- **Learning sessions.** Run `/learning:learn` in the checkout that has `.learning`, when it suits
  you. It teaches along your path: your pins, then the next concepts of your current stage, then
  checks of concepts you met, then lessons from your own work sessions, oldest first, once their
  stage is open: a consolidator agent turns each session (its transcript
  and moments) into a handoff of backend lessons. Each lesson checks the concept at your level and
  asks for your feedback, all in plain text. After every 3 lessons (about 15 minutes) you choose to continue or stop;
  you can stop at any time, and the next run resumes at the next lesson. Handoffs are in
  `handoffs/` and your feedback in `feedback.jsonl`, both in the project's data folder.
  If the message box pre-fills the answer to a check, that is Claude Code's prompt suggestion:
  turn it off in Settings → Claude Code (desktop app), with `/config` (CLI), or with
  `"promptSuggestionEnabled": false` in `~/.claude/settings.json` (Cursor or VS Code extension).

The plugin's tools cover the backend knowledge graph (`graph_list_concepts`,
`graph_get_concept`), a project's graph (`project_scan`, `project_graph_status`,
`project_graph_validate`, `project_graph_write`), and your own progress (`project_enable`,
`onboarding_next`, `evidence_record`, `profile_progress`, `profile_add_discovered`), and work
sessions (`work_concepts`, `moments_record`, `offer_decline`), and learning sessions
(`handoffs_pending`, `session_digest`, `handoffs_save`, `handoffs_mark_done`,
`feedback_record`), the path (`path_update`, `path_map`), and the walkthrough (`walkthrough_context`). A hook allows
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
