---
description: Draft, validate and write this repo's learning project graph (.learning/project-graph.yaml) together with the developer.
argument-hint: "[notes, for example focus areas or 'accept the draft as is']"
disable-model-invocation: true
allowed-tools: mcp__plugin_learning_learning__project_graph_status mcp__plugin_learning_learning__project_scan mcp__plugin_learning_learning__graph_list_concepts mcp__plugin_learning_learning__graph_get_concept mcp__plugin_learning_learning__project_graph_validate Read Glob Grep
disallowed-tools: Write Edit NotebookEdit
---

# Project graph

The project graph tells the learning harness which backend concepts matter in this repo, so
frontend developers learn what their tasks touch. You draft it from evidence in the code, the
developer corrects it, and a backend developer validates it later in a PR.

Pass your working directory as `projectRoot` on every learning tool call.

Notes from the developer: $ARGUMENTS

## Steps

1. **Mode.** Call `project_graph_status`. With `exists: false` you are in create mode. With
   `exists: true` you are in update mode: read the current file, and your draft starts from it.
   Done when you know the mode.

2. **Stacks.** Call `project_scan`. A backend stack counts when the scan shows it:
   `dotnet` when `stacks.dotnet.projects` is above 0, and `node` when
   `stacks.node.backendPackageJsons` lists a file. A frontend `package.json` (Angular, React)
   is the developer's own stack, not a backend stack. Tell the developer which stacks you found
   and why, and use the stacks they confirm. Done when the stack list is agreed.

3. **Candidates.** Call `graph_list_concepts` with those `stacks`. Every concept it returns is
   a candidate. Done when you have the full list.

4. **Evidence.** Read the files the scan points to: entry points (`Program.cs`, `Startup.cs`,
   the main server file), data access code, message consumers and workers, compose files, and
   ADRs. Use the package counts as leads: `Npgsql`, `Dapper` or `EntityFrameworkCore` point to
   data access, `MongoDB.Driver` to document data, a queue client to messaging. Read about 15
   files; follow a lead with `Grep` rather than reading folders whole. Done when every
   candidate concept is either **used**, with one file as evidence, or **not seen**.

5. **Draft.** Read [reference.md](${CLAUDE_SKILL_DIR}/reference.md), then write the draft YAML
   by its rules: 8–12 `required` concepts, the other used concepts as `useful`, and up to 6
   project concepts whose pointers are files you read. Done when every used concept has a
   priority and every pointer is a path you opened.

6. **Review with the developer.** Show the draft as two short tables: priorities (concept,
   priority, evidence file) and project concepts (id, summary, pointers). In update mode, list
   what you added, removed or changed. Apply the developer's corrections. When the notes above
   say to accept the draft as is, take it as accepted. Done when the developer accepts.
   In update mode with nothing to change, keep the file as it is, so its validation stays: tell
   the developer the graph is current and go to step 9.

7. **Validate.** Call `project_graph_validate` with the YAML as `content`. Fix every error and
   validate again. The "not validated yet" warning is expected; a pointer warning means a path
   to fix. Done when `errors` is empty.

8. **Write.** Call `project_graph_write` with the YAML, and `replace: true` in update mode. It is
   the only way to write the file.

9. **Enable.** Call `project_enable`, so the developer's learning tools work in this repo.

10. **Hand off.** Tell the developer:
    - the file path, and that the graph is a draft until a backend developer validates it;
    - next steps: commit `.learning/project-graph.yaml` on a branch, open a PR, and ask a backend
      developer to review it and fill in `validated` with their name and the date.

    Leave committing and pushing to the developer.
