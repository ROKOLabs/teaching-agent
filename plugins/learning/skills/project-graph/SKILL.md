---
description: Draft, validate and write this repo's learning project graph (.learning/) together with the developer.
argument-hint: "[notes, for example 'area calc-engine' or 'accept the draft as is']"
disable-model-invocation: true
allowed-tools: mcp__plugin_learning_learning__project_graph_status mcp__plugin_learning_learning__project_scan mcp__plugin_learning_learning__graph_list_concepts mcp__plugin_learning_learning__graph_get_concept mcp__plugin_learning_learning__project_graph_validate Read Glob Grep
disallowed-tools: Write Edit NotebookEdit
---

# Project graph

The project graph tells the learning harness which backend concepts matter in this repo, so
frontend developers learn what their tasks touch. It covers the **whole** backend: one area file
per part of the repo, drafted from evidence in the code, corrected by the developer, and
validated later by backend developers in a PR, area by area.

Pass your working directory as `projectRoot` on every learning tool call.

Notes from the developer: $ARGUMENTS

## Steps

1. **Mode.** Call `project_graph_status`.
   - `exists: false`: create mode.
   - `exists: true` and the files parse: update mode. Read the current files; the draft starts
     from them. When the notes name areas ("area calc-engine"), update only those areas.
   - An error that says project concepts now live in `.learning/areas/`: convert mode. Read the
     old file and use its concepts as input; otherwise work as in create mode.

   Done when you know the mode.

2. **Stacks.** Call `project_scan`. A backend stack counts when the scan shows it: `dotnet` when
   `stacks.dotnet.projects` is above 0, `node` when `stacks.node.backendPackageJsons` lists a
   file. A frontend `package.json` (Angular, React) is the developer's own stack. Tell the
   developer which stacks you found and why, and use the stacks they confirm. Done when the
   stack list is agreed.

3. **Areas.** The first area is always `overview` (name "Overview"): how the backend fits
   together. It has no folders of its own; its scanner reads across the repo (see step 5). In
   update mode, add it when it is missing. Then, from the scan, propose the other areas: compose
   services, backend solution folders and the biggest backend folders, merged where they form one
   part of the system. Give each an id
   (kebab-case), a name, a one-line summary and its folders. Then build the **coverage
   checklist**: every compose service and every backend folder from the scan, each mapped to an
   area or marked "not project-specific" or "not backend" with a reason (tests, archive,
   frontend). Confirm the areas with the developer. Done when every entry of the checklist has a
   place.

4. **Candidates.** Call `graph_list_concepts` with the agreed `stacks`. Keep each concept's id
   and summary. Done when you have the list.

5. **Scan the areas.** Start one `learning:area-scanner` subagent per area, up to 10 at a time,
   in parallel and in the foreground (`run_in_background: false`), so their results come back in
   this turn and this skill's tool rules stay in force. Give each: the area's id, name, summary and folders; the stacks; the candidate
   list; in update mode the area's current file; and the developer's notes. For `overview`, give
   the solution and compose files, the hosts and entry points from the scan, and the other areas'
   summaries, and say "overview area" so the scanner follows its overview rules. When the scan counted
   fewer than 100 files and the notes don't ask for subagents, read the areas yourself by the
   scanner's steps instead. Done when every area has its area file and its list of used generic
   concepts.

6. **Merge.** Build the draft:
   - the root: `project`, `stacks`, `validated: { by: null, date: null }`, the `priorities` of
     the generic concepts (the highest priority any area gave: required, then useful, then
     optional), and the `areas` list;
   - one area file per area, as the scanners returned them, with every `buildsOn` id existing in
     the candidates or in an area.

   [reference.md](${CLAUDE_SKILL_DIR}/reference.md) has the format and the update rules, and
   [area-scanner.md](${CLAUDE_PLUGIN_ROOT}/agents/area-scanner.md) the rules for priorities and
   project concepts. Done when every area has a file and every used generic concept a priority.

7. **Review with the developer.** Show:
   - the coverage checklist;
   - per area, a short table of its project concepts (id, summary, priority);
   - the generic priorities with one evidence file each;
   - in update mode, what you added, removed or changed, per file.

   Apply the developer's corrections. When the notes say to accept the draft as is, take it as
   accepted. In update mode with nothing to change, keep the files as they are, so their
   validation stays, and go to step 10. Done when the developer accepts.

8. **Validate.** Call `project_graph_validate` with the draft as `files` (paths relative to
   `.learning/`: `project-graph.yaml` and `areas/<id>.yaml`); in update mode pass only the
   changed files, and the ids of dropped areas as `remove`. Fix every error and validate again.
   "Not validated yet" warnings are expected; a pointer warning means a path to fix. Done when
   `errors` is empty.

9. **Write.** Call `project_graph_write` with the same `files` and `remove`, and `replace: true`
   when files exist. It is the only way to write the graph; files you pass unchanged keep their
   validation.

10. **Enable.** Call `project_enable`, so the developer's learning tools work in this repo.

11. **Hand off.** Tell the developer:
    - the files written, and that each stays a draft until a backend developer validates it;
    - next steps: commit `.learning/` on a branch, open a PR, and ask backend developers to
      review the root and the areas they own, and fill in `validated` with their name and the
      date in each file they approve.

    Leave committing and pushing to the developer.
