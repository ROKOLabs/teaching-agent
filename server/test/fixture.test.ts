// The fixture projects' graphs must stay valid against the shipped graphs.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkProject } from '../src/graph/check';
import { loadProjectGraph, loadSharedLayers } from '../src/graph/load';
import { projectConcepts } from '../src/graph/model';

const root = path.resolve(import.meta.dirname, '../..');

describe.each(['orders-service', 'payments-api'])('fixture %s', (name) => {
  const fixture = path.join(root, 'fixtures', name);
  const loaded = loadProjectGraph(fixture);

  it('has a project graph whose files only lack validation', () => {
    expect(loaded.exists && loaded.ok).toBe(true);
    if (!loaded.exists || !loaded.ok) return;
    expect(loaded.issues).toEqual([]);
    const { layers } = loadSharedLayers(path.join(root, 'plugins/learning/graphs'));
    const issues = checkProject(layers, loaded.data);
    expect(issues.length).toBe(1 + loaded.data.areas.length);
    for (const issue of issues) expect(issue).toMatchObject({ severity: 'warning', at: 'validated' });
  });

  it('has every pointer on disk', () => {
    if (!loaded.exists || !loaded.ok) throw new Error('invalid fixture graph');
    for (const { concept } of projectConcepts(loaded.data)) {
      for (const p of concept.pointers) expect(fs.existsSync(path.join(fixture, p)), p).toBe(true);
    }
  });
});
