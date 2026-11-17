// Reads and writes a project's personal files in the data home: evidence.jsonl (append-only,
// the source of truth) and personal-graph.json (discovered concepts).
import fs from 'node:fs';
import path from 'node:path';
import * as z from 'zod/v4';
import { EvidenceRecord } from '../model/evidence';

export const EVIDENCE_FILE = 'evidence.jsonl';
export const PERSONAL_GRAPH_FILE = 'personal-graph.json';

export const DISCOVERED_ID = /^discovered\.[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const Occurrence = z.object({
  at: z.iso.datetime({ offset: true }),
  day: z.iso.date(),
  note: z.string().max(500).optional(),
  workItem: z.string().max(200).optional(),
});

export const DiscoveredConcept = z.object({
  id: z.string().regex(DISCOVERED_ID),
  name: z.string().min(1).max(200),
  summary: z.string().max(1000).optional(),
  relatedTo: z.array(z.string()).default([]),
  occurrences: z.array(Occurrence).min(1),
});

export const PersonalGraph = z.object({
  version: z.literal(1),
  discovered: z.array(DiscoveredConcept),
});

export type DiscoveredConcept = z.infer<typeof DiscoveredConcept>;
export type PersonalGraph = z.infer<typeof PersonalGraph>;

export function appendEvidence(projectDir: string, record: EvidenceRecord): void {
  fs.appendFileSync(path.join(projectDir, EVIDENCE_FILE), `${JSON.stringify(record)}\n`);
}

/** Every valid record, in file order. Lines that don't parse are skipped and counted. */
export function readEvidence(projectDir: string): { records: EvidenceRecord[]; skipped: number } {
  const file = path.join(projectDir, EVIDENCE_FILE);
  if (!fs.existsSync(file)) return { records: [], skipped: 0 };
  const records: EvidenceRecord[] = [];
  let skipped = 0;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    try {
      const parsed = EvidenceRecord.safeParse(JSON.parse(line));
      if (parsed.success) records.push(parsed.data);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { records, skipped };
}

export function readPersonalGraph(
  projectDir: string,
): { ok: true; graph: PersonalGraph } | { ok: false; message: string } {
  const file = path.join(projectDir, PERSONAL_GRAPH_FILE);
  if (!fs.existsSync(file)) return { ok: true, graph: { version: 1, discovered: [] } };
  try {
    const parsed = PersonalGraph.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (parsed.success) return { ok: true, graph: parsed.data };
    return { ok: false, message: `${PERSONAL_GRAPH_FILE} is invalid: ${z.prettifyError(parsed.error)}` };
  } catch (error) {
    return { ok: false, message: `${PERSONAL_GRAPH_FILE} cannot be read: ${(error as Error).message}` };
  }
}

/** Writes to a temp file and renames it, so a crash never leaves half a file. */
export function writePersonalGraph(projectDir: string, graph: PersonalGraph): void {
  const file = path.join(projectDir, PERSONAL_GRAPH_FILE);
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(graph, null, 2)}\n`);
  fs.renameSync(temp, file);
}
