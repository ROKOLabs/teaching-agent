// Which work sessions belong to a change (docs/design.md §5, walkthrough_context). Pure: the tool
// reads the transcripts' branches, the moments and the handoffs first.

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
 * How a session belongs to the change: its transcript was on the branch, or one of its work items
 * names a ticket key of the branch. Null when neither.
 */
export function matchSession(input: {
  branch: string;
  sessionBranches: readonly string[];
  workItems: readonly string[];
}): SessionMatch | null {
  if (input.sessionBranches.some((b) => branchMatches(b, input.branch))) return 'branch';
  const keys = ticketKeys(input.branch);
  if (keys.length > 0 && input.workItems.some((w) => ticketKeys(w).some((k) => keys.includes(k)))) return 'workItem';
  return null;
}
