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
    expect(skill).toMatch(/never in a turn that asks the developer for a decision/);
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

describe.each(['project-graph', 'onboard'])('%s skill', (skill) => {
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
