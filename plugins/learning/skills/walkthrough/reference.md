# Walkthrough reference

## Resolving the change

**The default branch:** `git symbolic-ref --short refs/remotes/origin/HEAD`; when that fails, the
first of `origin/master` and `origin/main` that `git rev-parse --verify --quiet` finds.

| What | Base, head and branch |
| --- | --- |
| nothing | head `HEAD`; branch `git rev-parse --abbrev-ref HEAD`; base `git merge-base HEAD <default>`. Uncommitted files: `git status --porcelain`. When head and base are the same commit, ask what to walk through, and stop |
| a branch name | the first ref that `git rev-parse --verify --quiet` finds: `refs/heads/<name>`, then `refs/remotes/origin/<name>`. When neither exists, `git fetch origin <name>` (rule 2), then `origin/<name>`. Base `git merge-base <ref> <default>`; branch `<name>` |
| `PR #N` | the merge commit: `git log <default> --merges -F --grep "pull request #N)" --grep "pull request #N from" --format=%H -n 1` (two `--grep` match either). Head is that commit, base its first parent (`<merge>^1`). The branch comes from its message: "Merged in <branch> (pull request #N)" (Bitbucket) or "Merge pull request #N from <owner>/<branch>" (GitHub). No merge commit (a squash merge): show `git log <default> -F --grep "#N" --format="%h %ad %s" --date=short -n 5`, and ask which one |
| a commit | with two parents, as a merge commit above; with one, base `<commit>^` and head `<commit>` |
| `area <id>` | read the pointers in `.learning/areas/<id>.yaml`, then show `git log <default> --first-parent -n 10 --format="%h %ad %s" --date=short -- <pointers>` as a numbered list, and ask which one. Then resolve it as a commit |

Say in one line what you resolved: "🔎 <what>: <N> files changed, <base short sha>..<head short
sha>". For a colleague's change, add: "<author>'s work sessions aren't on this machine, so the
reasons come from the code (📝)." Refer to the author by name, or as "the author"; never guess a
pronoun.

## Stops

A stop is one step of the request flow, with the files that change it.

1. **Order.** Follow the request: the entry point (controller, endpoint, API handler) → the
   service or business logic → data access (DAO, repository, SQL functions) → the database
   (schema, migrations) → background work (workers, async tasks) → tests and config.
   - When `overview` is true, use the flow concepts (`flow`): their summaries name this
     project's layers, and their pointers show where each layer lives. Name the stops with the
     project's own words.
   - When `overview` is false, place files by their folders and names, and use `areas` in order
     as a tie-break. Say once, in the big picture: "This project has no overview area yet, so
     the order comes from folder names. `/learning:project-graph area overview` adds one."
2. **Size.** 3–7 stops. Put files of the same concept and layer in one stop. Line-level detail for
   about 15 files at most, the ones with the biggest backend changes; for the rest, one line each
   ("also changed: …"), and the developer can ask for them.
3. **Outside the backend.** Unmapped files under frontend folders (`*.ts` and `*.html` in the web
   app, styles, assets) get one line in total in the big picture. Unmapped backend files get a
   stop like any other file.
4. **Reasons.** For each stop, collect the reasons before you show it: moments whose `codeRefs`
   point into its files, lessons whose `codeRefs` do, then step 5 of SKILL.md.

## Big picture

Head it "🗺️ **<what>: the big picture**". Then:
- **What it does** in 2–3 sentences, for the user of the product, then for the code.
- **Where it sits:** a small text diagram of the request flow with this project's real names
  (from `flow`), the changed layers marked with ✏️. For example:
  ```
  Angular SPA → BFF (Web.Api) → Platform REST service ✏️ → BLL ✏️ → DAL ✏️ → Postgres ✏️
  ```
- **The stops**, numbered, each with its files' count.
- **How to ask about a line**, once: "Select lines in your editor and ask: the Claude Code
  extension (Cursor or VS Code) sends the selection with your message, and Alt+K inserts it as
  `@file#5-10`. Here you can also paste `path:line`."
- For the current branch only: uncommitted files, when there are any, as "in progress" (rule 3).

End with the prompt of "Stop".

## Stop

Head it "📍 **Stop <n> of <m>: <layer> - <short title>**". Then:
- **Files:** each as `path:line`, at the first changed line of the head version (from the `@@ +`
  hunk header), with what changed in one line.
- **What changed:** 3–6 sentences, from the outside in: what the code does now, then how.
- **Why:** each reason with its source (rule 4). Quote the developer's own reasoning when there
  is one.
- **Concepts met:** each concept of the stop's files (from `walkthrough_context`) by the
  developer's band:

  | Band or status | Say |
  | --- | --- |
  | `not-assessed`, `gap`, or `pathStatus` `locked` | A plain explanation in 1–2 sentences, tied to this code, no assumed knowledge |
  | `introduced` | One sentence on how this code uses it |
  | `familiar`, `proficient` | The name only |

  Explain only what this stop needs. When a concept's `pathStatus` is `locked`, add "(on your
  path in <stage>)".

End every stop, and the big picture, with:

> 💬 Ask about any line or part of this, or say **next**.

## Line questions

- **The selection or a mention** (`@file#5-10`, `path:line`, pasted code): read those lines with
  `Read`, and their change with `git diff <base> <head> -- <file>`. Answer what the lines do,
  why they are written this way, and what would break without them. Use `git log -L <a>,<b>:<file>`
  or `git show` only for "why was this here before".
- **Top-down:** start from the part of the request flow the lines serve, then the lines. Keep it
  to 3–8 sentences, and offer to go deeper.
- **Outside this change:** answer briefly, then come back: "Back to stop <n>: say next when
  ready."
- **"Teach me <concept>":** call `path_update` with `pin`, say it comes first in the next
  `/learning:learn`, and go on.

## End

1. **🔚 Summary:** a table of the stops: stop, files, concepts met.
2. **Pins:** list the concepts met with band `not-assessed`, `gap` or `introduced`, and ask:
   "📌 Pin any of these to learn next in `/learning:learn`? Name them, or say no." Pin each
   named concept with `path_update`.
3. **Feedback:** "> 🗳️ **Feedback** - How useful was this walkthrough: useful, OK or not useful? And
   is anything in it wrong?" Then `feedback_record` with `walkthrough: <what>` (for example the
   branch or `PR #32777`), the rating, `wrong`, and a note in their words.
4. Say that `/learning:map` shows their whole path.
