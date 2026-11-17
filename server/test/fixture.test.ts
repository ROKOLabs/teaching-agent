// The fixture projects' graphs must stay valid against the shipped graphs.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkProject } from '../src/graph/check';
import { loadSharedLayers, PROJECT_GRAPH_PATH, parseProjectGraph } from '../src/graph/load';

const root = path.resolve(import.meta.dirname, '../..');

describe.each(['orders-service', 'payments-api'])('fixture %s', (name) => {
  const fixture = path.join(root, 'fixtures', name);
  const parsed = parseProjectGraph(fs.readFileSync(path.join(fixture, PROJECT_GRAPH_PATH), 'utf8'));

  it('has a project graph that only lacks validation', () => {
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const { layers } = loadSharedLayers(path.join(root, 'plugins/learning/graphs'));
    expect(checkProject(layers, parsed.data)).toEqual([
      expect.objectContaining({ severity: 'warning', at: 'validated' }),
    ]);
  });

  it('has every pointer on disk', () => {
    if (!parsed.ok) throw new Error('invalid fixture graph');
    for (const c of parsed.data.data.concepts) {
      for (const p of c.pointers) expect(fs.existsSync(path.join(fixture, p)), p).toBe(true);
    }
  });
});
