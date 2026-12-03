// The learning map (docs/design.md §3.5): one self-contained HTML page from the learning path. Pure:
// path in, text out. No network: no links, scripts or styles from anywhere else.
import type { Band } from '../model/confidence';
import type { LearningPath, PathConcept, PathStage } from '../model/path';

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);

const BAND_LABEL: Record<Band, string> = {
  'not-assessed': 'not checked',
  gap: 'gap',
  introduced: 'introduced',
  familiar: 'familiar',
  proficient: 'proficient',
};

const STATUS_LABEL: Record<PathConcept['status'], string> = {
  passed: 'passed',
  open: 'open',
  locked: 'locked',
  skipped: 'skipped',
};

function card(c: PathConcept, stageName: (id: string) => string): string {
  const teach = `teach me ${c.name} (${c.id})`;
  const skip = c.status === 'skipped' ? `unskip ${c.id}` : `skip ${c.id}`;
  const waits = c.waitsFor ? `<span class="waits">after ${escapeHtml(stageName(c.waitsFor))}</span>` : '';
  return `<li class="concept s-${c.status}" data-search="${escapeHtml(`${c.name} ${c.id}`.toLowerCase())}">
  <div class="head"><span class="name">${c.pinned ? '<span class="pin" title="pinned">★</span> ' : ''}${escapeHtml(c.name)}</span>${
    c.gate ? '<span class="key" title="must pass to open the next stage">key</span>' : ''
  }</div>
  <code class="id">${escapeHtml(c.id)}</code>
  <div class="tags"><span class="band b-${c.band}">${BAND_LABEL[c.band]}</span><span class="status">${STATUS_LABEL[c.status]}</span>${waits}</div>
  <div class="actions"><button type="button" data-copy="${escapeHtml(teach)}">Copy "teach me"</button><button type="button" data-copy="${escapeHtml(skip)}">Copy "${c.status === 'skipped' ? 'unskip' : 'skip'}"</button></div>
</li>`;
}

function stageSection(stage: PathStage, current: string, stageName: (id: string) => string): string {
  const byArea = new Map<string, PathConcept[]>();
  for (const c of stage.concepts) {
    const group = c.area ?? c.subject ?? 'discovered';
    byArea.set(group, [...(byArea.get(group) ?? []), c]);
  }
  const areas = [...byArea]
    .map(
      ([area, concepts]) =>
        `<div class="area"><h3>${escapeHtml(area)}</h3><ul>${concepts.map((c) => card(c, stageName)).join('\n')}</ul></div>`,
    )
    .join('\n');
  const state = stage.id === current ? 'current' : stage.open ? 'open' : 'locked';
  return `<details class="stage st-${state}"${stage.id === current ? ' open' : ''}>
<summary><span class="stage-name">${escapeHtml(stage.name)}</span><span class="stage-state">${state}</span><span class="progress">${stage.gatePassed} of ${stage.gateTotal} key concepts passed</span></summary>
<p class="summary">${escapeHtml(stage.summary)}</p>
${areas || '<p class="empty">No concepts in this stage.</p>'}
</details>`;
}

export function renderMap(input: { project: string; generatedAt: string; path: LearningPath }): string {
  const { path } = input;
  const names = new Map(path.stages.map((s) => [s.id as string, s.name]));
  const stageName = (id: string) => names.get(id) ?? id;
  const next = path.next.length
    ? `<ol class="next">${path.next.map((c) => `<li>${escapeHtml(c.name)} <code>${escapeHtml(c.id)}</code></li>`).join('')}</ol>`
    : '<p>Nothing open right now.</p>';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Learning map</title>
<style>
:root { --bg: #fafaf9; --fg: #1c1917; --muted: #57534e; --card: #ffffff; --line: #e7e5e4; --accent: #1d4ed8;
  --gap: #b91c1c; --intro: #b45309; --fam: #047857; --prof: #065f46; --none: #78716c; }
@media (prefers-color-scheme: dark) { :root { --bg: #1c1917; --fg: #f5f5f4; --muted: #a8a29e; --card: #292524;
  --line: #44403c; --accent: #93c5fd; --gap: #fca5a5; --intro: #fcd34d; --fam: #6ee7b7; --prof: #34d399; --none: #a8a29e; } }
* { box-sizing: border-box; }
body { margin: 0; padding: 16px; background: var(--bg); color: var(--fg); font: 15px/1.45 system-ui, sans-serif; }
main { max-width: 1100px; margin: 0 auto; }
h1 { font-size: 1.4rem; margin: 0 0 4px; }
.meta, .summary, .empty, .waits { color: var(--muted); }
.toolbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin: 16px 0; }
input[type=search] { flex: 1 1 240px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: var(--fg); }
.stage { border: 1px solid var(--line); border-radius: 10px; margin: 12px 0; background: var(--card); }
.stage > summary { cursor: pointer; padding: 12px 14px; display: flex; flex-wrap: wrap; gap: 10px; align-items: baseline; }
.stage-name { font-weight: 600; font-size: 1.1rem; }
.stage-state { font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
.st-current .stage-state { color: var(--accent); }
.progress { margin-left: auto; color: var(--muted); font-size: .9rem; }
.summary { margin: 0 14px 8px; }
.area { padding: 0 14px 10px; }
.area h3 { font-size: .9rem; color: var(--muted); margin: 10px 0 6px; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr)); }
code { overflow-wrap: anywhere; }
.copy-text { width: 100%; margin-top: 6px; padding: 4px 6px; font: .8rem ui-monospace, monospace; border: 1px solid var(--accent); border-radius: 6px; background: var(--bg); color: var(--fg); }
.concept { border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; }
.s-locked { opacity: .7; } .s-skipped { opacity: .5; }
.head { display: flex; gap: 8px; justify-content: space-between; }
.name { font-weight: 600; } .pin { color: var(--accent); }
.key { font-size: .75rem; border: 1px solid var(--line); border-radius: 6px; padding: 0 6px; height: fit-content; }
.id { display: block; font-size: .78rem; color: var(--muted); overflow-wrap: anywhere; margin: 2px 0 6px; }
.tags { display: flex; flex-wrap: wrap; gap: 6px; font-size: .8rem; }
.band { font-weight: 600; } .b-gap { color: var(--gap); } .b-introduced { color: var(--intro); }
.b-familiar { color: var(--fam); } .b-proficient { color: var(--prof); } .b-not-assessed { color: var(--none); }
.status { color: var(--muted); }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
button { font: inherit; font-size: .8rem; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); cursor: pointer; }
button.done { border-color: var(--accent); color: var(--accent); }
.next { margin: 4px 0 0; padding-left: 20px; }
.hide-passed .s-passed { display: none; }
</style>
</head>
<body>
<main>
<h1>Learning map: ${escapeHtml(input.project)}</h1>
<p class="meta">Current stage: <strong>${escapeHtml(stageName(path.current))}</strong>. Generated ${escapeHtml(input.generatedAt)}. This page stays on your machine.</p>
<section><h2>Next</h2>${next}</section>
<p class="meta">Copy "teach me" and paste it into <code>/learning:learn</code> to learn a concept next, even when it is locked. A key concept must pass before the next stage opens.</p>
<div class="toolbar"><input type="search" id="filter" placeholder="Filter by name or id"><label><input type="checkbox" id="hide-passed"> Hide passed</label></div>
${path.stages.map((s) => stageSection(s, path.current, stageName)).join('\n')}
</main>
<script>
(() => {
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const area = document.createElement('textarea');
    area.value = text; document.body.appendChild(area); area.select();
    let done = false; try { done = document.execCommand('copy'); } catch {}
    area.remove(); return done;
  };
  document.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-copy]');
    if (!button) return;
    const label = button.textContent;
    if (await copy(button.dataset.copy)) {
      button.textContent = 'Copied';
      button.classList.add('done');
      setTimeout(() => { button.textContent = label; button.classList.remove('done'); }, 1500);
      return;
    }
    // The browser blocks the clipboard on this page: show the text selected, for Ctrl+C.
    const card = button.closest('li') ?? button.parentElement;
    let field = card.querySelector('.copy-text');
    if (!field) {
      field = document.createElement('input');
      field.className = 'copy-text';
      field.readOnly = true;
      card.appendChild(field);
    }
    field.value = button.dataset.copy;
    field.focus();
    field.select();
  });
  const filter = document.getElementById('filter');
  filter.addEventListener('input', () => {
    const q = filter.value.trim().toLowerCase();
    for (const li of document.querySelectorAll('li.concept')) li.hidden = q !== '' && !li.dataset.search.includes(q);
    if (q) for (const d of document.querySelectorAll('details.stage')) d.open = true;
  });
  document.getElementById('hide-passed').addEventListener('change', (e) => document.body.classList.toggle('hide-passed', e.target.checked));
})();
</script>
</body>
</html>
`;
}
