// The graphs shipped in the plugin must load and pass every check.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkShared } from '../src/graph/check';
import { loadSharedLayers } from '../src/graph/load';
import { mergeGraph } from '../src/graph/merge';

const graphsDir = path.resolve(import.meta.dirname, '../../plugins/learning/graphs');

describe('shipped graphs', () => {
  const { layers, issues } = loadSharedLayers(graphsDir);

  it('load and pass every check', () => {
    expect(issues).toEqual([]);
    expect(checkShared(layers)).toEqual([]);
  });

  it('have about 20 generic concepts and the node and dotnet stack layers', () => {
    const generic = layers.filter((l) => l.kind === 'generic').flatMap((l) => l.data.concepts);
    expect(generic.length).toBeGreaterThanOrEqual(18);
    expect(generic.length).toBeLessThanOrEqual(25);
    expect([...new Set(layers.map((l) => l.stack).filter(Boolean))].sort()).toEqual(['dotnet', 'node']);
  });

  it('keep the generic layer stack-neutral', () => {
    const stackDocs =
      /^https:\/\/(nodejs\.org|node-postgres\.com|expressjs\.com|www\.npgsql\.org|learn\.microsoft\.com\/[^/]+\/(dotnet|aspnet|ef)\/)/;
    const generic = layers.filter((l) => l.kind === 'generic').flatMap((l) => l.data.concepts);
    for (const c of generic)
      expect(
        c.resources.filter((r) => stackDocs.test(r)),
        c.id,
      ).toEqual([]);
  });

  it('are marked draft until a lead validates them', () => {
    for (const layer of layers) {
      if (layer.data.status === 'validated') expect(layer.data.validated.by, layer.file).not.toBeNull();
      else expect(layer.data.validated, layer.file).toEqual({ by: null, date: null });
    }
  });

  it.each(['node', 'dotnet'])('apply every %s extension to its generic concept', (stack) => {
    const merged = mergeGraph({ layers, stacks: [stack] });
    const withNotes = merged.concepts.filter((c) => c.stackNotes.some((n) => n.stack === stack));
    const extensions = layers.filter((l) => l.stack === stack).flatMap((l) => l.data.extends);
    expect(extensions.length).toBeGreaterThan(0);
    expect(withNotes.map((c) => c.id).sort()).toEqual(extensions.map((e) => e.id).sort());
  });
});
