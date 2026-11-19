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
