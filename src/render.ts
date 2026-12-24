/**
 * The guide's pages as static HTML, from a `GuideModel`: pure functions to strings, so
 * the same renderer can run in a browser over a saved model.
 *
 * Visual first, few words, everything one click deeper: each page leads with pictures
 * (status mixes, progress bars, activity columns, the curated charts and diagrams, a
 * sigil per area and per doc); prose is a first sentence with the rest collapsed;
 * every card, issue, PR, doc, decision and epic links to its source.
 *
 * Colours are CSS tokens with a dark set (by media query, or `data-theme` on <html>);
 * diagrams are Mermaid from a pinned CDN build; charts are inline SVG. The site is a
 * folder with no build step.
 */
import { Marked, type Token, type Tokens } from 'marked';
import { esc, measureSvg, mixSvg, monthRange, monthsSvg, progressSvg, TONE_COLOR } from './charts.js';
import type { Area, Chart, Decision, Diagram, DocEntry, Experiment, GuideData, Idea, Tone, Vocabs } from './schema.js';
import type { DiskDoc, Issue, TrackerData } from './sources.js';
import type { StaleReport } from './staleness.js';

export { esc };

export type IconKind = 'area' | 'doc' | 'epic' | 'decision' | 'experiment';

export interface GuideModel {
  data: GuideData;
  vocab: Vocabs;
  /** Curated entries (public and private), keyed by path. */
  entries: Map<string, DocEntry>;
  experiments: Experiment[];
  ideas: Idea[];
  disk: Map<string, DiskDoc>;
  tracker: TrackerData;
  report: StaleReport;
  /** Every chart (public and private) and its rendered figure, by id. */
  charts: Chart[];
  chartHtml: Map<string, string>;
  diagrams: Diagram[];
  /** Published-page links by doc path. */
  links: Record<string, string>;
  /** Doc path -> the site-relative files of its figures (copied into the site). */
  figures: Map<string, string[]>;
  /** Inline SVG icons by `<kind>:<id>` (empty when none was drawn). */
  icons: Map<string, string>;
  builtAt: string;
}

export const slugOf = (path: string) => path.replace(/^private:/, 'p-').replace(/\.md$/, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const docPage = (path: string) => `doc/${slugOf(path)}.html`;
const blob = (m: GuideModel, path: string) => `${m.tracker.web}/blob/HEAD/${path}`;
const issueUrl = (m: GuideModel, n: number) => `${m.tracker.web}/issues/${n}`;

export const iconKey = (kind: IconKind, id: string) => `${kind}:${id}`;
const icon = (m: GuideModel, kind: IconKind, id: string, cls = 'ic') => {
  const svg = m.icons.get(iconKey(kind, id));
  return svg ? `<span class="${cls}" aria-hidden="true">${svg}</span>` : '';
};

const toneOf = (vocab: Record<string, Tone>, s: string): Tone => vocab[s] ?? 'muted';
const badge = (s: string, tone: Tone) => `<span class="badge ${tone}">${esc(s.replace(/-/g, ' '))}</span>`;

/** A status mix over a vocabulary, linked per status when `href` is given. */
function mix(vocab: Record<string, Tone>, statuses: string[], href?: (s: string) => string): string {
  const counts = new Map<string, number>();
  for (const s of statuses) counts.set(s, (counts.get(s) ?? 0) + 1);
  const order = [...Object.keys(vocab), ...[...counts.keys()].filter((s) => !(s in vocab))];
  return mixSvg(order.map((s) => ({ label: s, count: counts.get(s) ?? 0, tone: toneOf(vocab, s), href: href?.(s) })));
}

/** The key to a status mix: each status present, in its colour. */
function mixLegend(vocab: Record<string, Tone>, statuses: string[]): string {
  const present = [...new Set(statuses)];
  const order = [...Object.keys(vocab).filter((s) => present.includes(s)), ...present.filter((s) => !(s in vocab))];
  return order.length ? `<div class="legend">${order.map((s) => `<span><i style="background:${TONE_COLOR[toneOf(vocab, s)]}"></i>${esc(s.replace(/-/g, ' '))}</span>`).join('')}</div>` : '';
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** First sentence visible, the rest one tap away. */
function brief(text: string): string {
  const m = text.match(/^(.{20,}?[.!?])(\s+)([\s\S]+)$/);
  return m ? `<p>${esc(m[1])}</p><details class="more"><summary>more</summary><p>${esc(m[3])}</p></details>` : `<p>${esc(text)}</p>`;
}

function refLinks(m: GuideModel, { issues = [], prs = [] }: { issues?: number[]; prs?: number[] }): string {
  const issueBy = new Map(m.tracker.issues.map((i) => [i.number, i]));
  const prBy = new Map(m.tracker.prs.map((p) => [p.number, p]));
  const one = (n: number, kind: 'issue' | 'pr') => {
    const i = issueBy.get(n), p = prBy.get(n);
    const title = p?.title ?? i?.title ?? '';
    const url = p?.url ?? i?.url ?? `${m.tracker.web}/${kind === 'pr' ? 'pull' : 'issues'}/${n}`;
    const closed = i?.state === 'CLOSED' || !!p;
    return `<a class="ref${closed ? ' closed' : ''}" href="${url}" title="${esc(title)}">#${n}</a>`;
  };
  const all = [...new Set(issues)].map((n) => one(n, 'issue')).concat([...new Set(prs)].map((n) => one(n, 'pr')));
  return all.length ? `<span class="refs">${all.join(' ')}</span>` : '';
}

const NAV: Array<[string, string]> = [
  ['index.html', 'Overview'], ['research.html', 'Research'], ['experiments.html', 'Experiments'],
  ['decisions.html', 'Decisions'], ['timeline.html', 'Timeline'], ['horizon.html', 'Horizon'],
];

export const CSS = `
:root{--ok-text:#1e6b2a;--info-text:#145a9c;--warn-text:#a85300;--neg-text:#a61e1e;--bg:#fbfaf7;--fg:#1d1d1f;--muted:#5f5f64;--card:#fff;--line:#e4e2dc;--accent:#3b5bdb;--ok:#2b8a3e;--info:#1971c2;--warn:#e67700;--neg:#c92a2a;--chip:#f1efe9;--bar:#91a7ff;--top:#3b5bdb}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--ok-text:#69db7c;--info-text:#74c0fc;--warn-text:#ffc078;--neg-text:#ff8787;--bg:#141416;--fg:#ececee;--muted:#9a9aa2;--card:#1c1c20;--line:#2e2e34;--accent:#91a7ff;--ok:#69db7c;--info:#74c0fc;--warn:#ffc078;--neg:#ff8787;--chip:#26262c;--bar:#4c6ef5;--top:#91a7ff}}
:root[data-theme="dark"]{--ok-text:#69db7c;--info-text:#74c0fc;--warn-text:#ffc078;--neg-text:#ff8787;--bg:#141416;--fg:#ececee;--muted:#9a9aa2;--card:#1c1c20;--line:#2e2e34;--accent:#91a7ff;--ok:#69db7c;--info:#74c0fc;--warn:#ffc078;--neg:#ff8787;--chip:#26262c;--bar:#4c6ef5;--top:#91a7ff}
html{scroll-padding-top:72px}@media (max-width:480px){html{scroll-padding-top:120px}}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
a{color:var(--accent)}header{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line)}
nav{display:flex;gap:4px;overflow-x:auto;padding:8px 16px;max-width:1100px;margin:0 auto}nav a{padding:6px 10px;min-height:44px;display:flex;align-items:center;justify-content:center;border-radius:8px;text-decoration:none;white-space:nowrap;color:var(--fg)}nav a.on{background:var(--chip);font-weight:600}
main{max-width:1100px;margin:0 auto;padding:16px}h1{font-size:1.5rem;margin:.3em 0}h2{margin-top:1.4em;border-bottom:1px solid var(--line);padding-bottom:4px;display:flex;align-items:center;gap:8px}
.lede{color:var(--muted);max-width:60ch;margin:.2em 0 .6em}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 12px;min-width:0}.card h3{margin:.1em 0 .3em;font-size:1rem;display:flex;gap:8px;align-items:flex-start}.card p{margin:.3em 0}
.meta{color:var(--muted);font-size:.84rem}.badge{display:inline-block;font-size:.72rem;padding:0 7px;border-radius:999px;border:1px solid currentColor;margin-right:4px;vertical-align:middle;white-space:nowrap}
.ok{color:var(--ok-text)}.info{color:var(--info-text)}.warn{color:var(--warn-text)}.neg{color:var(--neg-text)}.muted{color:var(--muted)}
.refs{display:inline-flex;flex-wrap:wrap;gap:4px}.ref{font-size:.8rem;background:var(--chip);color:var(--fg);padding:4px 8px;border-radius:6px;text-decoration:none}.ref.closed{opacity:.7}
.links{display:flex;flex-wrap:wrap;gap:8px;font-size:.88rem;margin-top:6px;align-items:center}ul.nums{margin:.3em 0;padding-left:1.1em;font-size:.9rem}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}.tile{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 12px;text-decoration:none;color:var(--fg);display:flex;flex-direction:column;gap:4px}.tile b{font-size:1.6rem;line-height:1}
.tile .row{display:flex;gap:8px;align-items:center}.ic{display:inline-flex;flex:none;width:28px;height:28px;border-radius:7px;overflow:hidden}.ic svg{width:100%;height:100%}.ic.lg{width:40px;height:40px;border-radius:10px}
.needs{border-left:4px solid var(--warn)}svg.mix{display:block;border-radius:5px;overflow:hidden}
details>summary{cursor:pointer;font-weight:600;min-height:44px;display:flex;align-items:center;gap:6px}details{margin:.3em 0}details.more>summary{font-weight:400;color:var(--muted);font-size:.84rem}
table{border-collapse:collapse;width:100%;font-size:.9rem}td,th{border-bottom:1px solid var(--line);padding:5px 6px;text-align:left;vertical-align:top}
.chart{width:100%;max-width:460px}.months-wrap{overflow-x:auto}.chart.months{width:100%;max-width:100%;height:auto;min-width:360px}.ch-label,.ch-value{font-size:13px;fill:var(--fg)}.ch-axis{font-size:12px;fill:var(--muted)}
.media{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin:8px 0}.media figure{margin:0}.media img,.media video{width:100%;border-radius:10px;border:1px solid var(--line)}
.pics{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,440px),1fr));gap:12px;margin:10px 0;align-items:start}.pic{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 12px;min-width:0}.pic h4{margin:0 0 4px}
.tl{list-style:none;padding:0;margin:0;border-left:2px solid var(--line)}.tl li{position:relative;padding:3px 0 3px 16px}.tl li::before{content:"";position:absolute;left:-6px;top:10px;width:10px;height:10px;border-radius:50%;background:var(--muted)}
.tl li.k-doc::before{background:var(--info)}.tl li.k-decision::before{background:var(--warn)}.tl li.k-experiment::before{background:var(--ok)}.tl li.k-pr::before{background:var(--bar)}.tl .when{color:var(--muted);font-size:.8rem;margin-right:6px}
.doc{max-width:760px;overflow-wrap:anywhere}.doc img{max-width:100%}.doc pre{overflow-x:auto;max-width:100%;background:var(--chip);padding:8px;border-radius:8px;overflow-wrap:normal}.doc code{overflow-wrap:anywhere}.doc table{display:block;overflow-x:auto;max-width:100%}.doc blockquote{margin-inline:0;padding-left:12px;border-left:3px solid var(--line);color:var(--muted)}.doc h1{display:flex;gap:10px;align-items:center}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}.gallery img{width:100%;border-radius:8px}
.filters{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.filters label{background:var(--chip);padding:3px 10px;border-radius:999px;font-size:.86rem}
.legend{display:flex;flex-wrap:wrap;gap:10px;font-size:.8rem;color:var(--muted)}.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:middle}
@media (max-width:640px){table.stack tr{display:block;border-bottom:1px solid var(--line);padding:6px 0}table.stack td,table.stack th{display:block;border:0;padding:2px 0}table.stack tr:first-child{display:none}}
.mermaid{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px;overflow-x:auto}@media (max-width:480px){nav{display:grid;grid-template-columns:repeat(3,1fr)}}details.area>summary{list-style:none;display:flex;flex-direction:column;gap:6px;padding:10px 0;border-bottom:1px solid var(--line)}details.area>summary h2{margin:0;border:0}td a{display:inline-block;padding-block:6px}footer{color:var(--muted);font-size:.8rem;padding:24px 16px;text-align:center}
`;

/** Opens the <details> a link points at (and the one holding it), on load and on every hash change. */
const OPEN_ON_HASH = `<script>const o=()=>{const t=location.hash&&document.getElementById(decodeURIComponent(location.hash.slice(1)));if(!t)return;for(let d=t;d;d=d.parentElement)if(d.tagName==='DETAILS')d.open=true;t.scrollIntoView()};addEventListener('hashchange',o);o()</script>`;

function page(m: GuideModel, { file, title, body, depth = 0, mermaid = false }: {
  file: string; title: string; body: string; depth?: number; mermaid?: boolean;
}): string {
  const up = depth ? '../'.repeat(depth) : '';
  const nav = NAV.map(([href, label]) => `<a href="${up}${href}"${href === file ? ' class="on"' : ''}>${label}</a>`).join('');
  const mer = mermaid
    ? `<script type="module">import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.esm.min.mjs';`
      + `const t=document.documentElement.dataset.theme;mermaid.initialize({startOnLoad:false,theme:(t?t==='dark':matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'default'});`
      // On a phone, a wide diagram keeps a readable size and scrolls sideways; a tall one fits the width.
      + `await mermaid.run();if(matchMedia('(max-width:640px)').matches)for(const s of document.querySelectorAll('.mermaid svg')){const b=s.viewBox.baseVal;if(b&&b.width>1.5*b.height){s.style.maxWidth='none';s.style.minWidth='640px'}}</script>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${esc(title)}</title><style>${CSS}</style></head><body><header><nav>${nav}</nav></header><main>${body}</main>`
    + `${OPEN_ON_HASH}<footer>${esc(m.data.site.title)}. Page built ${esc(m.builtAt.slice(0, 16).replace('T', ' '))}Z; tracker data from ${esc(m.tracker.fetchedAt.slice(0, 16).replace('T', ' '))}Z.</footer>${mer}</body></html>`;
}

const pageTitle = (m: GuideModel, what: string) => `${what} · ${m.data.site.title}`;

function docCard(m: GuideModel, e: DocEntry): string {
  const d = m.disk.get(e.path);
  const dates = d ? `${d.created && d.created !== d.updated ? `${d.created} → ` : ''}${d.updated}` : 'missing on disk';
  const link = e.link ?? m.links[e.path];
  const pictures = m.diagrams.filter((g) => g.doc === e.path).length;
  const links = [
    d ? `<a href="${docPage(e.path)}">Read</a>` : '',
    e.path.startsWith('private:') ? '<span class="muted">private note</span>' : `<a href="${blob(m, e.path)}">source</a>`,
    link ? `<a href="${esc(link)}">page</a>` : '',
    pictures ? `<a href="#pics-${e.area}">${pictures} diagram${pictures > 1 ? 's' : ''}</a>` : '',
  ].filter(Boolean).join(' · ');
  const chart = m.charts.filter((c) => c.doc === e.path).map((c) => m.chartHtml.get(c.id) ?? '').join('');
  const figs = (m.figures.get(e.path) ?? []).filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f)).slice(0, 3)
    .map((f) => `<img src="${f}" alt="" loading="lazy">`).join('');
  const nums = e.numbers?.length
    ? (e.numbers.length > 2
      ? `<ul class="nums">${e.numbers.slice(0, 2).map((n) => `<li>${esc(n)}</li>`).join('')}</ul><details class="more"><summary>${e.numbers.length - 2} more numbers</summary><ul class="nums">${e.numbers.slice(2).map((n) => `<li>${esc(n)}</li>`).join('')}</ul></details>`
      : `<ul class="nums">${e.numbers.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`)
    : '';
  return `<article class="card" id="${slugOf(e.path)}"><h3>${icon(m, 'doc', e.path)}<span>${esc(e.title)}</span></h3>`
    + `<div class="meta">${badge(e.status, toneOf(m.vocab.doc, e.status))} ${esc(dates)}</div>${brief(e.abstract)}`
    + nums + chart + (figs ? `<div class="gallery">${figs}</div>` : '')
    + `<div class="links">${links} ${refLinks(m, e)}</div></article>`;
}

function needsYou(m: GuideModel): { html: string; count: number } {
  const manual = m.tracker.issues.filter((i) => i.state === 'OPEN' && i.labels.includes('manual-task'));
  const openDecisions = m.data.decisions.filter((d) => toneOf(m.vocab.decision, d.status) === 'warn');
  const rows = manual.map((i) => `<li><a href="${i.url}">#${i.number}</a> ${esc(i.title)}</li>`).join('');
  const dec = openDecisions.map((d) => `<li>${d.issue ? `<a href="${issueUrl(m, d.issue)}">#${d.issue}</a> ` : ''}${esc(d.title)}</li>`).join('');
  return {
    count: manual.length + openDecisions.length,
    html: `<section class="card needs"><h3>Waiting on a person <span class="meta">(${manual.length + openDecisions.length})</span></h3>`
      + (rows ? `<details${manual.length <= 5 ? ' open' : ''}><summary>Tasks (${manual.length})</summary><ul>${rows}</ul></details>` : '')
      + (dec ? `<details><summary>Open decisions (${openDecisions.length})</summary><ul>${dec}</ul></details>` : '')
      + (rows || dec ? '' : '<p class="meta">Nothing.</p>') + '</section>',
  };
}

function changedSince(m: GuideModel): string {
  const r = m.report;
  const items = [
    ...r.newDocs.map((d) => `New: <a href="${docPage(d.path)}">${esc(d.title)}</a>`),
    ...r.changedDocs.map((d) => `Changed: <a href="${docPage(d.path)}">${esc(d.title)}</a>`),
    ...r.decisionsMoved.map((d) => `Decision moved: <a href="${issueUrl(m, d.issue)}">#${d.issue}</a> ${esc(d.title)}`),
    ...r.newManualTasks.map((i) => `New task: <a href="${issueUrl(m, i.number)}">#${i.number}</a> ${esc(i.title)}`),
  ];
  const unc = r.uncurated.length ? `<p class="meta"><a href="research.html#uncurated">${r.uncurated.length} doc(s)</a> have no abstract yet.</p>` : '';
  const warn = r.warnings.length ? `<details><summary class="warn">${r.warnings.length} warning(s)</summary><ul>${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></details>` : '';
  return `<section class="card"><h3>Since ${r.since ? esc(r.since.slice(0, 10)) : 'the first build'} <span class="meta">(${items.length})</span></h3>`
    + (items.length ? `<details${items.length <= 5 ? ' open' : ''}><summary>What changed</summary><ul>${items.map((s) => `<li>${s}</li>`).join('')}</ul></details>` : '<p class="meta">Nothing new.</p>')
    + unc + warn + '</section>';
}

export interface TimelineItem { date: string; kind: 'doc' | 'decision' | 'experiment' | 'pr'; html: string; area?: string }

export const TIMELINE_KINDS: Array<{ kind: TimelineItem['kind']; label: string; color: string }> = [
  { kind: 'doc', label: 'research', color: TONE_COLOR.info },
  { kind: 'decision', label: 'decisions', color: TONE_COLOR.warn },
  { kind: 'experiment', label: 'experiments', color: TONE_COLOR.ok },
  { kind: 'pr', label: 'merged PRs', color: 'var(--bar, #91a7ff)' },
];

/** Counts by month and kind, every month in range present (an empty month stays visible). */
function activity(items: TimelineItem[], last = 24) {
  const months = new Map<string, Record<string, number>>();
  for (const i of items) {
    const k = i.date.slice(0, 7);
    const c = months.get(k) ?? {};
    c[i.kind] = (c[i.kind] ?? 0) + 1;
    months.set(k, c);
  }
  if (!months.size) return [];
  const keys = [...months.keys()].sort();
  return monthRange(keys[0], keys.at(-1)!).slice(-last).map((month) => ({ month, counts: months.get(month) ?? {} }));
}

const STACKED = TIMELINE_KINDS.filter((k) => k.kind !== 'pr');
const PR_ROW = TIMELINE_KINDS.find((k) => k.kind === 'pr');
const activityChart = (items: TimelineItem[], last: number, href: (mo: string) => string) =>
  `<div class="months-wrap">${monthsSvg(activity(items, last), STACKED, { href, under: PR_ROW })}</div>`;
const legend = () => `<div class="legend">${STACKED.map((k) => `<span><i style="background:${k.color}"></i>${k.label}</span>`).join('')}${PR_ROW ? `<span><i style="background:${PR_ROW.color}"></i>${PR_ROW.label} (row below, own scale)</span>` : ''}</div>`;

export function renderIndex(m: GuideModel): string {
  const entries = [...m.entries.values()];
  const openIssues = m.tracker.issues.filter((i) => i.state === 'OPEN').length;
  const nd = needsYou(m);
  const epicTotals = m.tracker.epics.reduce((a, e) => {
    const total = e.subTotal || e.boxTotal, done = e.subTotal ? e.subDone : e.boxDone;
    return { done: a.done + done, total: a.total + total };
  }, { done: 0, total: 0 });
  const tile = (href: string, n: number | string, label: string, viz = '') => `<a class="tile" href="${href}"><b>${n}</b><span class="meta">${label}</span>${viz}</a>`;
  const tiles = [
    tile('research.html', entries.length, entries.length === 1 ? 'doc' : 'docs', mix(m.vocab.doc, entries.map((e) => e.status))),
    tile('experiments.html', m.experiments.length, 'experiments', mix(m.vocab.verdict, m.experiments.map((e) => e.verdict), (v) => `experiments.html#v-${v}`)),
    tile('decisions.html', m.data.decisions.length, 'decisions', mix(m.vocab.decision, m.data.decisions.map((d) => d.status))),
    tile('horizon.html#epics', `${epicTotals.done}/${epicTotals.total}`, `epic items done (${m.tracker.epics.length} epics)`, progressSvg(epicTotals.done, epicTotals.total)),
    tile('horizon.html#issues', openIssues, openIssues === 1 ? 'open issue' : 'open issues'),
  ].join('');
  const areas = m.data.areas.map((a) => {
    const docs = entries.filter((e) => e.area === a.id);
    const x = m.experiments.filter((e) => e.area === a.id).length;
    return `<a class="tile" href="research.html#area-${a.id}"><span class="row">${icon(m, 'area', a.id, 'ic lg')}<strong>${esc(a.title)}</strong></span>`
      + `<span class="meta">${plural(docs.length, 'doc')} · ${plural(x, 'experiment')}</span>${mix(m.vocab.doc, docs.map((e) => e.status))}</a>`;
  }).join('');
  const items = timelineItems(m);
  const diagrams = m.diagrams.filter((d) => !d.area).map((d) => `<div class="pic"><h4>${esc(d.title)}</h4><p class="meta">${esc(d.caption)}</p><pre class="mermaid">${esc(d.mermaid)}</pre></div>`).join('');
  const body = `<h1>${esc(m.data.site.title)}</h1>${m.data.site.lede ? `<p class="lede">${esc(m.data.site.lede)}</p>` : ''}`
    + `<div class="grid">${nd.html}${changedSince(m)}</div><div class="tiles" style="margin-top:12px">${tiles}</div>`
    + `<h2>Areas</h2><div class="tiles">${areas}</div>${mixLegend(m.vocab.doc, entries.map((e) => e.status))}`
    + (items.length ? `<h2>Activity</h2>${activityChart(items, 24, (mo) => `timeline.html#m-${mo}`)}${legend()}` : '')
    + (diagrams ? `<h2>In pictures</h2><div class="pics">${diagrams}</div>` : '');
  return page(m, { file: 'index.html', title: m.data.site.title, body, mermaid: !!diagrams });
}

/** An area's diagrams and its charts not shown on a card: the pictures strip above the cards. */
function areaPictures(m: GuideModel, area: string): string {
  const title = (path?: string) => (path ? m.entries.get(path)?.title ?? path : '');
  const from = (path?: string) => (path && m.entries.has(path) ? `<p class="meta">From <a href="#${slugOf(path)}">${esc(title(path))}</a></p>` : '');
  const diagrams = m.diagrams.filter((d) => d.area === area).map((d) =>
    `<div class="pic"><h4>${esc(d.title)}</h4><p class="meta">${esc(d.caption)}</p><pre class="mermaid">${esc(d.mermaid)}</pre>${from(d.doc)}</div>`);
  const charts = m.charts.filter((c) => c.area === area && !(c.doc && m.entries.has(c.doc))).map((c) =>
    `<div class="pic"><h4>${esc(c.title)}</h4>${m.chartHtml.get(c.id) ?? ''}${from(c.doc)}</div>`);
  const all = [...diagrams, ...charts];
  return all.length ? `<div class="pics" id="pics-${area}">${all.join('')}</div>` : '';
}

function areaMedia(a: Area): string {
  if (!a.media.length) return '';
  // Served elsewhere: a picture not deployed yet hides itself rather than showing a broken image.
  return `<div class="media">${a.media.map((x) => {
    const el = x.kind === 'video'
      ? `<video src="${esc(x.src)}" muted loop playsinline autoplay preload="none"${x.poster ? ` poster="${esc(x.poster)}"` : ''} aria-label="${esc(x.alt)}" onerror="this.closest('figure').hidden=true"></video>`
      : `<img src="${esc(x.src)}" alt="${esc(x.alt)}" loading="lazy" onerror="this.closest('figure').hidden=true">`;
    return `<figure>${x.href ? `<a href="${esc(x.href)}" aria-label="${esc(x.alt)}">${el}</a>` : el}<figcaption class="meta">${esc(x.alt)}</figcaption></figure>`;
  }).join('')}</div>`;
}

export function renderResearch(m: GuideModel): string {
  const entries = [...m.entries.values()];
  const sections = m.data.areas.map((a) => {
    const cards = entries.filter((e) => e.area === a.id);
    const pics = areaPictures(m, a.id);
    if (!cards.length && !pics) return '';
    const guide = a.guide ? `<p><a href="${esc(a.guide.url)}">${esc(a.guide.label)}</a></p>` : '';
    return `<details class="area" id="area-${a.id}"><summary><h2>${icon(m, 'area', a.id)}${esc(a.title)} <span class="meta">(${plural(cards.length, 'doc')})</span></h2>`
      + `${mix(m.vocab.doc, cards.map((e) => e.status))}<span class="meta">${esc(a.blurb)}</span></summary>`
      + `${guide}${areaMedia(a)}${pics}<div class="grid">${cards.map((e) => docCard(m, e)).join('')}</div></details>`;
  }).join('');
  const unc = m.report.uncurated.length
    ? `<details id="uncurated" open><summary class="warn">New, needs an abstract (${m.report.uncurated.length})</summary><ul>`
      + m.report.uncurated.map((d) => `<li><a href="${docPage(d.path)}">${esc(d.title)}</a> <span class="meta">${esc(d.path)} · ${esc(d.updated)}</span></li>`).join('') + '</ul></details>'
    : '';
  const toc = m.data.areas.filter((a) => entries.some((e) => e.area === a.id))
    .map((a) => {
      const docs = entries.filter((e) => e.area === a.id);
      const x = m.experiments.filter((e) => e.area === a.id).length;
      return `<a class="tile" href="#area-${a.id}"><span class="row">${icon(m, 'area', a.id)}<strong>${esc(a.title)}</strong></span><span class="meta">${plural(docs.length, 'doc')} · ${plural(x, 'experiment')}</span>${mix(m.vocab.doc, docs.map((e) => e.status))}</a>`;
    }).join('');
  return page(m, { file: 'research.html', title: pageTitle(m, 'Research'), mermaid: m.diagrams.some((d) => d.area), body: `<h1>Research</h1><div class="tiles">${toc}</div>${mixLegend(m.vocab.doc, entries.map((e) => e.status))}${unc}${sections}` });
}

export function renderExperiments(m: GuideModel): string {
  const verdicts = [...new Set([...Object.keys(m.vocab.verdict), ...m.experiments.map((e) => e.verdict)])];
  const filters = verdicts.map((v) => `<label id="v-${esc(v)}"><input type="checkbox" checked data-v="${esc(v)}"> ${badge(v, toneOf(m.vocab.verdict, v))} ${m.experiments.filter((e) => e.verdict === v).length}</label>`).join('');
  const byArea = m.data.areas.map((a) => ({ a, xs: m.experiments.filter((e) => e.area === a.id) })).filter(({ xs }) => xs.length);
  const overview = byArea.map(({ a, xs }) => `<tr><td><a href="#x-${a.id}">${esc(a.title)}</a></td><td style="width:55%">${mix(m.vocab.verdict, xs.map((x) => x.verdict))}</td><td>${xs.length}</td></tr>`).join('');
  const sections = byArea.map(({ a, xs }) => `<h2 id="x-${a.id}">${icon(m, 'area', a.id)}${esc(a.title)}</h2><div class="grid">` + xs.map((e) => `<article class="card x" data-v="${esc(e.verdict)}"><h3>${esc(e.title)}</h3>`
    + `<div class="meta">${badge(e.verdict, toneOf(m.vocab.verdict, e.verdict))} ${esc(e.date ?? '')}${e.source ? ' · from a working note' : ''}</div>`
    + `<p><strong>${esc(e.number)}</strong></p>${e.measure ? measureSvg(e.measure) : ''}<details class="more"><summary>what was done</summary><p>${esc(e.summary)}</p></details><div class="links">`
    + (e.doc && m.disk.has(e.doc) ? `<a href="${docPage(e.doc)}">doc</a>` : '') + ` ${refLinks(m, e)}</div></article>`).join('') + '</div>').join('');
  const js = `<script>document.querySelectorAll('.filters input').forEach(c=>c.addEventListener('change',()=>{const on=[...document.querySelectorAll('.filters input:checked')].map(i=>i.dataset.v);document.querySelectorAll('.x').forEach(x=>x.style.display=on.includes(x.dataset.v)?'':'none')}))</script>`;
  return page(m, { file: 'experiments.html', title: pageTitle(m, 'Experiments'), body: `<h1>Experiments</h1><div class="filters">${filters}</div>`
    + (overview ? `<table><tr><th>Area</th><th>Verdicts</th><th>n</th></tr>${overview}</table>${mixLegend(m.vocab.verdict, m.experiments.map((e) => e.verdict))}` : '') + `${sections}${js}` });
}

function decisionRow(m: GuideModel, d: Decision): string {
  const where = d.path && m.disk.has(d.path) ? `<a href="${docPage(d.path)}">${esc(d.title)}</a>` : d.issue ? `<a href="${issueUrl(m, d.issue)}">${esc(d.title)}</a>` : esc(d.title);
  return `<tr id="d-${esc(d.id)}"><td>${badge(d.status, toneOf(m.vocab.decision, d.status))}</td><td><strong>${where}</strong> ${refLinks(m, { prs: d.prs })}${d.supersededBy ? `<br><span class="meta">superseded by <a href="#d-${esc(d.supersededBy)}">${esc(d.supersededBy)}</a></span>` : ''}</td><td>${brief(d.decided)}</td></tr>`;
}

export function renderDecisions(m: GuideModel): string {
  const adrs = m.data.decisions.filter((d) => d.kind !== 'decision');
  const byIssue = new Map<number, Decision[]>();
  for (const d of m.data.decisions.filter((x) => x.kind === 'decision')) byIssue.set(d.issue ?? 0, [...(byIssue.get(d.issue ?? 0) ?? []), d]);
  const issueBy = new Map(m.tracker.issues.map((i) => [i.number, i]));
  const table = (ds: Decision[]) => `<table class="stack"><tr><th>Status</th><th>What</th><th>Decided</th></tr>${ds.map((d) => decisionRow(m, d)).join('')}</table>`;
  const groups = [...byIssue].map(([n, ds]) => {
    const i = issueBy.get(n);
    const open = ds.filter((d) => toneOf(m.vocab.decision, d.status) === 'warn').length;
    return `<details${open ? ' open' : ''}><summary>${n ? `#${n} ` : ''}${esc(i?.title ?? 'Other decisions')} <span class="meta">(${ds.length}${open ? `, ${open} open` : ''})</span></summary>${mix(m.vocab.decision, ds.map((d) => d.status))}${n ? `<p><a href="${issueUrl(m, n)}">Open the issue</a></p>` : ''}${table(ds)}</details>`;
  }).join('');
  return page(m, { file: 'decisions.html', title: pageTitle(m, 'Decisions'), body: `<h1>Decisions</h1>${mix(m.vocab.decision, m.data.decisions.map((d) => d.status))}${mixLegend(m.vocab.decision, m.data.decisions.map((d) => d.status))}`
    + (adrs.length ? `<h2>Design records and ADRs <span class="meta">(${adrs.length})</span></h2>${table(adrs)}` : '')
    + (groups ? `<h2>Decisions on issues</h2>${groups}` : '') });
}

/** Research, decisions, experiments and merges on one dated line, newest first. */
export function timelineItems(m: GuideModel): TimelineItem[] {
  const items: TimelineItem[] = [];
  for (const e of m.entries.values()) {
    const d = m.disk.get(e.path);
    if (d) items.push({ date: d.created ?? d.updated, kind: 'doc', area: e.area, html: `${d.created ? 'Research' : 'Note'}: <a href="${docPage(e.path)}">${esc(e.title)}</a>` });
  }
  const issueBy = new Map(m.tracker.issues.map((i) => [i.number, i]));
  for (const d of m.data.decisions) {
    const disk = d.path ? m.disk.get(d.path) : undefined;
    const date = d.date ?? disk?.created ?? (d.issue ? issueBy.get(d.issue)?.createdAt.slice(0, 10) : undefined);
    if (date) items.push({ date, kind: 'decision', html: `Decision ${badge(d.status, toneOf(m.vocab.decision, d.status))} <a href="decisions.html#d-${esc(d.id)}">${esc(d.title)}</a>` });
  }
  for (const x of m.experiments) if (x.date) items.push({ date: x.date, kind: 'experiment', area: x.area, html: `Measured ${badge(x.verdict, toneOf(m.vocab.verdict, x.verdict))} <a href="experiments.html#x-${x.area}">${esc(x.title)}</a>: ${esc(x.number)}` });
  for (const p of m.tracker.prs) items.push({ date: p.mergedAt.slice(0, 10), kind: 'pr', html: `Merged <a href="${p.url}">#${p.number}</a> ${esc(p.title)}` });
  return items.sort((a, b) => b.date.localeCompare(a.date));
}

export function renderTimeline(m: GuideModel): string {
  const items = timelineItems(m);
  const filters = TIMELINE_KINDS.map(({ kind, label }) => `<label><input type="checkbox" data-k="${kind}"${kind === 'pr' ? '' : ' checked'}> ${label} (${items.filter((i) => i.kind === kind).length})</label>`).join('');
  const months = new Map<string, TimelineItem[]>();
  for (const i of items) months.set(i.date.slice(0, 7), [...(months.get(i.date.slice(0, 7)) ?? []), i]);
  const body = [...months].map(([month, is], n) => {
    const counts = TIMELINE_KINDS.map(({ kind, label }) => [is.filter((i) => i.kind === kind).length, label] as const).filter(([c]) => c).map(([c, l]) => `${c} ${l}`).join(', ');
    return `<details id="m-${month}"${n < 2 ? ' open' : ''}><summary>${month} <span class="meta">(${counts})</span></summary><ul class="tl">`
      + is.map((i) => `<li class="k-${i.kind}" data-k="${i.kind}"${i.kind === 'pr' ? ' style="display:none"' : ''}><span class="when">${i.date}</span>${i.html}</li>`).join('') + '</ul></details>';
  }).join('');
  const js = `<script>const f=()=>{const on=[...document.querySelectorAll('.filters input:checked')].map(i=>i.dataset.k);document.querySelectorAll('.tl li').forEach(l=>l.style.display=on.includes(l.dataset.k)?'':'none')};document.querySelectorAll('.filters input').forEach(c=>c.addEventListener('change',f));`
    + '</script>';
  return page(m, { file: 'timeline.html', title: pageTitle(m, 'Timeline'), body: `<h1>Timeline</h1>${activityChart(items, 36, (mo) => `#m-${mo}`)}${legend()}<div class="filters">${filters}</div>${body}${js}` });
}

function themeOf(m: GuideModel, i: Issue): string {
  const t = i.title.toLowerCase();
  return m.data.themes.find((th) => th.labels?.some((l) => i.labels.includes(l)) || th.keywords.some((k) => t.includes(k.toLowerCase())))?.id ?? 'other';
}

export function renderHorizon(m: GuideModel): string {
  const nd = needsYou(m);
  const epics = m.tracker.epics.map((e) => {
    const total = e.subTotal || e.boxTotal, done = e.subTotal ? e.subDone : e.boxDone;
    return `<article class="card"><h3>${icon(m, 'epic', String(e.number))}<span><a href="${e.url}">#${e.number}</a> ${esc(e.title)}</span></h3>`
      + `<div class="meta">${badge(e.state === 'OPEN' ? 'open' : 'closed', e.state === 'OPEN' ? 'warn' : 'ok')} ${total ? `${done} of ${total} ${e.subTotal ? 'sub-issues' : 'items'} done` : 'no checklist'}</div>`
      + progressSvg(done, total) + '</article>';
  }).join('');
  const open = m.tracker.issues.filter((i) => i.state === 'OPEN' && !i.labels.includes('manual-task'));
  const themes = [...m.data.themes, { id: 'other', title: 'Everything else', keywords: [] as string[] }]
    .map((th) => ({ th, is: open.filter((i) => themeOf(m, i) === th.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) }))
    .filter(({ is }) => is.length);
  const themeBars = themes.length
    ? `${(() => {
      const max = Math.max(...themes.map(({ is }) => is.length));
      return `<table>${themes.map(({ th, is }) => `<tr><td><a href="#t-${esc(th.id)}">${esc(th.title)}</a></td><td style="width:55%"><svg viewBox="0 0 100 8" width="100%" height="8" preserveAspectRatio="none" role="img" aria-label="${is.length} open"><rect width="${((100 * is.length) / max).toFixed(1)}" height="8" rx="2" fill="var(--bar, #91a7ff)"/></svg></td><td>${is.length}</td></tr>`).join('')}</table>`;
    })()}`
    : '';
  const lists = themes.map(({ th, is }) => `<details id="t-${esc(th.id)}"><summary>${esc(th.title)} <span class="meta">(${is.length})</span></summary><ul>${is.map((i) => `<li><a href="${i.url}">#${i.number}</a> ${esc(i.title)} <span class="meta">${i.updatedAt.slice(0, 10)}</span></li>`).join('')}</ul></details>`).join('');
  const disc = m.tracker.discussions.map((d) => `<article class="card"><h3><a href="${d.url}">#${d.number}</a> ${esc(d.title)}</h3><div class="meta">${d.comments} comments · ${d.updatedAt.slice(0, 10)}</div>${d.excerpt ? `<details class="more"><summary>excerpt</summary><p>${esc(d.excerpt)}</p></details>` : ''}</article>`).join('');
  const ideas = m.ideas.map((i) => `<tr><td>${esc(i.title)}</td><td>${esc(i.summary)}</td><td>${i.issue ? refLinks(m, { issues: [i.issue] }) : '<span class="warn">untracked</span>'}</td></tr>`).join('');
  return page(m, { file: 'horizon.html', title: pageTitle(m, 'Horizon'), body: `<h1>Horizon</h1>`
    + `<div id="needs">${nd.html}</div>`
    + (epics ? `<h2 id="epics">Epics</h2><div class="grid">${epics}</div>` : '')
    + `<h2 id="issues">Open issues by theme <span class="meta">(${open.length})</span></h2>${themeBars}${lists}`
    + (disc ? `<h2>Discussions</h2><div class="grid">${disc}</div>` : '')
    + (ideas ? `<h2>Ideas</h2><details><summary>${m.ideas.length} ideas</summary><table class="stack"><tr><th>Idea</th><th>What</th><th>Tracked</th></tr>${ideas}</table></details>` : '') });
}

/** Heading ids by GitHub's rule, so a `#section` link written for GitHub lands here too; a repeated heading gets `-1`, `-2`. (A letter written as a named reference, `&eacute;`, is left out.) */
function headingIds(): (text: string) => string {
  const seen = new Map<string, number>();
  return (text) => {
    const slug = text.toLowerCase().replace(/[^\p{Alphabetic}\p{M}\p{Nd}\p{Pc}\- ]/gu, '').replace(/ /g, '-');
    let id = slug;
    while (seen.has(id)) {
      const n = seen.get(slug)! + 1;
      seen.set(slug, n);
      id = `${slug}-${n}`;
    }
    seen.set(id, 0);
    return id;
  };
}

/** What a character reference stands for, as far as a heading id is concerned: a letter by its number, else nothing. */
const unescapeRefs = (s: string) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|[a-z]\w+);/gi, (_, dec?: string, hex?: string) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  return code && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});

/** The words of a heading: no tags, comments or images; code as it is written. */
const headingText = (tokens: Token[]): string => tokens.map((t) => {
  if (t.type === 'html' || t.type === 'image') return '';
  if ('tokens' in t && t.tokens) return headingText(t.tokens);
  const text = (t as Tokens.Text).text ?? '';
  return t.type === 'text' ? unescapeRefs(text) : text;
}).join('');

/** A doc's reading page: its Markdown rendered, links into the repo rewritten to the source or to the guide's own page. */
export function renderDoc(m: GuideModel, d: DiskDoc, markdown: string): string {
  const marked = new Marked({ gfm: true });
  const idOf = headingIds();
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const id = idOf(headingText(tokens));
        return `<h${depth}${id ? ` id="${esc(id)}"` : ''}>${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
    },
    walkTokens(token) {
      if (token.type !== 'link' && token.type !== 'image') return;
      const href = token.href;
      if (/^([a-z][a-z0-9+.-]*:|#)/i.test(href) || d.isPrivate) return;
      const base = d.path.split('/').slice(0, -1);
      const [target, hash] = href.split('#');
      const parts = [...base];
      for (const seg of target.split('/')) seg === '..' ? parts.pop() : seg && seg !== '.' && parts.push(seg);
      const repoPath = parts.join('/');
      token.href = m.disk.has(repoPath) && token.type === 'link'
        ? `../${docPage(repoPath)}${hash ? `#${hash}` : ''}`
        : `${m.tracker.web}/${token.type === 'image' ? 'raw' : 'blob'}/HEAD/${repoPath}${hash ? `#${hash}` : ''}`;
    },
  });
  const e = m.entries.get(d.path);
  const figs = (m.figures.get(d.path) ?? []).filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f));
  const head = `${e ? `<p>${icon(m, 'doc', d.path, 'ic lg')}</p>` : ''}<p class="meta">${e ? badge(e.status, toneOf(m.vocab.doc, e.status)) : ''}${esc(d.path)} · ${esc(d.updated)} · `
    + (d.isPrivate ? 'private working note' : `<a href="${blob(m, d.path)}">source</a>`) + (e ? ` · <a href="../research.html#${slugOf(d.path)}">its card</a>` : '') + '</p>';
  const gallery = figs.length ? `<h2>Figures</h2><div class="gallery">${figs.map((f) => `<a href="../${f}"><img src="../${f}" alt="" loading="lazy"></a>`).join('')}</div>` : '';
  return page(m, { file: '', title: pageTitle(m, d.title), depth: 1, body: `${head}<article class="doc">${marked.parse(markdown) as string}</article>${gallery}` });
}

/** The site's summary pages (every page but the per-doc ones). */
export function renderPages(m: GuideModel): Record<string, string> {
  return {
    'index.html': renderIndex(m),
    'research.html': renderResearch(m),
    'experiments.html': renderExperiments(m),
    'decisions.html': renderDecisions(m),
    'timeline.html': renderTimeline(m),
    'horizon.html': renderHorizon(m),
  };
}
