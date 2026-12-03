// The graphs shipped in the plugin must load and pass every check.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkPath, checkShared } from '../src/graph/check';
import { loadSharedLayers, loadShippedPath } from '../src/graph/load';
import { mergeGraph } from '../src/graph/merge';

const graphsDir = path.resolve(import.meta.dirname, '../../plugins/learning/graphs');

describe('shipped graphs', () => {
  const { layers, issues } = loadSharedLayers(graphsDir);

  it('load and pass every check', () => {
    expect(issues).toEqual([]);
    expect(checkShared(layers)).toEqual([]);
  });

  it('have about 25 generic concepts and the node and dotnet stack layers', () => {
    const generic = layers.filter((l) => l.kind === 'generic').flatMap((l) => l.data.concepts);
    expect(generic.length).toBeGreaterThanOrEqual(18);
    expect(generic.length).toBeLessThanOrEqual(32);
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

  it('are marked draft until an expert validates them', () => {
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

describe('shipped learning path', () => {
  const { layers } = loadSharedLayers(graphsDir);
  const shippedPath = loadShippedPath(graphsDir);

  it('validates, and lists every shipped concept exactly once', () => {
    expect(shippedPath.ok && checkPath(layers, shippedPath.data)).toEqual([]);
    const listed = shippedPath.ok ? shippedPath.data.stages.flatMap((s) => s.concepts) : [];
    const all = layers.flatMap((l) => l.data.concepts.map((c) => c.id));
    expect([...listed].sort()).toEqual([...all].sort());
  });

  it('starts with the orientation concepts', () => {
    const [first] = shippedPath.ok ? shippedPath.data.stages : [];
    expect(first?.id).toBe('orientation');
    expect(first?.concepts.every((id) => id.startsWith('architecture.'))).toBe(true);
  });
});
