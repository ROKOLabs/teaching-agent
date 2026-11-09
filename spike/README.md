# M0 spike probes

Throwaway, zero-dependency probes that check the platform assumptions in `docs/design.md`.
The findings are in `docs/spike.md`. Re-run these when Claude Code, Cursor or the MCP spec changes.

| Path | What it is |
| --- | --- |
| `plugin/` | `learning-probe`, a Claude Code plugin: a stdio MCP server, lifecycle hooks, 2 skills |
| `plugin/probe-server/server.mjs` | Raw JSON-RPC MCP server. Logs cwd, env, protocol, roots; tool `whereami` |
| `plugin/probe-hook/hook.mjs` | Hook command. Logs stdin JSON, env, transcript file state |
| `run-auto.mjs` | Runs the non-interactive Claude Code matrix and prints a JSON summary |
| `run-macos.sh` | macOS checks plus the matrix; paste its output into `docs/spike.md` |
| `cursor/apply.mjs`, `cursor/restore.mjs` | Temporarily add the probe to Cursor's user config, then undo |

Logs go to `~/.roko-learning-spike/logs/` (or `PROBE_LOG_DIR`). Env values whose names look like
secrets or identities are redacted. Delete the folder when done.

## Run

```bash
claude plugin validate ./spike/plugin --strict
node spike/run-auto.mjs                      # all cases with --plugin-dir
node spike/run-auto.mjs --only repo-root     # one case
node spike/run-auto.mjs --installed          # use the installed plugin
```

`run-auto.mjs` needs a signed-in `claude` CLI. It removes inherited `CLAUDE*`/`ANTHROPIC*` variables
so a run from inside another Claude Code session behaves like a fresh terminal. Child sessions may
use only the probe tool and the Skill tool.

Private marketplace test: the `spike/marketplace` branch adds `.claude-plugin/marketplace.json` at the
repo root (marketplace name `teaching-spike`).

```bash
claude plugin marketplace add ROKOLabs/teaching-agent#spike/marketplace
claude plugin install learning-probe@teaching-spike -y
```

## Clean up

```bash
claude plugin uninstall learning-probe@teaching-spike
claude plugin marketplace remove teaching-spike
node spike/cursor/restore.mjs
rm -rf ~/.roko-learning-spike
```
