// PreToolUse hook that allows the learning tools that only read, or write only to the data home
// (~/.roko-learning). A skill's allowed-tools end after the developer's first reply, and
// onboarding takes many replies, so without this every evidence_record call would ask.
// project_graph_write (writes into the repo) and project_enable (opts the project in) keep asking.
// Deny and ask rules in the developer's own settings still apply over this allow.

export const TOOL_PREFIX = 'mcp__plugin_learning_learning__';

export const ALLOWED_TOOLS: readonly string[] = [
  'ping',
  'graph_list_concepts',
  'graph_get_concept',
  'project_graph_status',
  'project_graph_validate',
  'project_scan',
  'profile_progress',
  'profile_add_discovered',
  'evidence_record',
  'onboarding_next',
  'work_concepts',
  'moments_record',
  'offer_decline',
  'handoffs_pending',
  'session_digest',
  'handoffs_save',
  'handoffs_mark_done',
  'feedback_record',
  'path_update',
  'path_map',
  'walkthrough_context',
];

export const ALLOW_REASON = 'A learning tool that only reads, or writes only to the local data home.';

export interface AllowOutput {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse';
    permissionDecision: 'allow';
    permissionDecisionReason: string;
  };
}

/** The allow output for a hook input, or null to leave the decision to Claude Code. Never throws. */
export function allowTools(input: unknown): AllowOutput | null {
  if (typeof input !== 'object' || input === null) return null;
  const tool = (input as { tool_name?: unknown }).tool_name;
  if (typeof tool !== 'string' || !tool.startsWith(TOOL_PREFIX)) return null;
  if (!ALLOWED_TOOLS.includes(tool.slice(TOOL_PREFIX.length))) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: ALLOW_REASON,
    },
  };
}
