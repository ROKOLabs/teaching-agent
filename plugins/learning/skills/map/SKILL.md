---
description: Write and open the developer's learning map, a local page with every stage of their learning path and every concept, to pick what to learn next.
disable-model-invocation: true
allowed-tools: mcp__plugin_learning_learning__path_map
disallowed-tools: Write Edit NotebookEdit
---

# Map

The learning map shows the developer's whole learning path on one local page: the 4 stages,
every concept with its band and status, and what each locked concept waits for. It stays on
their machine.

Pass your working directory as `projectRoot`.

## Steps

1. **Write it.** Call `path_map`. When learning is not enabled, tell the developer to run
   `/learning:onboard` first, and stop.
2. **Hand it over**, in a few lines:
   - the link (`url`), to open in a browser;
   - the current stage, and for each stage "<passed> of <total> key concepts" from `stages`;
   - how to pick: each concept has a "Copy teach me" button. Paste it after `/learning:learn`
     (for example `/learning:learn teach me Transactions (data.transactions.basics)`), or into a
     learning session that is running, and that concept comes next. "Copy skip" works the same
     way, and so does "move area <id> to <stage>";
   - the page is a snapshot: run `/learning:map` again after learning to refresh it.
