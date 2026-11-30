// A bounded digest of one work session's transcript (docs/design.md §5, "Learning session
// tools"). Claude Code transcripts are JSON lines in an undocumented format, up to tens of MB, so
// this reads only `type`, `message.content`, `isSidechain`, `isMeta`, `isCompactSummary` and
// `timestamp`, and keeps what a lesson needs: the developer's messages, the agent's text cut
// short, question-panel answers, learning tool calls, delegated work and the edited files.

export type DigestKind = 'developer' | 'agent' | 'panel' | 'learning' | 'delegated' | 'command' | 'compacted';

export interface DigestItem {
  at: string;
  kind: DigestKind;
  text: string;
}

export interface DigestOptions {
  /** Leave out everything at or before this time: the watermark of a resumed session. */
  since?: string | null;
  /** The checkout the paths are relative to. Worktree prefixes are stripped before this. */
  repoRoot?: string | null;
  ignoreCase?: boolean;
  userChars: number;
  assistantChars: number;
}

export interface Digest {
  items: DigestItem[];
  /** Repo-relative, in order of first edit. Paths outside the repo are left out. */
  editedFiles: string[];
  /** Lines that were not JSON. */
  skippedLines: number;
}

const LEARNING_TOOL = /^mcp__plugin_learning_learning__(.+)$/;
const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const NOISE = /^<(task-notification|local-command|system-reminder|bash-|user-memory)/;

const cut = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (typeof part !== 'object' || part === null) return '';
      const p = part as { type?: unknown; text?: unknown };
      if (p.type === 'text' && typeof p.text === 'string') return p.text;
      if (p.type === 'image') return '[image]';
      return '';
    })
    .filter((t) => t !== '')
    .join('\n');
};

const toSlashes = (p: string) => p.replace(/\\/g, '/');

/** A repo-relative path, or null for a path outside the repo. */
export function repoRelative(file: string, repoRoot: string | null | undefined, ignoreCase: boolean): string | null {
  const f = toSlashes(file);
  const worktree = /\/\.claude\/worktrees\/[^/]+\/(.+)$/.exec(f);
  if (worktree?.[1]) return worktree[1];
  if (!repoRoot) return null;
  const root = toSlashes(repoRoot).replace(/\/+$/, '');
  const same = (a: string, b: string) => (ignoreCase ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (f.length > root.length && f[root.length] === '/' && same(f.slice(0, root.length), root)) {
    return f.slice(root.length + 1);
  }
  return null;
}

/** The digest of a transcript's text. Lines that don't parse are counted, never thrown. */
export function digestTranscript(transcript: string, options: DigestOptions): Digest {
  const items: DigestItem[] = [];
  const edited = new Set<string>();
  const panels = new Set<string>();
  let skippedLines = 0;
  const after = (at: string) => !options.since || at > options.since;
  const ignoreCase = options.ignoreCase ?? false;

  for (const line of transcript.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    let entry: Record<string, unknown>;
    try {
      const parsed = JSON.parse(line) as unknown;
      if (typeof parsed !== 'object' || parsed === null) {
        skippedLines++;
        continue;
      }
      entry = parsed as Record<string, unknown>;
    } catch {
      skippedLines++;
      continue;
    }
    if (entry.isSidechain === true || (entry.type !== 'user' && entry.type !== 'assistant')) continue;
    const at = typeof entry.timestamp === 'string' ? entry.timestamp : '';
    if (!after(at)) continue;
    const content = (entry.message as { content?: unknown } | undefined)?.content;

    if (entry.type === 'user') {
      if (entry.isCompactSummary === true) {
        items.push({ at, kind: 'compacted', text: '[the conversation was compacted here]' });
        continue;
      }
      if (Array.isArray(content)) {
        for (const part of content as { type?: unknown; tool_use_id?: unknown; content?: unknown }[]) {
          if (part?.type === 'tool_result' && typeof part.tool_use_id === 'string' && panels.has(part.tool_use_id)) {
            items.push({ at, kind: 'panel', text: cut(textOf(part.content), 1500) });
          }
        }
      }
      if (entry.isMeta === true) continue;
      const text = textOf(content).trim();
      if (text === '' || NOISE.test(text)) continue;
      const command = /<command-name>([^<]+)<\/command-name>/.exec(text);
      if (command?.[1]) items.push({ at, kind: 'command', text: command[1].trim() });
      else if (!text.startsWith('<command-')) items.push({ at, kind: 'developer', text: cut(text, options.userChars) });
      continue;
    }

    if (!Array.isArray(content)) continue;
    for (const part of content as { type?: unknown; text?: unknown; name?: unknown; id?: unknown; input?: unknown }[]) {
      if (part?.type === 'text' && typeof part.text === 'string' && part.text.trim() !== '') {
        items.push({ at, kind: 'agent', text: cut(part.text, options.assistantChars) });
      }
      if (part?.type !== 'tool_use' || typeof part.name !== 'string') continue;
      const input = (typeof part.input === 'object' && part.input !== null ? part.input : {}) as Record<
        string,
        unknown
      >;
      if (part.name === 'AskUserQuestion' && typeof part.id === 'string') panels.add(part.id);
      const learning = LEARNING_TOOL.exec(part.name);
      if (learning && learning[1] !== 'moments_record') {
        const { projectRoot: _root, sessionId: _session, ...rest } = input;
        items.push({ at, kind: 'learning', text: cut(`${learning[1]} ${JSON.stringify(rest)}`, 400) });
      }
      if (part.name === 'Agent' || part.name === 'Task') {
        const what = typeof input.description === 'string' ? input.description : '';
        items.push({ at, kind: 'delegated', text: cut(what, 200) });
      }
      if (EDIT_TOOLS.has(part.name)) {
        const file = input.file_path ?? input.notebook_path;
        const relative = typeof file === 'string' ? repoRelative(file, options.repoRoot, ignoreCase) : null;
        if (relative) edited.add(relative);
      }
    }
  }
  return { items, editedFiles: [...edited], skippedLines };
}

const render = (item: DigestItem) => `[${item.at.slice(0, 16).replace('T', ' ')}] ${item.kind}: ${item.text}`;

/** One page of rendered items from `cursor`, at most `pageChars` long (always at least one item). */
export function digestPage(
  items: readonly DigestItem[],
  cursor: number,
  pageChars: number,
): { page: string; nextCursor: number | null } {
  const lines: string[] = [];
  let size = 0;
  let i = Math.max(0, cursor);
  for (; i < items.length; i++) {
    const line = render(items[i] as DigestItem);
    if (lines.length > 0 && size + line.length + 1 > pageChars) break;
    lines.push(line);
    size += line.length + 1;
  }
  return { page: lines.join('\n'), nextCursor: i < items.length ? i : null };
}
