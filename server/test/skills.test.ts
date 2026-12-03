// The skills' frontmatter must name tools the server really has, and must leave the tools that
// write for the developer to approve.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { connect } from './helpers';

const skillsDir = path.resolve(import.meta.dirname, '../../plugins/learning/skills');
const PREFIX = 'mcp__plugin_learning_learning__';

function frontmatter(skill: string): Record<string, string> {
  const text = fs.readFileSync(path.join(skillsDir, skill, 'SKILL.md'), 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match?.[1]) throw new Error(`${skill}: no frontmatter`);
  return YAML.parse(match[1]);
}

describe('area-scanner agent', () => {
  it('can only read', () => {
    const text = fs.readFileSync(path.resolve(skillsDir, '../agents/area-scanner.md'), 'utf8');
    const fm = YAML.parse(/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '');
    expect(fm.name).toBe('area-scanner');
    expect(String(fm.tools).split(/,\s*/)).toEqual(['Read', 'Glob', 'Grep']);
  });
});

describe('session-consolidator agent', () => {
  const text = fs.readFileSync(path.resolve(skillsDir, '../agents/session-consolidator.md'), 'utf8');
  const fm = YAML.parse(/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '');
  const tools = String(fm.tools).split(/,\s*/);

  it('uses only learning tools that exist and that the allow-tools hook allows, so it never waits on a prompt', async () => {
    const { ALLOWED_TOOLS } = await import('../src/hooks/allow-tools');
    expect(fm.name).toBe('session-consolidator');
    expect(fm.model).toBe('sonnet');
    const conn = await connect('legacy');
    try {
      const names = (await conn.client.listTools()).tools.map((t) => t.name);
      for (const tool of tools) {
        expect(tool.startsWith(PREFIX), tool).toBe(true);
        const name = tool.slice(PREFIX.length);
        expect(names, tool).toContain(name);
        expect(ALLOWED_TOOLS, tool).toContain(name);
      }
    } finally {
      await conn.close();
    }
    expect(tools.map((t) => t.slice(PREFIX.length))).toContain('handoffs_save');
    expect(text).not.toMatch(/project_enable|project_graph_write/);
  });
});

describe('capture skill', () => {
  const fm = frontmatter('capture');
  const text = ['SKILL.md', 'reference.md']
    .map((f) => fs.readFileSync(path.join(skillsDir, 'capture', f), 'utf8'))
    .join('\n');
  const USED = [
    'work_concepts',
    'moments_record',
    'offer_decline',
    'evidence_record',
    'graph_get_concept',
    'profile_add_discovered',
  ];

  it('runs on its own during work, and leaves every work tool to the work', () => {
    expect(fm['disable-model-invocation']).toBeUndefined();
    expect(fm['user-invocable']).toBe(false);
    expect(fm['allowed-tools']).toBeUndefined();
    expect(fm['disallowed-tools']).toBeUndefined();
    expect(`${fm.description} ${fm.when_to_use}`.length).toBeLessThan(500);
  });

  it('names learning tools that exist', async () => {
    const conn = await connect('legacy');
    try {
      const names = (await conn.client.listTools()).tools.map((t) => t.name);
      for (const tool of USED) {
        expect(names, tool).toContain(tool);
        expect(text, tool).toContain(`\`${tool}\``);
      }
    } finally {
      await conn.close();
    }
  });

  it('asks every learning question in the question panel, with a text fallback', () => {
    const skill = fs.readFileSync(path.join(skillsDir, 'capture', 'SKILL.md'), 'utf8');
    expect(skill).toMatch(/Ask in \*\*one\*\* `AskUserQuestion` call/);
    expect(skill).toMatch(/Ask every learning question with `AskUserQuestion`/);
    expect(text).toMatch(
      /\| `Learning` \| "Quick check \(about 2 min\)", "I know this", "Later, in a learning session" \|/,
    );
    expect(text).toMatch(/\| `Check` \|/);
    expect(text).toMatch(/\| "How sure are you\?" \| `Confidence` \| "Low", "Medium", "High" \|/);
    expect(text).toMatch(/Where `AskUserQuestion` is not available/);
    expect(text).not.toMatch(/not now/i);
  });

  it('asks a check at a pause, never next to a decision, and never reminds', () => {
    const skill = fs.readFileSync(path.join(skillsDir, 'capture', 'SKILL.md'), 'utf8');
    expect(skill).toMatch(/never in a turn that asks the learner for a decision/);
    expect(skill).toMatch(/never\s+remind/);
    expect(skill).not.toMatch(/most basic/);
  });

  it('never asks for project_enable or project_graph_write', () => {
    expect(text).not.toContain('project_graph_write');
    const lines = text.split('\n').filter((l) => l.includes('project_enable'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/Never call `project_enable`/);
  });
});

describe('learn skill', () => {
  const text = ['SKILL.md', 'reference.md']
    .map((f) => fs.readFileSync(path.join(skillsDir, 'learn', f), 'utf8'))
    .join('\n');
  const USED = [
    'handoffs_pending',
    'graph_get_concept',
    'evidence_record',
    'feedback_record',
    'handoffs_mark_done',
    'path_update',
  ];

  it('names learning tools that exist, and starts the consolidator agent', async () => {
    const conn = await connect('legacy');
    try {
      const names = (await conn.client.listTools()).tools.map((t) => t.name);
      for (const tool of USED) {
        expect(names, tool).toContain(tool);
        expect(text, tool).toContain(`\`${tool}\``);
      }
    } finally {
      await conn.close();
    }
    expect(text).toContain('`learning:session-consolidator`');
    expect(text).toMatch(/context: learning_session/);
    expect(text).not.toMatch(/context: (work|onboarding)/);
  });

  it('asks in plain text with emoji markers, never in the panel, and stops on request', () => {
    expect(text).not.toMatch(/AskUserQuestion|panel/);
    expect(text).toContain('> ❓ **Check** - **<concept name>**: <the question>');
    expect(text).toContain('How sure are you: low, medium or high?');
    expect(text).toContain('> 🗳️ **Feedback** - How useful was this lesson: useful, OK or not useful?');
    expect(text).toContain("> ⏸️ That's about 15 minutes. Continue, or stop here?");
    expect(text).toContain('**Stop means stop.**');
  });
});

describe('prompt suggestion tip', () => {
  it.each(['learn', 'onboard', 'ask'])('%s tells how to turn prompt suggestions off', (skill) => {
    const text = fs.readFileSync(path.join(skillsDir, skill, 'SKILL.md'), 'utf8');
    expect(text).toContain('prompt suggestion');
    expect(text).toContain('promptSuggestionEnabled');
    expect(text).toContain('`/config`');
  });
});

describe('ask skill', () => {
  const text = fs.readFileSync(path.join(skillsDir, 'ask', 'SKILL.md'), 'utf8');

  it('names only commands that exist, and never enables a project', () => {
    const commands = [...new Set([...text.matchAll(/\/learning:([a-z-]+)/g)].map((m) => m[1] as string))];
    expect(commands.sort()).toEqual(['learn', 'map', 'onboard', 'project-graph', 'walkthrough']);
    for (const c of commands) expect(fs.existsSync(path.join(skillsDir, c, 'SKILL.md')), c).toBe(true);
    expect(text).toContain('Never call `project_enable`');
    expect(text).not.toContain('project_graph_write');
  });

  it('gives a short tour without words, and a recommendation with them', () => {
    expect(text).toContain('What the learner wants: $ARGUMENTS');
    expect(text).toContain('**No words given: the short tour.**');
    expect(text).toContain('**Words given: a recommendation.**');
  });

  it('shows the commands as a table, and the state as its own section', () => {
    expect(text).toContain('| When | Command | What it does |');
    expect(text).toContain('📍 **Where you are**');
    expect(text).toContain('👉 **Next step:**');
  });
});

describe('capture stays out of the skills that record their own evidence', () => {
  it('names onboard, learn, project-graph and walkthrough in the capture skill', () => {
    const capture = fs.readFileSync(path.join(skillsDir, 'capture', 'SKILL.md'), 'utf8');
    expect(capture.replace(/\s+/g, ' ')).toMatch(
      /While `learning:onboard`, `learning:learn`, `learning:project-graph` or `learning:walkthrough` runs, .* skip capture until it ends/,
    );
  });
});

describe('learn skill on the path', () => {
  const text = ['SKILL.md', 'reference.md']
    .map((f) => fs.readFileSync(path.join(skillsDir, 'learn', f), 'utf8'))
    .join('\n');

  it("teaches the map first, never a waiting lesson, and takes the learner's picks", () => {
    expect(text).toContain('**Map first.**');
    expect(text.replace(/\s+/g, ' ')).toContain('never a lesson from work that `handoffs_pending` marks `open: false`');
    expect(text).toContain('## Path lesson');
    const flat = text.replace(/\s+/g, ' ');
    expect(flat).toContain('Skip this step, background consolidation included, while `path.current` is `orientation`');
    expect(flat).toContain('After 2 consolidations in a row that give no open lesson, stop consolidating');
    expect(text).toMatch(/"teach me X" → `path_update` pin/);
  });
});

describe('map skill', () => {
  it('writes the map with path_map only', () => {
    const fm = frontmatter('map');
    expect(fm['allowed-tools']).toBe(`${PREFIX}path_map`);
  });
});

describe('walkthrough skill', () => {
  const fm = frontmatter('walkthrough');
  const allowed = String(fm['allowed-tools']).match(/(?:Bash|PowerShell)\([^)]*\)|\S+/g) ?? [];
  const text = ['SKILL.md', 'reference.md']
    .map((f) => fs.readFileSync(path.join(skillsDir, 'walkthrough', f), 'utf8'))
    .join('\n');

  it('pre-approves only read-only git commands, never fetch or branch', () => {
    const READ_ONLY = ['diff', 'log', 'show', 'merge-base', 'rev-parse', 'status', 'for-each-ref', 'symbolic-ref'];
    for (const shell of ['Bash', 'PowerShell']) {
      const git = allowed.filter((t) => t.startsWith(`${shell}(`));
      const commands = git.map((t) => new RegExp(`^${shell}\\(git ([a-z-]+) \\*\\)$`).exec(t)?.[1]);
      expect(commands.sort(), shell).toEqual([...READ_ONLY].sort());
    }
    const other = allowed.filter((t) => !/^(Bash|PowerShell)\(/.test(t) && !t.startsWith(PREFIX));
    expect(other).toEqual(['Read', 'Glob', 'Grep']);
  });

  it('names the learning tools it uses, and marks every reason with its source', () => {
    for (const tool of ['walkthrough_context', 'session_digest', 'path_update', 'feedback_record']) {
      expect(text, tool).toContain(`\`${tool}\``);
    }
    expect(text).toContain('from: start');
    expect(text).toContain('🧠 from your session on <date>');
    expect(text).toContain('📝 read from the code');
    expect(text).toContain('**Committed code only.**');
    expect(text).toContain('walkthrough: <what>');
    expect(text).not.toMatch(/evidence_record|AskUserQuestion/);
  });
});

describe('project-graph overview area', () => {
  it('drafts the overview area first, with its own scanner rules', () => {
    const skill = fs.readFileSync(path.join(skillsDir, 'project-graph', 'SKILL.md'), 'utf8');
    const scanner = fs.readFileSync(path.resolve(skillsDir, '../agents/area-scanner.md'), 'utf8');
    expect(skill).toMatch(/The first area is always `overview`/);
    expect(scanner).toContain('## Overview area');
  });
});

describe.each(['project-graph', 'onboard', 'learn', 'ask', 'map', 'walkthrough'])('%s skill', (skill) => {
  const fm = frontmatter(skill);

  it('is a command skill that cannot write files itself', () => {
    expect(fm['disable-model-invocation']).toBe(true);
    expect(fm['disallowed-tools']?.split(/\s+/)).toEqual(expect.arrayContaining(['Write', 'Edit', 'NotebookEdit']));
  });

  it('pre-approves only learning tools that exist, and not the ones that write to the repo or opt in', async () => {
    const allowed = (fm['allowed-tools'] ?? '').split(/\s+/).filter((t) => t.startsWith(PREFIX));
    const conn = await connect('legacy');
    try {
      const { tools } = await conn.client.listTools();
      const names = tools.map((t) => `${PREFIX}${t.name}`);
      for (const tool of allowed) expect(names, tool).toContain(tool);
    } finally {
      await conn.close();
    }
    expect(allowed).not.toContain(`${PREFIX}project_graph_write`);
    expect(allowed).not.toContain(`${PREFIX}project_enable`);
  });
});

describe('teaching preferences', () => {
  const read = (rel: string) => fs.readFileSync(path.resolve(skillsDir, rel), 'utf8');

  it('project-graph offers a menu, a preferences mode and a preferences step for experts', () => {
    const skill = read('project-graph/SKILL.md');
    const reference = read('project-graph/reference.md');
    const fm = frontmatter('project-graph');
    expect(skill).toMatch(/notes "preferences <area id>" or "preferences project": preferences mode/);
    expect(skill).toMatch(/1\. Update the graph, 2\. Set or review an area's teaching\s+preferences/);
    expect(skill).toMatch(
      /\*\*Preferences\.\*\* Ask in text which of the drafted areas the developer has expertise in/,
    );
    expect(skill).toMatch(/never `project`/);
    expect(fm['allowed-tools']).toContain('Bash(git config user.name)');
    expect(fm['allowed-tools']).toContain('PowerShell(git config user.name)');
    expect(reference).toContain('## Preferences');
    expect(reference).toContain('## Preferences mode');
    expect(reference).toMatch(/'accept all', 'drop 3, 5', 'change 2 to …'/);
    expect(reference).toMatch(/\*\*Without an expert\.\*\* Write the candidates as `proposed`/);
  });

  it('the area scanner returns preference candidates with their source', () => {
    const scanner = read('../agents/area-scanner.md');
    expect(scanner).toMatch(/\*\*Preference candidates\.\*\*/);
    expect(scanner).toMatch(/`doc` when a file states it, `code` when\s+you saw the pattern/);
    expect(scanner).toContain('"preference candidates only"');
    expect(scanner).toMatch(/Reply with exactly these three parts/);
  });

  it.each([
    'learn/SKILL.md',
    'onboard/SKILL.md',
    'capture/SKILL.md',
    'walkthrough/SKILL.md',
    '../agents/session-consolidator.md',
  ])('%s follows the rule that comes with the preferences', (file) => {
    expect(read(file)).toMatch(/`preferences`, follow its\s+`rule`/);
  });
});
