---
description: Walk through a change top-down, from where it sits in the project's flow to the lines, with the reasoning from the developer's own work sessions. Works on their branch, a colleague's branch, a merged PR or an area's history. They can ask about any line.
argument-hint: "[nothing for this branch, a branch name, 'PR #412', a commit, or 'area <id>']"
disable-model-invocation: true
allowed-tools: mcp__plugin_learning_learning__walkthrough_context mcp__plugin_learning_learning__session_digest mcp__plugin_learning_learning__graph_get_concept mcp__plugin_learning_learning__path_update mcp__plugin_learning_learning__feedback_record Read Glob Grep Bash(git diff *) Bash(git log *) Bash(git show *) Bash(git merge-base *) Bash(git rev-parse *) Bash(git status *) Bash(git for-each-ref *) Bash(git symbolic-ref *) PowerShell(git diff *) PowerShell(git log *) PowerShell(git show *) PowerShell(git merge-base *) PowerShell(git rev-parse *) PowerShell(git status *) PowerShell(git for-each-ref *) PowerShell(git symbolic-ref *)
disallowed-tools: Write Edit NotebookEdit
---

# Walkthrough

A walkthrough explains one change top-down: first the **big picture** (what the change does and
where it sits in the project's flow, as the project graph describes it), then **stops** along
that flow, from where the work enters to where its effect ends up, each with what changed and
why. The
developer views the diff in their own editor and asks about any line. It is a lesson, not a
review: no checks and no grades. Nothing leaves their machine.

Session id: `${CLAUDE_SESSION_ID}`. Pass your working directory as `projectRoot` on every
learning tool call, and the session id as `sessionId` to `walkthrough_context`.

What to walk through: $ARGUMENTS

## Rules

1. **Stop means stop.** When the developer says stop, end at once with step 6.
2. **Read only.** Run only the git commands in `allowed-tools`, one per call, from your working
   directory: no `cd`, `;`, `&&`, `||` or pipes, so the pre-approved rules match and nothing asks. The one exception is
   `git fetch origin <branch>`, for a colleague's branch that has no local ref: say why in one
   line, then call it. Never check out, switch, reset or delete anything.
3. **Committed code only.** Explain committed changes. In a walkthrough of the current branch,
   list uncommitted files once as "in progress", and don't explain them: they are not stable
   yet. Any other walkthrough leaves the checkout's uncommitted files out.
4. **Every why has a source.** Mark each reason: "🧠 from your session on <date>" (moments,
   lessons, a session digest) or "📝 read from the code" (your reading of the diff). When
   neither tells why, say so; never invent the developer's reasons.
5. **Questions in text.** End the big picture and each stop with the prompt in
   [reference.md](${CLAUDE_SKILL_DIR}/reference.md), "Stop", and wait.
6. **The team's preferences.** When `walkthrough_context` returns `preferences`, follow its
   `rule` in the big picture, the stops and your answers.

## Steps

1. **The change.** Resolve what to walk through by "Resolving the change" in reference.md.
   Done when you have the base and head commits, the branch (or none), and the changed files
   from `git diff --name-only <base> <head>`.
2. **Context.** Call `walkthrough_context` with the changed files (up to 300; when there are more,
   pass source files first and leave out generated files, lock files and assets), the branch, and
   the session id.
   - A warning that this checkout has no project graph: tell the developer to run the
     walkthrough in the checkout that has `.learning`, and stop.
   - Done when you have the mapped files, `unmapped`, the flow (`overview`, `flow`, `areas`) and
     the sessions.
3. **Plan the stops** by "Stops" in reference.md, then read each stop's diff
   (`git diff <base> <head> -- <files>`). Done when every changed file that "Stops" gives a stop
   belongs to one stop.
4. **The big picture**, by "Big picture" in reference.md. Then the stops, one message each, by
   "Stop". After each message, wait. Answer the developer's questions by "Line questions";
   "next" goes to the next stop. Done when every stop is shown, or the developer stopped.
5. **Why from the transcript.** When a stop has no moment or lesson that explains it, and a
   session's `editedFiles` include its files: page that session with `session_digest`
   (`from: start`) until you find the decision, or the session ends. Use what the developer
   said and agreed to, marked 🧠. Do this before you show the stop.
6. **End**, by "End" in reference.md.
