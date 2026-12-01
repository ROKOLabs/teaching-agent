// Which work sessions belong to a change (docs/design.md §5, walkthrough_context). Pure: the tool
// gives the moments' and handoffs' work items, and a way to read the transcript's branches.

/** Ticket keys such as RV-25625 in a branch name or a work item. */
export function ticketKeys(text: string): string[] {
  return [...new Set(text.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? [])];
}

/** True when a session's git branch is the change's branch, or a sub-branch named <branch>-<suffix>. */
export function branchMatches(gitBranch: string, branch: string): boolean {
  return gitBranch === branch || gitBranch.startsWith(`${branch}-`);
}

export type SessionMatch = 'branch' | 'workItem';

/**
 * How a session belongs to the change, or null. A work item is stronger evidence than the branch:
 * a checkout stays on a branch while the developer does other work in it. So when the branch has
 * a ticket key and the session has work items, only a work item with that key matches. The
 * transcript's branches decide only for a session without work items, or a branch without a
 * ticket key; they are read only then.
 */
export function matchSession(input: {
  branch: string;
  workItems: readonly string[];
  sessionBranches: () => readonly string[];
}): SessionMatch | null {
  const keys = ticketKeys(input.branch);
  if (keys.length > 0 && input.workItems.length > 0) {
    return input.workItems.some((w) => ticketKeys(w).some((k) => keys.includes(k))) ? 'workItem' : null;
  }
  return input.sessionBranches().some((b) => branchMatches(b, input.branch)) ? 'branch' : null;
}
