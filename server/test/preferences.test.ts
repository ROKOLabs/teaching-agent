// Teaching preferences (docs/design.md §3.2): parsing and checks, the pure model, and the limit log.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkProject } from '../src/graph/check';
import { loadSharedLayers, type ProjectFiles, parseProjectFiles } from '../src/graph/load';
import type { PreferencesLayer, ProjectLayer } from '../src/graph/model';
import type { PreferenceItem } from '../src/graph/schema';
import { LIMITS_LOG, logPreferenceCuts } from '../src/home/limits-log';
import { MODEL } from '../src/model/config';
import { PREFERENCES_RULE, preferenceLimits, preferencesFor } from '../src/model/preferences';
import { graphsDir } from './project-fixture';

const ROOT = `project: shop
stacks: [node]
validated: { by: null, date: null }
areas:
  - id: orders
    name: Orders
    summary: Order intake.
  - id: billing
    name: Billing
    summary: Invoices.
`;
const area = (id: string) => `area: ${id}
validated: { by: null, date: null }
concepts:
  - id: project.${id}.core
    name: Core
    summary: The core of ${id}.
`;

function files(prefs: Record<string, string>, root = ROOT): ProjectFiles {
  const map: ProjectFiles = new Map([
    ['.learning/project-graph.yaml', root],
    ['.learning/areas/orders.yaml', area('orders')],
    ['.learning/areas/billing.yaml', area('billing')],
  ]);
  for (const [id, text] of Object.entries(prefs)) map.set(`.learning/preferences/${id}.yaml`, text);
  return map;
}

const { layers } = loadSharedLayers(graphsDir);

function parsed(
  prefs: Record<string, string>,
  root?: string,
): { project: ProjectLayer; issues: ReturnType<typeof checkProject> } {
  const result = parseProjectFiles(files(prefs, root));
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return { project: result.data, issues: [...result.issues, ...checkProject(layers, result.data)] };
}
const errors = (issues: ReturnType<typeof checkProject>) => issues.filter((i) => i.severity === 'error');
const prefWarnings = (issues: ReturnType<typeof checkProject>) =>
  issues.filter((i) => i.severity === 'warning' && i.file?.includes('preferences'));

const EXPERT = 'expert: { name: Jane Doe, date: 2026-12-03 }';

describe('preferences files', () => {
  it('parses area and project files into the project layer', () => {
    const { project, issues } = parsed({
      orders: `area: orders\n${EXPERT}\nterms:\n  - text: outbox = the events table\n    status: approved\n    concepts: [project.orders.core]\n`,
      project: `scope: project\n${EXPERT}\nconventions:\n  - text: New endpoints go to src/api.\n    status: approved\nlimits: { items: 20 }\n`,
    });
    expect(errors(issues)).toEqual([]);
    expect(project.preferences.map((p) => p.id).sort()).toEqual(['orders', 'project']);
    const orders = project.preferences.find((p) => p.id === 'orders');
    expect(orders?.data.terms[0]).toEqual({
      text: 'outbox = the events table',
      status: 'approved',
      concepts: ['project.orders.core'],
    });
  });

  it('reports a file for an unknown area, a mismatched area and a bad shape', () => {
    const result = parseProjectFiles(
      files({
        shipping: `area: shipping\nexpert: null\n`,
        billing: `area: orders\nexpert: null\n`,
        orders: `area: orders\nexpert: null\nterms:\n  - text: x\n`,
      }),
    );
    if (!result.ok) throw new Error('root failed');
    const messages = result.issues.map((i) => `${i.file}: ${i.at ?? ''} ${i.message}`);
    expect(messages.join('\n')).toMatch(/preferences\/shipping\.yaml: +No area shipping/);
    expect(messages.join('\n')).toMatch(/preferences\/billing\.yaml: area Expected area: billing/);
    expect(messages.join('\n')).toMatch(/preferences\/orders\.yaml: terms\.0\.status/);
    expect(result.data.preferences).toEqual([]);
  });

  it('rejects limits in an area file', () => {
    const result = parseProjectFiles(files({ orders: `area: orders\nexpert: null\nlimits: { items: 5 }\n` }));
    if (!result.ok) throw new Error('root failed');
    expect(result.issues.some((i) => i.file === '.learning/preferences/orders.yaml')).toBe(true);
  });

  it('checks concept ids, the expert of approved items, and the reserved area id', () => {
    const { issues } = parsed(
      {
        orders:
          'area: orders\nexpert: null\nstress:\n  - text: Always check the tenant.\n    status: approved\n    concepts: [project.orders.nope]\n  - text: A guess.\n    status: proposed\n',
      },
      ROOT.replace('  - id: billing\n    name: Billing', '  - id: project\n    name: Project'),
    );
    const messages = errors(issues).map((i) => `${i.file} ${i.at} ${i.message}`);
    expect(messages).toContainEqual(
      expect.stringMatching(/preferences\/orders\.yaml stress\.0\.concepts\.0 Unknown concept/),
    );
    expect(messages).toContainEqual(
      expect.stringMatching(/preferences\/orders\.yaml expert Approved items need the expert/),
    );
    expect(messages).toContainEqual(
      expect.stringMatching(/project-graph\.yaml areas\.1\.id The area id project is reserved/),
    );
  });

  it('accepts proposed items without an expert', () => {
    const { issues } = parsed({
      orders:
        'area: orders\nexpert: null\nterms:\n  - text: DAO = data access object\n    status: proposed\n    source: { kind: code, path: src/dao.js }\n',
    });
    expect(errors(issues)).toEqual([]);
  });

  it('warns above the soft limits, and follows the project override', () => {
    const many = (n: number, text = 'item') =>
      Array.from({ length: n }, (_, i) => `  - text: ${text} ${i}\n    status: approved\n`).join('');
    const long = 'x'.repeat(MODEL.preferences.chars + 5);
    const over = parsed({
      orders: `area: orders\n${EXPERT}\nskip:\n${many(MODEL.preferences.items + 1)}terms:\n${many(1, long)}`,
    });
    expect(prefWarnings(over.issues).map((i) => i.at)).toEqual(['terms.0.text', 'skip']);
    const raised = parsed({
      orders: `area: orders\n${EXPERT}\nskip:\n${many(MODEL.preferences.items + 1)}`,
      project: `scope: project\nexpert: null\nlimits: { items: 30 }\n`,
    });
    expect(prefWarnings(raised.issues)).toEqual([]);
  });
});

const item = (text: string, extra: Partial<PreferenceItem> = {}): PreferenceItem => ({
  text,
  concepts: [],
  status: 'approved',
  ...extra,
});
const layer = (
  id: string,
  lists: Partial<Record<'terms' | 'stress' | 'skip' | 'conventions', PreferenceItem[]>>,
): PreferencesLayer => ({
  id,
  file: `.learning/preferences/${id}.yaml`,
  data:
    id === 'project'
      ? { scope: 'project', expert: null, terms: [], stress: [], skip: [], conventions: [], ...lists }
      : { area: id, expert: null, terms: [], stress: [], skip: [], conventions: [], ...lists },
});
const LIMITS = { items: 2, chars: 20 };

describe('preferencesFor', () => {
  const prefs = [
    layer('billing', { terms: [item('invoice = bill'), item('credit note', { concepts: ['project.orders.core'] })] }),
    layer('orders', { stress: [item('tenant check'), item('a guess', { status: 'proposed' })] }),
    layer('project', { conventions: [item('one PR per ticket')] }),
  ];

  it('gives the project file, the given areas, and items of other areas that name a given concept', () => {
    const { output, cuts } = preferencesFor(prefs, { areas: ['orders'], concepts: ['project.orders.core'] }, LIMITS);
    expect(output).toEqual({
      rule: PREFERENCES_RULE,
      terms: [{ text: 'credit note', area: 'billing', concepts: ['project.orders.core'] }],
      stress: [{ text: 'tenant check', area: 'orders', concepts: [] }],
      skip: [],
      conventions: [{ text: 'one PR per ticket', area: 'project', concepts: [] }],
      more: {},
    });
    expect(cuts).toEqual([]);
  });

  it('orders the project file first, then the areas in the given order', () => {
    const both = [
      layer('orders', { terms: [item('o')] }),
      layer('billing', { terms: [item('b')] }),
      layer('project', { terms: [item('p')] }),
    ];
    const { output } = preferencesFor(both, { areas: ['billing', 'orders'] }, LIMITS);
    expect(output?.terms.map((t) => t.area)).toEqual(['project', 'billing', 'orders']);
  });

  it('cuts each list at the item limit and each item at the character limit, and reports the cuts', () => {
    const big = [
      layer('orders', { skip: [item('one'), item('two'), item('three'), item('a very long item that goes on')] }),
    ];
    const { output, cuts } = preferencesFor(big, { areas: ['orders'] }, LIMITS);
    expect(output?.skip.map((s) => s.text)).toEqual(['one', 'two']);
    expect(output?.more).toEqual({ skip: 2 });
    expect(cuts).toEqual([
      { file: '.learning/preferences/orders.yaml', list: 'skip', kind: 'items', count: 4, limit: 2 },
    ]);
    const longOnly = preferencesFor(
      [layer('orders', { skip: [item('a very long item that goes on')] })],
      { areas: ['orders'] },
      LIMITS,
    );
    expect(longOnly.output?.skip[0]?.text).toBe('a very long item th…');
    expect(longOnly.cuts).toEqual([
      { file: '.learning/preferences/orders.yaml', list: 'skip', kind: 'chars', count: 1, limit: 20 },
    ]);
  });

  it('is null when nothing approved applies', () => {
    expect(preferencesFor(prefs, { areas: ['shipping'] }, LIMITS).output).not.toBeNull();
    expect(preferencesFor([prefs[1] as PreferencesLayer], { areas: ['billing'] }, LIMITS).output).toBeNull();
    expect(
      preferencesFor([layer('orders', { terms: [item('x', { status: 'proposed' })] })], { areas: ['orders'] }, LIMITS)
        .output,
    ).toBeNull();
  });

  it('takes the limits from the project file, else the defaults', () => {
    expect(preferenceLimits([])).toEqual(MODEL.preferences);
    const own: PreferencesLayer = {
      id: 'project',
      file: '.learning/preferences/project.yaml',
      data: { scope: 'project', expert: null, terms: [], stress: [], skip: [], conventions: [], limits: { items: 30 } },
    };
    expect(preferenceLimits([own])).toEqual({ items: 30, chars: MODEL.preferences.chars });
  });
});

describe('the limit log', () => {
  const homes: string[] = [];
  afterEach(() => {
    for (const h of homes.splice(0)) fs.rmSync(h, { recursive: true, force: true });
  });
  const home = () => {
    const h = fs.mkdtempSync(path.join(os.tmpdir(), 'limits-'));
    homes.push(h);
    return h;
  };
  const cut = {
    file: '.learning/preferences/orders.yaml',
    list: 'skip' as const,
    kind: 'items' as const,
    count: 20,
    limit: 15,
  };
  const lines = (h: string) =>
    fs
      .readFileSync(path.join(h, LIMITS_LOG), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));

  it('writes one line per project, file, list, kind and day', () => {
    const h = home();
    const day1 = new Date(2026, 11, 3, 10);
    logPreferenceCuts(h, 'shop', [cut], day1);
    logPreferenceCuts(h, 'shop', [cut, { ...cut, kind: 'chars', count: 1, limit: 200 }], new Date(2026, 11, 3, 18));
    logPreferenceCuts(h, 'other', [cut], day1);
    logPreferenceCuts(h, 'shop', [cut], new Date(2026, 11, 4, 9));
    expect(lines(h)).toEqual([
      { day: '2026-12-03', project: 'shop', file: cut.file, list: 'skip', kind: 'items', count: 20, limit: 15 },
      { day: '2026-12-03', project: 'shop', file: cut.file, list: 'skip', kind: 'chars', count: 1, limit: 200 },
      { day: '2026-12-03', project: 'other', file: cut.file, list: 'skip', kind: 'items', count: 20, limit: 15 },
      { day: '2026-12-04', project: 'shop', file: cut.file, list: 'skip', kind: 'items', count: 20, limit: 15 },
    ]);
  });

  it('writes nothing without cuts, and never throws', () => {
    const h = home();
    logPreferenceCuts(h, 'shop', [], new Date());
    expect(fs.existsSync(path.join(h, LIMITS_LOG))).toBe(false);
    const blocked = path.join(h, 'a-file');
    fs.writeFileSync(blocked, 'x');
    expect(() => logPreferenceCuts(path.join(blocked, 'home'), 'shop', [cut], new Date())).not.toThrow();
  });
});
