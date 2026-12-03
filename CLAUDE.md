# Roko Learning Harness

A local "teaching mode" for engineers who no longer write code by hand. While a developer
works with their coding agent, the harness captures learning moments, then teaches them in
separate learning sessions and tracks what the developer knows in a personal knowledge graph.

Phase 1 pilot: a few senior **frontend** developers learning **backend**, on Chorus (CR-based)
and ticket-based projects. Everything runs on the developer's machine. Chorus integration
and a central server come later.

The full design is in `docs/design.md`. Read it before starting any milestone.

## What this repo is

- A **Claude Code plugin marketplace** (`.claude-plugin/marketplace.json` at the root).
- One plugin, `learning`, in `plugins/learning/`: skills, hooks, and a bundled MCP server.
- The **MCP server** source in `server/` (TypeScript, stdio transport).
- The **generic backend graph and stack layers** as YAML in `plugins/learning/graphs/`.

Other agents (Cursor, Codex) use the same MCP server directly. Skills and hooks are
Claude Code-only; their instructions are mirrored as MCP prompts for other agents.

## Non-negotiable constraints

1. **Personal data never leaves the machine.** No network calls from the server, no telemetry.
2. **Personal data lives in the data home** (`~/.roko-learning/`, overridable with
   `ROKO_LEARNING_HOME`). Never in the plugin directory, never in `${CLAUDE_PLUGIN_DATA}`
   (deleted on uninstall, invisible to other agents), never in a project repo.
3. **The only files written into a project repo** are the project graph and preferences files under
   `.learning/`, and only through the `project_graph_write` tool.
4. **Nothing is used for performance assessment.** No scores leave the machine. The developer
   decides what to share.
5. **Soft mode.** Nothing blocks a commit, PR, or release. Hooks must be fast and never fail
   the session; on error they log and exit 0.
6. **roadmap.sh is reference only.** Its license restricts reuse. Do not copy its text or
   structure into our graphs.
7. **Teach only what is stable.** During a work session, explanations are allowed only for
   decisions the developer agreed to or steps that were verified. Unverified code gets a raw
   note only.

## Tech choices

- TypeScript, Node 24 or newer, the official MCP TypeScript SDK v2
  (`@modelcontextprotocol/server`, served with `serveStdio` for both protocol eras), `zod` 4,
  `yaml`. Biome for lint and format.
- `esbuild` bundles the server and a small CLI into single files in `plugins/learning/dist/`.
- `vitest` for tests.
- **`plugins/learning/dist/` is committed.** Plugins install by copying the repo, with no
  build step on the developer's machine. CI must fail if `dist/` is stale.
- Ask before adding any runtime dependency.

## Working rules for Claude

- Work milestone by milestone (see `docs/design.md`, "Milestones"). Use plan mode, propose a
  plan, and wait for approval before writing code.
- Verify Claude Code specifics (plugin manifest fields, hook events and their input,
  environment variables, skill naming) against the official docs at code.claude.com/docs.
  Do not rely on memory; these change often.
- Verify the MCP SDK API against its current README before using it.
- Keep the confidence model in pure functions with thorough unit tests. All thresholds live
  in one config file (`server/src/model/config.ts`).
- When a decision in `docs/design.md` turns out to be wrong or impossible, stop and say so.
  Propose the change; don't silently diverge.
- Small commits, one concern each. Bump `version` in `plugin.json` for every release, and keep
  `version` out of `marketplace.json`: `plugin.json` wins, and setting both makes
  `claude plugin validate` warn.

## Local testing

- Before every commit that touches `server/`: `npm run lint`, `npm run typecheck`, `npm test`
  (it builds first), then commit the rebuilt `plugins/learning/dist/` with the source.
  `npm run check-dist` fails when the committed bundle is stale.
- One file per tool in `server/src/tools/`, exporting a `register<Tool>(server, ctx)` function
  that `create-server.ts` calls. Tools read env, cwd and paths only from `ctx`
  (`server/src/context.ts`), so tests pass their own and never see the session's
  `CLAUDE_PROJECT_DIR`. The server writes only MCP messages to stdout; log to stderr.
- Run the plugin without installing: `claude --plugin-dir ./plugins/learning`. Its tools are
  named `mcp__plugin_learning_learning__<tool>`.
- Inspect MCP tools: the MCP Inspector against `plugins/learning/dist/server.js`
- A fixture backend project for tests lives in `fixtures/`.

## Agent skills

### Issue tracker

Issues and specs live as local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The 5 default triage roles, recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
