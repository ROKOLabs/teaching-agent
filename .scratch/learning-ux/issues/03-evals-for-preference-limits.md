# 03 — Evals for the preference limits

**What to build:** M11 caps each list of an area's teaching preferences (15 items, 200 characters
per item by default; a project can raise them). Whether these limits are right depends on the
project. Build an eval that compares lessons, walkthroughs and capture explanations with the
lists cut at the limit against the full lists, so we can tell when a limit makes the agent's
output worse. Then let the agent propose new limits for a project from the eval results and
from `limits.jsonl` (how often each list is cut), and show the proposal to the area's expert.

**Blocked by:** M11 (area preferences).

**Status:** needs-triage

- [ ] An eval set with at least one project whose preference lists exceed the defaults.
- [ ] A report: output quality with cut vs full lists, per reader.
- [ ] The agent proposes a `limits` change in `.learning/preferences/project.yaml` only through `/learning:project-graph`, for an expert to accept.
