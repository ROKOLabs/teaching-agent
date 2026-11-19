// PreToolUse guard for CLAUDE.md constraint 3: files under a project's .learning/ folder are
// written only by the project_graph_write tool, which validates the whole graph first. The
// guard denies the agent's file tools on those paths in every permission mode, also after a
// skill's own tool rules have ended. Bash writes are not covered: a Bash command is a string.

/** File tools and the input field that holds their path. */
const PATH_FIELDS: Record<string, string> = {
  Write: 'file_path',
  Edit: 'file_path',
  MultiEdit: 'file_path',
  NotebookEdit: 'notebook_path',
};

export const GRAPH_DIR = '.learning';

export const DENY_REASON =
  'Files under .learning/ are the project graph. Write them only with the project_graph_write tool, ' +
  'which validates the whole graph first. To fill in `validated` after a review, the developer edits ' +
  'the file in their editor.';

export interface PreToolUseOutput {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse';
    permissionDecision: 'deny';
    permissionDecisionReason: string;
  };
}

/** True when a path has a `.learning` folder in it. Accepts both separators. */
export function isGraphPath(filePath: string): boolean {
  const parts = filePath.split(/[\\/]+/);
  return parts.slice(0, -1).includes(GRAPH_DIR);
}

/** The deny output for a hook input, or null to let the call through. Never throws. */
export function guardGraph(input: unknown): PreToolUseOutput | null {
  if (typeof input !== 'object' || input === null) return null;
  const { tool_name: tool, tool_input: toolInput } = input as { tool_name?: unknown; tool_input?: unknown };
  if (typeof tool !== 'string' || typeof toolInput !== 'object' || toolInput === null) return null;
  const field = PATH_FIELDS[tool];
  if (!field) return null;
  const filePath = (toolInput as Record<string, unknown>)[field];
  if (typeof filePath !== 'string' || !isGraphPath(filePath)) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: DENY_REASON,
    },
  };
}
