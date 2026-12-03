---
description: Ask which learning command fits what you want, or run it with no words to see what the learning plugin does and how to use it.
argument-hint: "[what you want, for example 'I just finished a ticket and want to understand it']"
disable-model-invocation: true
allowed-tools: mcp__plugin_learning_learning__project_graph_status mcp__plugin_learning_learning__onboarding_next mcp__plugin_learning_learning__handoffs_pending
disallowed-tools: Write Edit NotebookEdit
---

# Ask

The learning plugin teaches a learner on the backend track through their own work, on their own
machine. This command is its front door: it shows what the plugin does, or points to the one
command that fits what the learner wants.

Session id: `${CLAUDE_SESSION_ID}`. Pass your working directory as `projectRoot` on every
learning tool call.

What the learner wants: $ARGUMENTS

## Steps

1. **Where they stand.** Call `project_graph_status`. When the graph exists, call
   `onboarding_next` (no `focusAreas`) and `handoffs_pending` (with the session id). An error
   that learning is not enabled is a state, not a failure. Never call `project_enable`. Done
   when you know: project graph or not, learning enabled or not, onboarding progress, and the
   lessons and work sessions waiting.
2. **No words given: the short tour.** Reply in exactly this shape, in plain, simple words,
   with no other sections:

   ````
   👋 **<One sentence: what the plugin does for them.>**

   <The "How it works" table below, as is.>

   🔒 **Your data:** <where it lives, as a path in backticks>. It never leaves your machine.

   📍 **Where you are**
   - <one short line per fact of their state, 1–3 lines: the project graph, onboarding progress
     ("9 of 37 required concepts checked, part 3 of 10 next"), lessons and work sessions waiting>

   👉 **Next step:** `<command>`: <why, in one sentence from their state: the first row of
   "Next step" that matches>.
   ````

3. **Words given: a recommendation.** Match them to "What you want" below. Name one command
   (two when one must come first), say why in 1–2 sentences, what will happen and how long it
   takes. When the wish is a planned feature, say so plainly and give the closest thing that
   works today. Done when the learner knows what to run.

## How it works

| When | Command | What it does |
| --- | --- | --- |
| 🗺️ Once per project | `/learning:project-graph` | Maps the repo's backend in `.learning/`; area experts validate it |
| 🚀 Once, in parts | `/learning:onboard` | Short parts that check what you already know (~10 min each) |
| ✍️ While you work | capture (automatic) | Notes learning moments and explains agreed decisions; may offer a 2-minute check |
| 📚 When you have time | `/learning:learn` | Lessons along your path: how the backend is organized, then your own recent work (~15 min) |
| 🧭 Any time | `/learning:map` | Your whole path on one local page; pick what's next |
| 🔍 After a change | `/learning:walkthrough` | A branch or PR explained top-down, with your reasons; ask about any line |

## Next step

| Their state | Next step |
| --- | --- |
| No project graph | `/learning:project-graph`, in the repo's main checkout |
| Graph, learning not enabled | `/learning:onboard`: its first run enables learning for this project |
| Required onboarding parts not done | `/learning:onboard` for the next part, or keep working: capture runs anyway |
| Lessons or work sessions waiting | `/learning:learn` |
| Nothing waiting | Keep working; lessons appear after work sessions |

## What you want

| The learner wants… | Recommend |
| --- | --- |
| To start in a new project | `/learning:project-graph` when the repo has no `.learning`, then `/learning:onboard` |
| To know where they stand, or "I'm new here" | `/learning:onboard` |
| To understand a ticket they finished, or what the agent and they did | `/learning:learn`: its lessons come from their work sessions, oldest first |
| To learn while working | Nothing to run: capture works in enabled projects. Answer "Quick check" when it offers one. |
| Fewer interruptions | Answer "Later, in a learning session" to an offer; it comes back in 3 days. `ROKO_LEARNING_CAPTURE_REMINDER=off` turns the capture reminder off. |
| The message box pre-fills answers | That is Claude Code's prompt suggestion. Turn it off: Settings → Claude Code (desktop app), `/config` (CLI), or `promptSuggestionEnabled` set to `false` in `~/.claude/settings.json` (Cursor or VS Code extension). |
| To stop a learning session | Say stop. The next `/learning:learn` resumes at the next lesson. |
| To see or delete their data | The files in `~/.roko-learning/projects/<project>/` are plain JSON lines; deleting a line takes effect at once. |
| To see their path or their progress | `/learning:map`: every stage and concept, with what each one waits for |
| To learn a specific concept now | `/learning:learn teach me <name> (<id>)`; the id is on the map |
| To skip a concept, or change the order of the path | In `/learning:learn`: "skip <id>", or "move area <id> to <stage>" |
| To set how an area is taught (the team's terms, what to stress or keep brief, conventions) | `/learning:project-graph preferences <area id>`, or `preferences project`, run by someone with expertise in the area; anyone else's run only proposes |
| A walkthrough of their branch, a colleague's branch, a merged PR or an area's history | `/learning:walkthrough` (nothing for the current branch, a branch name, `PR #N`, or `area <id>`): top-down, with the reasons from their work sessions; they ask about any line, best from the Claude Code extension in Cursor or VS Code |

## Rules

- Their data stays on their machine. Nothing here is a test of performance, and no score is
  shared unless they share it.
- Keep it short and plain: the learner wants to get going, not read a manual.
