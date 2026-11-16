# M0 Spike: findings

Status: Windows experiments are done. macOS is pending (§9).

Run from 2026-11-09 to 2026-11-16, on Windows 11 with Node 22.22.3. Claude Code auto-updated
during the spike: 2.1.296 for the first runs, 2.1.322 for the matrix, and 2.1.325 for the
interactive runs. Cursor was 3.27.22.

The probes are in `spike/`, and `spike/README.md` explains how to re-run them. Each finding has a
status:

- **Verified (Windows)**: we observed it in an experiment on this machine.
- **Docs**: an official doc states it, but we did not test it.
- **Pending macOS**: `spike/run-macos.sh` has to be run on a Mac.

Doc sources were fetched on 2026-11-06 and 2026-11-09. The main pages are:

- [CC-hooks] https://code.claude.com/docs/en/hooks.md
- [CC-mcp] https://code.claude.com/docs/en/mcp.md
- [CC-manifest] https://code.claude.com/docs/en/plugins/manifest-reference.md
- [CC-loading] https://code.claude.com/docs/en/plugins/loading.md
- [CC-host] https://code.claude.com/docs/en/plugins/host-marketplace.md
- [CC-skills] https://code.claude.com/docs/en/skills.md
- [CC-settings] https://code.claude.com/docs/en/settings-reference.md
- [CC-sessions] https://code.claude.com/docs/en/sessions.md
- [CC-sdk] https://code.claude.com/docs/en/agent-sdk/claude-code-features.md, plus `typescript.md` and `plugins.md`
- [MCP-roots] https://modelcontextprotocol.io/specification/latest/client/roots
- [Cursor-mcp] https://cursor.com/docs/context/mcp
- [Cursor-hooks] https://cursor.com/docs/hooks and https://cursor.com/docs/agent/hooks
- [Codex-mcp] https://learn.chatgpt.com/docs/extend/mcp, formerly developers.openai.com/codex/mcp
- [Codex-hooks] https://learn.chatgpt.com/docs/hooks

## Summary

| M0 question | Answer | Status |
| --- | --- | --- |
| 1. How does the MCP server learn the project? | In Claude Code, the server gets `CLAUDE_PROJECT_DIR`, its cwd and MCP roots, and **all three are the launch directory, not the git root**. In Cursor, the server's cwd is the home directory and the roots are unusable, but `${workspaceFolder}` **works in the user-level** `mcp.json`. Codex gives no documented signal. Roots are deprecated in the MCP spec. **Every tool takes an explicit `projectRoot`**, and the server falls back to an env var, then roots, then cwd, then walks up to `.git`. | Verified (Windows) for Claude Code and Cursor. Codex: Docs. |
| 2. Session-end hook, transcript path, retention | `SessionEnd` input has `session_id`, `transcript_path`, `cwd` and `reason`, and the transcript file exists when the hook runs. It fires on `/exit`, Ctrl-C, closing the window, `/clear` and `/resume`. It **does not fire on a hard kill**. Cursor's `sessionEnd` did not fire in our test. The budget is 1.5 s, and a plugin cannot raise it. Claude Code keeps transcripts for 30 days (`cleanupPeriodDays`). | Verified (Windows) |
| 3. Skill naming and auto-invocation | A skill's name is `/<plugin>:<skill>`, and the bare `/<skill>` also works. Both work in `-p`. The model invokes a skill on its own from its `description`, and `disable-model-invocation: true` stops that. | Verified (Windows) |
| 4. Private git marketplace | It works when git can authenticate **without prompting**. On a default Windows setup it fails: SSH has no key and Git Credential Manager needs a window. The fix is `gh auth setup-git` or an SSH key in the agent. | Verified (Windows). Pending macOS. |
| 5. `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}` | ROOT is the versioned cache dir and changes on every update. DATA is kept across updates and **deleted on uninstall**. Both are substituted in hooks, `.mcp.json` and skill bodies, and exported to hook and server processes. Cursor, which also loads Claude Code plugins, substitutes ROOT but not DATA. | Verified (Windows) |

Two findings were not part of the M0 questions but affect the design:

- **A user-scope plugin runs in every session on the machine.** That covers every project, Claude
  Code CLI and Desktop, and Cursor, which loads installed Claude Code plugins. In 5 days the probe
  logged sessions from 5 unrelated repos, including a client repo. See §7, C10.
- **The MCP server lives as long as the `claude` process, not as long as a session id.** `/clear`
  and `/resume` change the session id but keep the same server. See §2.3.

## 1. Project context

### 1.1 Claude Code (Verified, Windows)

The probe server logs its cwd, its env and the reply to `roots/list`, and resolves the project
through the tool `whereami`. Each case ran `claude -p` with `--plugin-dir spike/plugin`.

| Launch directory | Server cwd | `CLAUDE_PROJECT_DIR` | `roots/list` | Git root found by walking up |
| --- | --- | --- | --- | --- |
| Repo root | repo root | repo root | `[repo root]` | repo root |
| `spike/` (subdirectory) | `spike/` | `spike/` | `[spike/]` | repo root |
| `git worktree` | worktree | worktree | `[worktree]` | worktree (its `.git` is a file) |
| Non-git temp dir | temp dir | temp dir | `[temp dir]` | none |
| Non-git dir with `--add-dir <repo>` | temp dir | temp dir | `[temp dir, repo]` | only through the second root |
| Any dir, with the `projectRoot` argument | n/a | n/a | n/a | repo root |

Other observations:

- **One server process per `claude` process.** 2 concurrent sessions had different server pids,
  and each server's parent was its own `claude` process. The server exits when stdin closes, which
  happens when the process exits. One server can serve several session ids, because of `/clear` and
  `/resume` (§2.3).
- **Protocol.** Claude Code first sends `server/discover`, which is the 2026-07-28 "modern" era.
  When the server answers `-32601`, it falls back to `initialize` with `protocolVersion: "2025-11-25"`.
  It declares `roots: { listChanged: true }` and answers `roots/list`. Seen on both 2.1.296 and 2.1.322.
- **The server finds bundled files without `CLAUDE_PLUGIN_ROOT`.** It resolved
  `../graphs/marker.yaml` relative to `import.meta.url`, both in the `--plugin-dir` copy and in the
  installed cache copy. This also works in Cursor and Codex, which do not set that variable.
- **MCP tools are deferred.** In every run the model called `ToolSearch` before it called
  `mcp__plugin_learning-probe_probe__whereami`. A plugin MCP tool is named
  `mcp__plugin_<plugin>_<server>__<tool>`.
- **The model passes `projectRoot` on its own** when the tool description asks for it. This
  happened in 2 runs where the prompt did not mention it.
- `${CLAUDE_PROJECT_DIR}` is **not** substituted inside `.mcp.json`. `${CLAUDE_PROJECT_DIR:-unset}`
  expanded to `unset`. It reaches the server only as a real environment variable.

### 1.2 What the docs say for other agents

| Agent | Server cwd | Env with the project | Roots | Status |
| --- | --- | --- | --- | --- |
| Claude Code | Launch dir | `CLAUDE_PROJECT_DIR` (launch dir) | Yes: the launch dir plus `--add-dir` dirs | Verified |
| Cursor | **Home dir** | `${workspaceFolder}` expands **in the user-level** `~/.cursor/mcp.json` too. The docs mention only the project level [Cursor-mcp]. | Declared with `listChanged: false`, but the values are unusable (§1.3) | Verified (Windows) |
| Codex | Not documented. Third-party reports say the plugin cache | None. There is a static `cwd` field [Codex-mcp] | Not documented. Third-party reports say `roots: []` | Docs and third-party only |
| Copilot, Gemini CLI, JetBrains, Windsurf | — | — | — | Not checked |

The MCP spec 2026-07-28 **deprecates roots** and says "existing implementations SHOULD migrate to
passing directories or files via tool parameters, resource URIs, or server configuration"
[MCP-roots]. The Chorus MCP takes the same approach: its tools require `projectSlug`, and its
instructions say not to infer the project from git (`platform/src/backend/src/modules/mcp/mcp-instructions.ts`).

### 1.3 Cursor (Verified, Windows, Cursor 3.27.22)

Setup: `spike/cursor/apply.mjs` added a `learning-probe` stdio entry to `~/.cursor/mcp.json` with
`env: { PROBE_WORKSPACE: "${workspaceFolder}" }`, and created `~/.cursor/hooks.json`. The entry
stayed in place from 2026-11-11 to 2026-11-16, so it also logged the user's normal Cursor use.

- **Protocol.** Cursor sent `initialize` with `protocolVersion: "2025-11-25"` and client
  `cursor-vscode` 1.0.0. It did not send `server/discover`.
- **One server per window.** Each Cursor window starts its own server. All of them run with cwd =
  the **home directory** (`C:\Users\mxrya`).
- **`${workspaceFolder}` works in the user-level config.** In every server, `PROBE_WORKSPACE` was
  that window's folder (for example `C:\Users\mxrya\work\teaching-agent`). This is the most
  reliable automatic signal in Cursor.
- **Do not use the roots.** Cursor declares `roots: { listChanged: false }`, and `roots/list`:
  - returns the folders of **all open windows**, in no fixed order (for example
    `[teaching-agent, platform]` in both windows);
  - uses **plain Windows paths** (`c:\Users\...`), not the `file://` URIs that the spec requires.
- **No project env.** The server process gets no `CURSOR_PROJECT_DIR` or `CLAUDE_PROJECT_DIR`.
  As a result, `whereami` without arguments resolved nothing in Cursor.
- **Cursor also loads installed Claude Code plugins.** Next to `user-learning-probe` (from
  `mcp.json`), Cursor started a second server, `plugin-learning-probe-probe`, from
  `~/.claude/plugins/cache/teaching-spike/learning-probe/0.0.2/`. In that server
  `${CLAUDE_PLUGIN_ROOT}` was expanded in `args` and `env`, `${CLAUDE_PLUGIN_DATA}` stayed a
  literal string, and neither variable was in the process env. We did **not observe** the plugin's
  Claude Code hooks running in Cursor. However, 1 Claude-hook `Stop` record carried `CURSOR_`
  variables, and nobody inspected it before the logs were deleted. So this point is unverified:
  re-check it in M9. We did not check skills.
- **The model calls tools through dynamic lookup.** The agent called `GetDynamicTools` for both
  servers, then `CallDynamicTool` on `user-learning-probe`. We did not observe a call with the
  `projectRoot` argument: the second prompt of the checklist is not in the transcript.
- **Hooks.**
  - `sessionStart` input includes `session_id`/`conversation_id`, `workspace_roots`
    (`["/C:/Users/mxrya/work/teaching-agent"]`, with a leading slash), `composer_mode`,
    `user_email`, and `transcript_path: null`. The transcript does not exist yet at that point.
  - `stop` input includes `status`, token counts and `transcript_path`, and the file exists at
    `~/.cursor/projects/<slug>/agent-transcripts/<id>/<id>.jsonl`. The transcript format is
    `{role, message:{content:[…]}}` per line, which is different from Claude Code's.
  - Hook processes get `CURSOR_PROJECT_DIR` **and** `CLAUDE_PROJECT_DIR`, both set to the
    workspace. Their cwd is `~/.cursor`, and Cursor runs them through PowerShell.
  - **The lifecycle hooks were unreliable in this small test (2 chats).**
    - `sessionEnd` never fired, not when a new chat started and not when the chat was closed.
    - The chat that produced the `stop` (`dd2e…`) had **no** `sessionStart`.
    - The chat with a `sessionStart` (`3d1c…`) had no `stop`.
    - In total, 1 `sessionStart` and 1 `stop` were logged.
    - So in Cursor, the first `stop` is the only event that dependably comes with a transcript.
      Repeat this with more chats in M9.

### 1.4 Decision (agreed in the M0 grilling session, confirmed by the results)

Every tool that needs a project accepts an optional `projectRoot`. The server resolves the project
in this order:

1. The `projectRoot` argument.
2. `ROKO_LEARNING_PROJECT_DIR`, which Cursor setup docs set to `${workspaceFolder}` in the
   user-level `mcp.json`, then `CLAUDE_PROJECT_DIR`.
3. Each MCP root, but only when it is a valid `file://` URI and the client sent exactly one root.
   Cursor's roots fail both checks.
4. The server's cwd.

For each candidate, the server walks up to the nearest `.git`, which can be a directory or a
worktree file. It uses the first candidate that is inside a repo. If none is, it returns an error
that tells the agent to pass `projectRoot`.

Then `<project-id>` comes from the git remote. Because of that, every worktree of a repo maps to
the same project, which is what we want.

## 2. Session end, transcripts, retention

### 2.1 Hook input (Verified, Windows)

| Event | Fields seen | Transcript file at hook time |
| --- | --- | --- |
| `SessionStart` | `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `source` (`startup`) | **Not yet created** |
| `Stop` (after every turn) | `session_id`, `transcript_path`, `cwd`, `hook_event_name`, … | Exists |
| `SessionEnd` | `session_id`, `transcript_path`, `cwd`, `prompt_id`, `hook_event_name`, `reason` | Exists, about 68 KB for a 1-turn run |

- `reason` is `other` for a `-p` run that ends normally.
- Every hook process runs with its cwd set to the launch directory. It gets `CLAUDE_PROJECT_DIR`,
  `CLAUDE_PLUGIN_ROOT` and `CLAUDE_PLUGIN_DATA` as environment variables.
- **Timing.** Starting Node and handling the hook took 31–42 ms. The SessionEnd budget is
  **1.5 s**, and "timeouts set on plugin-provided hooks don't raise the budget" [CC-hooks,
  "SessionEnd"]. Only the user can raise it, in user settings or with
  `CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS`. Appending a line to a queue file fits easily.
- Transcript path: `~/.claude/projects/<project>/<session-id>.jsonl`. Here `<project>` is the
  launch directory with every non-alphanumeric character replaced by `-`, for example
  `C--Users-mxrya-work-teaching-agent`.
  The docs say the format is internal and may change [CC-sessions].

### 2.2 Exits that skip SessionEnd (Verified, Windows)

| Exit | SessionEnd fired? |
| --- | --- |
| `-p` run that finishes normally | Yes, with `reason: other` |
| Hard kill (`taskkill /t /f` on the `claude` process tree) | **No**. Only SessionStart was logged, but the transcript file stayed on disk. |
| Interactive exits | See §2.3 |

### 2.3 Interactive exits (Verified, Windows, Claude Code 2.1.325 CLI)

The user ran a checklist by hand. The logs show the reasons and the order, but not the keys
pressed. For example, `/exit` and Ctrl-C both log `prompt_input_exit`, and step 1 was done as
exit, then resume, then `/clear`. So each action below is **matched to its reason by order and
timing (inferred)**. The `/clear` and `/resume` rows are certain, because their reasons are unique.
Interactive exits were not tested on macOS: `run-macos.sh` does not cover them.

| Action | Hooks seen |
| --- | --- |
| `/exit` | `SessionEnd reason=prompt_input_exit` |
| Ctrl-C twice | `SessionEnd reason=prompt_input_exit` |
| Closing the terminal window | `SessionEnd reason=other`. The transcript exists. |
| `/clear` | `SessionEnd reason=clear` for the old id, then `SessionStart source=clear` with a **new** id |
| `/resume` → pick a session | `SessionEnd reason=resume` for the current id, then `SessionStart source=resume` with the **picked** id |
| Exit before any prompt | `SessionEnd`, but **no transcript file**. Claude Code creates it only after the first message. |

- **The MCP server outlives session ids.** Server pid 45948 ran from just after start until
  `/exit` (10:36–10:43). Over that time it served the original session, the resumed session and
  the session created by `/clear`. Two consequences: the server cannot learn "the current session"
  at startup, and moments must carry the session id. The capture skill can pass
  `${CLAUDE_SESSION_ID}`, which is substituted in skill bodies [CC-skills].
- A resumed session gets a second `SessionStart`/`SessionEnd` pair with the same id. The queue
  must therefore deduplicate by session id.
- The queue must accept entries whose transcript never appears.

### 2.4 Retention (Docs)

`cleanupPeriodDays` defaults to **30**, has a minimum of 1, and the cleanup runs in the background
after a session starts [CC-settings]. Following the grilling decision (Q12), we keep only the path.
If the transcript is gone by the time of `learn`, `learn` uses the moments recorded through MCP
and warns the developer.

Cursor passes `transcript_path` to every hook. It is `null` when transcripts are off
[Cursor-hooks]. Codex passes `transcript_path` to every hook, but the docs say it "isn't a stable
interface" [Codex-hooks].

## 3. Skills (Verified, Windows)

- **Names.** `skills/<name>/SKILL.md` in plugin `learning-probe` showed up as
  `learning-probe:probe-auto` and `learning-probe:probe-manual`, both in the `system/init` skills
  list and in the slash commands.
- **In `-p` mode.** Both `/learning-probe:probe-manual` and the bare `/probe-manual` ran the skill.
- **Substitution in the skill body.** `${CLAUDE_PLUGIN_ROOT}` became
  `C:/Users/.../spike/plugin`, and `${CLAUDE_SKILL_DIR}` became `.../skills/probe-manual`. Both use
  forward slashes.
- **Auto-invocation.** We used the default model and a skill whose description has a narrow
  trigger. The model invoked the `Skill` tool on **5 of 5** matching prompts and **0 of 2**
  non-matching prompts. It never invoked the `disable-model-invocation: true` skill, even for a
  prompt about exactly what that skill does.
- **What this means for `capture`.** Auto-invocation works when the description says when to use
  the skill. However, `capture` has to be active for a whole work session. It has no single
  trigger phrase, so the description alone may not fire it at the right moments. M6 should test a
  `SessionStart` hook that adds a short capture instruction through `additionalContext`. The docs
  say this works [CC-hooks, "SessionStart"]. The hook would complement the skill.

## 4. Private git marketplace (Verified, Windows; Pending macOS)

Setup: the branch `spike/marketplace` adds `.claude-plugin/marketplace.json` at the repo root, with
`"source": "./spike/plugin"`. The repo is private.

| Step | Default Windows setup (SSH key denied, Git Credential Manager) | With the `gh` credential helper |
| --- | --- | --- |
| `claude plugin marketplace add ROKOLabs/teaching-agent#spike/marketplace` | **Fails** in about 5 s. HTTPS fails with "Cannot prompt because user interactivity has been disabled", and SSH fails with "Permission denied (publickey)". The message is clear. | Works |
| `claude plugin install learning-probe@teaching-spike --scope user -y` | (not reached) | Works, and installs to `~/.claude/plugins/cache/teaching-spike/learning-probe/0.0.1/` |
| `claude plugin marketplace update` / `plugin update` after a version bump | **Fails without an error.** The output says "already at the latest version (0.0.1)" and then shows a warning that the marketplace was not refreshed. | Works: "updated from 0.0.1 to 0.0.2" |

Notes:

- Claude Code tries HTTPS first and then SSH. Git runs with prompts disabled. Claude Code has no
  token setting of its own. `GITHUB_TOKEN` alone does nothing; a token works only through a
  credential helper [CC-host].
- The working fix on this machine: `gh auth login`, then `gh auth setup-git`. For the test, I set
  the same helper only through `GIT_CONFIG_*` environment variables, so the user's git config did
  not change. Another fix is an SSH key loaded in ssh-agent, with `github.com` in `known_hosts`.
- Auto-update is off by default for third-party marketplaces [CC-loading]. Developers must run
  `claude plugin marketplace update` themselves, or turn on auto-update for the marketplace.
- The `#ref` form pins a branch, and `marketplace list` shows `ROKOLabs/teaching-agent@spike/marketplace`.
- macOS (Keychain helper, `node` on the GUI `PATH`): run `spike/run-macos.sh`.

## 5. Plugin variables (Verified, Windows)

| | `--plugin-dir` | Installed 0.0.1 | After update to 0.0.2 |
| --- | --- | --- | --- |
| `CLAUDE_PLUGIN_ROOT` | the directory itself | `~/.claude/plugins/cache/teaching-spike/learning-probe/0.0.1` | `…/0.0.2`. The old dir gets `.orphaned_at` and an `.in_use/` folder. |
| `CLAUDE_PLUGIN_DATA` | `~/.claude/plugins/data/learning-probe-inline` | `~/.claude/plugins/data/learning-probe-teaching-spike` | Same dir. A test file inside it was kept. |

- **Where the variables are substituted.** Hook `command` and `args`, `.mcp.json` `args` and `env`,
  and skill bodies. In substituted strings they use forward slashes. As exported environment
  variables in exec-form hooks and in the server, they use native backslashes.
- **Paths with spaces.** A plugin copied to `…/plugin with spaces/` worked with exec-form hooks and
  with the server. The shell-form hook with a quoted `"${CLAUDE_PLUGIN_ROOT}"` also worked, and
  `claude plugin validate --strict` passed.
- **Uninstall.** `claude plugin uninstall learning-probe@teaching-spike` **deleted**
  `~/.claude/plugins/data/learning-probe-teaching-spike`, including our test file. `--keep-data`
  would keep it [CC-manifest]. The cache dirs were not deleted. They got `.orphaned_at`, and 0.0.2
  had an `.in_use/` folder with 5 entries because sessions were still running. Claude Code's
  background sweep removes them later [CC-loading]. `marketplace remove` did not delete them
  either.
- **Uninstall does not stop running sessions.** Sessions that loaded the plugin keep its MCP
  server and hooks until they restart.
- **For the design.** This confirms that CLAUDE.md is right to avoid `CLAUDE_PLUGIN_DATA`.
  `--plugin-dir` development runs and installed runs even use different DATA dirs.

## 6. Chorus integration notes

Sources: the Chorus repo at `C:\Users\mxrya\work\platform` (which still calls itself "Roko Platform"), and [CC-sdk].

Chorus runs agents in 3 modes:

1. **Unmanaged.** The developer's own Claude Code, Codex or Copilot calls `<deployment>/api/mcp`.
   This is what design.md assumes, and our plugin works here. **v1 supports only this mode**
   (grilling decision Q7).
2. **"My computer" daemon sessions.** These run on the developer's machine through Agent SDK
   0.3.300, and Chorus drives them from its web UI. Our plugin probably does not load there:
   - The Claude runtime passes no `settingSources`. According to [CC-sdk], that **does** load user,
     project and local settings, CLAUDE.md and `.claude/` skills.
   - However, the SDK `plugins` option defaults to `[]`, and the docs say that a plugin installed
     with the CLI must be passed in by its path. So our skills, hooks and MCP server would be
     missing (Docs; not tested here, because the daemon is not installed).
   - The Codex runtime turns off every member plugin on purpose (`runtimes/codex.ts:100-150`, CR-586).
   - Supporting this mode needs a Chorus change. One option: the daemon passes
     `plugins: [{ type: "local", path: <learning plugin> }]`, or a member-level allowlist.
3. **Cloud sessions.** A Kubernetes Job with a fresh `CLAUDE_CONFIG_DIR`, checkpointed to S3/Azure.
   This breaks constraints 1 and 2, so it is out of scope.

Other notes:

- **The Chorus MCP cannot host our tools as they are.** Its tools are hardcoded. Custom tools in
  the MCP Gateway are called from the server over HTTP, and they are gated. Moving the learning
  tools there means a core Chorus change. The personal data would then live in the client's
  single-tenant database. Decision Q8: personal data stays local, and this can be revisited.
- **Another integration path to investigate:** per-project **Chorus skills**. These are agent
  instructions served over MCP and editable in Fleet → Skills. They could deliver the `capture`
  instructions to any agent connected to Chorus, including agents that cannot load our plugin.
  The tools would still come from our local server.
- **Name collision.** Chorus "skills" are instruction documents, and ours are Claude Code skills.
  The docs and the UI copy should say which one they mean.
- **Precedent.** Chorus's `roko-report-token-usage-*` skills already have the local agent read its
  own transcript. Our `learn` consolidation does the same.
- Chorus repos have a `.roko/` folder. Decision Q14: keep `.learning/project-graph.yaml`.

## 7. Contradictions with design.md and CLAUDE.md, and proposed changes

These are proposals only. design.md and CLAUDE.md are unchanged until they are approved.

| # | Where | What the spike found | Proposed change |
| --- | --- | --- | --- |
| C1 | design.md §5 "resolves it via the project-context mechanism chosen in M0" | No automatic signal works across agents. In Claude Code the signals give the launch dir, not the git root. Roots are deprecated. | Specify the `projectRoot` argument plus the fallback chain in §1.4. Add `projectRoot` to every project-scoped tool in the §5 table. |
| C2 | design.md §1 and §6: "A hook runs the bundled CLI… only appends the session id and transcript path" at session end | SessionEnd does not fire on a hard kill. Cursor's `sessionEnd` did not fire at all in our test. SessionStart already has `transcript_path` in Claude Code. `/clear` and `/resume` create new or repeated ids. | Append the queue entry at **SessionStart** (in Cursor, at the first `stop`, because its `sessionStart` has no transcript path). Mark it ended at SessionEnd. Deduplicate by session id. `learn` treats every queued session as pending once its transcript has not changed for some minutes, and skips entries without a transcript. All hooks stay well under 100 ms. |
| C3 | design.md §6 hook command `node ${CLAUDE_PLUGIN_ROOT}/dist/cli.js session-ended` | That is shell form with the variable unquoted. It breaks on paths with spaces, and `claude plugin validate` warns about it. | Use exec form: `"command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/dist/cli.js", "session-ended"]`. Do the same in `.mcp.json`. |
| C4 | CLAUDE.md "Bump the version in both `marketplace.json` and `plugin.json`" | The docs say to set `version` in one place only. `plugin.json` wins, and validate warns if both are set. A set version pins users until the next bump. | Set `version` only in `plugin.json` and bump it on every release (grilling decision Q13). Fix CLAUDE.md in M1. |
| C5 | design.md §1 "Learning session… consolidates pending transcripts" | Transcripts can be deleted after 30 days, and Cursor's can be `null`. | `learn` falls back to recorded moments and warns (Q12). Write this down in §1. |
| C6 | design.md §6 `capture` "Skill (auto)" | Auto-invocation works for a clear trigger. `capture` must run throughout a session. | Keep the skill. Add a `SessionStart` hook that injects a short capture reminder through `additionalContext`. Measure both in M6. |
| C7 | design.md §5 "MCP prompts mirror each skill's instructions" for Cursor and Codex | Not contradicted. However, Codex inside Chorus daemon sessions disables plugins, and roots are deprecated. | Keep the plan. Note that a client which cannot pass `projectRoot` cannot be supported. |
| C8 | CLAUDE.md "the official MCP TypeScript SDK" | The SDK split into v1 (`@modelcontextprotocol/sdk`, maintenance only) and v2 (`@modelcontextprotocol/server`, stable since 2026-07-27, 2026-07-28 spec). Claude Code already tries the 2026-07-28 `server/discover` first. | M1 decision. I recommend v2 with dual-era stdio serving (`serveStdio`). Verify against its README in M1. |
| C9 | Private marketplace distribution (design.md §8 M0.4) | Install fails on a default setup, and so do updates, with only a warning. | The pilot setup docs must include `gh auth login` and `gh auth setup-git`, or an SSH key. They should also tell developers to run `claude plugin marketplace update` or turn on auto-update. |
| C10 | design.md implies the harness acts only on pilot projects; constraint 3 forbids project-scope config in the repo | A user-scope plugin runs in **every** Claude Code session (CLI and Desktop) and in Cursor, across all repos, including client repos. Project-scope install would write `.claude/settings.json` into the repo. | Add an explicit **per-project opt-in**. Hooks and tools do nothing (exit 0, no files written) unless `~/.roko-learning/projects/<project-id>/` exists. That folder is created only when the developer runs `onboard` or `project-graph` in that repo. Add this as a rule in design.md §4. |
| C11 | design.md §5 "Other agents use the same MCP server directly"; M9 setup docs for Cursor | Cursor already loads our Claude Code plugin's MCP server when the plugin is installed. A second entry in `mcp.json` would create a duplicate server. Cursor does not substitute `${CLAUDE_PLUGIN_DATA}`. We did not observe it running our Claude Code hooks, but that is unverified (§1.3). | M9: decide on **one** Cursor path. Option A: the plugin import alone, which needs `projectRoot` from the agent. Option B: a user-level `mcp.json` entry with `ROKO_LEARNING_PROJECT_DIR=${workspaceFolder}`, plus Cursor hooks for capture. Test in M9 whether Cursor expands `${workspaceFolder}` inside an imported plugin's `.mcp.json`. |
| C12 | design.md §5 `moments_record` "for the current session" | The server process outlives session ids (`/clear`, `/resume`), and Cursor runs one server per window. | `moments_record` takes `sessionId` as an argument. The capture skill passes `${CLAUDE_SESSION_ID}`, and the server never infers it. |

## 8. Cleanup log

Changes made on this machine for the spike, and how each one is undone:

| Change | Undo | Status |
| --- | --- | --- |
| Marketplace `teaching-spike` added to user settings | `claude plugin marketplace remove teaching-spike` | Done |
| Plugin `learning-probe@teaching-spike` installed (user scope) | `claude plugin uninstall learning-probe@teaching-spike` | Done. The data dir was deleted. |
| Plugin cache `~/.claude/plugins/cache/teaching-spike/` | Claude Code's background sweep, after the sessions that use it restart | Marked `.orphaned_at`. Still there while sessions run. |
| `~/.claude/plugins/data/learning-probe-inline` (from `--plugin-dir` runs) | Delete | Done |
| `~/.cursor/mcp.json` entry and new `~/.cursor/hooks.json` | `node spike/cursor/restore.mjs` | Done. `mcp.json` is byte-identical to the original, and `hooks.json` is removed. |
| Probe logs in `~/.roko-learning-spike/` and `%TEMP%/m0-*` | Delete | Done. A session that still has the plugin loaded can write logs there again until it restarts. |
| Branch `spike/marketplace` on GitHub | Delete when no longer needed (user decides) | Kept |

Checked against copies taken before the spike:
- `~/.claude/settings.json` is identical.
- `claude plugin list` and `claude plugin marketplace list` have no probe entries. The only
  differences are unrelated: `skill-creator` auto-updated, and the CLI now lists plugins synced
  from claude.ai.

## 9. Open items

- On a Mac, run `git clone -b spike/marketplace https://github.com/ROKOLabs/teaching-agent.git`,
  then `bash spike/run-macos.sh > m0-macos.txt 2>&1`, and add the results to §4 and §1.1. As of
  this commit, `main` is not pushed. The `spike/marketplace` branch has `spike/` but not this file.
  The script needs a signed-in `claude` CLI and the `gh` credential helper (see §4).
- Codex: verify by experiment if Codex is ever installed.
- Chorus daemon: verify whether a plugin can load in daemon sessions, together with the Chorus team.
