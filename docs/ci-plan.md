# CI plan (on hold)

**Status:** on hold. CI is added only after the VP confirms the pilot. Until then, run the
checks locally before every commit (see CLAUDE.md, "Local testing").

CLAUDE.md requires that "CI must fail if `dist/` is stale". CI runs the same checks a developer
runs before a commit, so every push gets the same gate.

## Facts checked on 2026-11-16

Check these again before you implement the plan. Versions and prices change.

| Fact | Value |
| --- | --- |
| Repo | Private, Actions enabled, all actions allowed, no workflows yet. The default branch is `spike/marketplace`. |
| Budget | The ROKOLabs org is on GitHub Free. It gets $12 of compute a month for private repos, shared by the whole org (187 seats), which is about 2,000 Linux minutes. Windows costs about 1.7x Linux and macOS about 10x. When the budget is spent and there is no payment method on file, GitHub blocks the runs. |
| Actions | `actions/checkout` v7.0.1 (commit `3d3c42e5aac5ba805825da76410c181273ba90b1`) and `actions/setup-node` v7.1.0 (commit `949feb2413d6458794dcd2491c4babbbce0c15c1`). setup-node has Node 24.22.3 and 26.13.1. |
| Claude CLI | The npm package `@anthropic-ai/claude-code` gets its binary through a `postinstall` script, and npm 11 can block install scripts. The native installer `install.sh <version>` downloads from `downloads.claude.ai`, checks the SHA-256 against the release manifest, and installs that exact version to `~/.local/bin`. |
| Validate | `claude plugin validate` needs no login. Both commands exit 0 with an empty config dir and no API key. |
| Lockfile | The lockfile was created on Windows, but it contains the Linux x64 native packages for esbuild, Biome, rolldown and lightningcss. So `npm ci` on Ubuntu finds its binaries. |

## Workflow: `.github/workflows/ci.yml`

- **Triggers.** `push` to `main`, `pull_request`, and `workflow_dispatch`. A `concurrency`
  group per ref cancels older runs on the same branch, which saves budget.
- **Permissions.** `contents: read` only.
- **Timeouts.** `timeout-minutes: 10` on every job. Without it, a hung stdio test could run for
  GitHub's default 6 hours and use about a third of the org's monthly budget.
- **Pinned actions.** Actions are pinned to full commit SHAs, with the version in a comment, so
  a moved tag cannot change what runs.
- **Job `check`**, on `ubuntu-latest`, with a matrix of Node `24` and `26`:
  1. checkout, then setup-node with `cache: npm`;
  2. `npm ci`;
  3. `npm run check-dist`, first, so a stale bundle fails with the clear check-dist message;
  4. `npm run lint`, `npm run typecheck`, `npm test`;
  5. fail if `git status --porcelain` is not empty. This catches a test or build that writes
     files into the repo.
- **Job `validate-plugin`**, on `ubuntu-latest` with Node 24:
  - It installs a pinned Claude Code with
    `curl -fsSL https://claude.ai/install.sh | bash -s <version>`, adds `~/.local/bin` to
    `GITHUB_PATH`, and checks that `claude --version` prints that version.
  - It sets `DISABLE_AUTOUPDATER=1` and `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`.
  - It runs `claude plugin validate .` and `claude plugin validate ./plugins/learning --strict`.
  - Because the version is pinned, a new Claude Code release can't break CI. Bumping the pin is
    a one-line change.
- **Cost.** About 3 to 4 billed minutes per push, because GitHub rounds each job up to a whole
  minute.
- **Linux only.** A bundle committed from Windows or a Mac gets checked against a Linux build
  on every push, so Linux catches cross-OS differences in the bundle. Windows and macOS runners
  would cost more and add little coverage.
- **README.** Add one sentence to "Develop": CI runs the same scripts on Node 24 and 26 and
  validates the manifests.

## Rollout decisions

- **Push `main`.** The push runs CI once, on the tip commit.
- **Set the default branch to `main`.** The README install command reads the default branch,
  and GitHub offers `workflow_dispatch` only for workflows on the default branch. Deleting
  `spike/marketplace` is a separate choice.

## Verification

1. **Before the commit.** Run each workflow step by hand, in the workflow's order. For the
   validate commands, use the `claude` already installed on the machine, and don't run the
   installer on a dev machine, because it would add a second `claude` to PATH. No local tool runs
   GitHub Actions YAML, so a YAML mistake shows up only on the first run.
2. **After the push.** Watch the first run with `gh run watch`. Expect both `check` jobs and
   `validate-plugin` to pass.
3. **Negative check (optional).** Push a throwaway branch with a source change and no rebuilt
   `dist/`, start the workflow on it with `workflow_dispatch`, and expect `check-dist` to fail.
   Then delete the branch.
