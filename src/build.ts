/**
 * Build a guide: ask the rebuild policy, then read the docs, the curation and the
 * tracker, render the site incrementally into the guide's home, and record the build.
 *
 * Every mechanism is one argument with a working default: `policy` (throttled, from the
 * settings), `tracker` (gh), `icons` (sigilsmith), `render` (the static pages) and
 * `enrichers` (none; an enricher that calls a model reports its tokens). Publishing is
 * a separate step (`publish.ts`).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { loadConfig, type ConfigOptions, type GuideConfig } from './config.js';
import { esc, renderChart } from './charts.js';
import { noIcons, sigilIcons, type IconSource } from './icons.js';
import { policyFor, startMeasure, type BuildRecord, type Decision, type RebuildPolicy } from './policy.js';
import { CSS, docPage, iconKey, renderDoc, renderPages, slugOf, type GuideModel, type IconKind } from './render.js';
import { GuideDataSchema, PrivateDataSchema, vocabsOf, type DocEntry, type GuideData, type PrivateData } from './schema.js';
import { ghTracker, loadTracker, privateDocs, repoDocs, resolveDocPath, type DiskDoc, type Tracker } from './sources.js';
import { readState, reportLines, staleness, writeState, type GuideState, type StaleReport } from './staleness.js';

/** Bump when the page markup or the choice of a page's doc changes, so incremental builds re-render every doc page (a CSS change is caught by itself). */
export const RENDER_VERSION = '4';

export type Enricher = (model: GuideModel, ctx: { addTokens(n: number): void }) => void | Promise<void>;

export interface BuildOptions extends ConfigOptions {
  offline?: boolean;
  /** Rebuild whatever the policy says. */
  force?: boolean;
  policy?: RebuildPolicy;
  tracker?: Tracker;
  icons?: IconSource;
  render?: (m: GuideModel) => Record<string, string>;
  enrichers?: Enricher[];
  now?: Date;
}

export interface BuildResult {
  status: 'built' | 'deferred' | 'skipped';
  decision: Decision;
  cfg: GuideConfig;
  state: GuideState;
  report?: StaleReport;
  record?: BuildRecord;
  lines: string[];
}

function parseJson<T>(path: string, schema: { safeParse(x: unknown): { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } }): T {
  const parsed = schema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) {
    const where = parsed.error.issues.slice(0, 8).map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n');
    throw new Error(`${path} does not match the research-guide schema:\n${where}`);
  }
  return parsed.data;
}

export const loadGuideData = (path: string): GuideData => parseJson(path, GuideDataSchema);
export const loadPrivate = (path: string): PrivateData =>
  existsSync(path) ? parseJson(path, PrivateDataSchema) : PrivateDataSchema.parse({});

const keyOf = (...parts: unknown[]) => createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 16);
const withoutFooter = (html: string) => html.replace(/<footer>[\s\S]*?<\/footer>/, '');

/** Copy each doc's figures into the site (`fig/<doc slug>/<name>`) and return their site paths. */
function copyFigures(entries: DocEntry[], cfg: GuideConfig): Map<string, string[]> {
  const figures = new Map<string, string[]>();
  for (const e of entries) {
    const files = (e.figures ?? []).flatMap((f) => {
      const src = resolveDocPath(f, cfg.repoRoot, cfg.privateRoots);
      if (!src || !existsSync(src) || !/\.(png|jpe?g|webp|gif|svg)$/i.test(src)) return [];
      const rel = `fig/${slugOf(e.path)}/${basename(src)}`;
      mkdirSync(dirname(join(cfg.out, rel)), { recursive: true });
      copyFileSync(src, join(cfg.out, rel));
      return [rel];
    });
    if (files.length) figures.set(e.path, files);
  }
  return figures;
}

/** Docs whose paths differ only in what an address drops (`a-b.md`, `a/b.md`) share one page; so do two that differ only in case, on a disk that ignores it. */
function sharedPages(docs: DiskDoc[]): string[] {
  const byPage = new Map<string, string[]>();
  for (const path of new Set(docs.map((d) => d.path))) {
    const page = docPage(path).toLowerCase();
    byPage.set(page, [...(byPage.get(page) ?? []), path]);
  }
  return [...byPage].filter(([, paths]) => paths.length > 1)
    .map(([page, paths]) => `${paths.join(', ')} have one page address (${page}, letter case aside), so only the first may have a page: rename all but one (an address keeps only the letters a to z and digits of a path)`);
}

/** The docs that get a page: the first of each address, so that the same one is shown at every build. */
function shownDocs(docs: DiskDoc[], ignoresCase: boolean): DiskDoc[] {
  const byPage = new Map<string, DiskDoc>();
  for (const d of docs) {
    const page = ignoresCase ? docPage(d.path).toLowerCase() : docPage(d.path);
    if (!byPage.has(page)) byPage.set(page, d);
  }
  return [...byPage.values()];
}

async function drawIcons(source: IconSource, items: Array<{ kind: IconKind; id: string; title: string }>, warnings: string[]): Promise<Map<string, string>> {
  const icons = new Map<string, string>();
  try {
    for (const it of items) icons.set(iconKey(it.kind, it.id), await source(it));
  } catch (e) {
    warnings.push(`icons were not drawn: ${(e as Error).message.split('\n')[0]}`);
  }
  return icons;
}

export async function build(opts: BuildOptions = {}): Promise<BuildResult> {
  const cfg = loadConfig(opts);
  const now = opts.now ?? new Date();
  const prev = readState(cfg.statePath);
  const policy = opts.policy ?? policyFor(cfg.settings);
  const decision = policy({ now, history: prev.builds, force: !!opts.force, pending: prev.pending });
  if (decision.action !== 'rebuild') {
    const state = decision.action === 'defer'
      ? { ...prev, pending: prev.pending ?? { since: now.toISOString(), reason: decision.reason } }
      : prev;
    writeState(cfg.statePath, state);
    const when = decision.action === 'defer' ? ` Next due ${decision.nextDue}.` : '';
    return { status: decision.action === 'defer' ? 'deferred' : 'skipped', decision, cfg, state, lines: [`Not rebuilt: ${decision.reason}.${when}`] };
  }

  const measure = startMeasure();
  const phases: Record<string, number> = {};
  let mark = performance.now();
  const lap = (name: string) => { const t = performance.now(); phases[name] = Math.round(t - mark); mark = t; };
  const data = loadGuideData(cfg.curationPath);
  const priv = loadPrivate(cfg.privateDataPath);
  const dates = { ...prev.dates };
  const disk = [...repoDocs(cfg.repoRoot, cfg.docsRoots, dates), ...privateDocs(cfg.privateRoots)];
  lap('docs');
  const { data: tracker, fetched } = loadTracker(opts.tracker ?? ghTracker(), cfg.trackerCachePath,
    { repo: cfg.repo, epics: data.epics, discussions: data.discussions },
    { offline: opts.offline, maxAgeMinutes: cfg.settings.trackerMaxAgeMinutes, now });
  lap('tracker');
  const entries = [...data.docs, ...priv.docs];
  const { report, next } = staleness(prev, {
    disk, entries, decisions: data.decisions, tracker, ignore: [...data.ignoreDocs, ...priv.ignoreDocs], now,
  });
  report.warnings.push(...sharedPages(disk));

  mkdirSync(join(cfg.out, 'doc'), { recursive: true });
  const charts = [...data.charts, ...priv.charts];
  const experiments = [...data.experiments, ...priv.experiments];
  const iconItems = [
    ...data.areas.map((a) => ({ kind: 'area' as const, id: a.id, title: a.title })),
    ...entries.map((e) => ({ kind: 'doc' as const, id: e.path, title: e.title })),
    ...tracker.epics.map((e) => ({ kind: 'epic' as const, id: String(e.number), title: e.title })),
  ];
  const model: GuideModel = {
    data, vocab: vocabsOf(data), tracker, report,
    entries: new Map(entries.map((e) => [e.path, e])),
    experiments,
    ideas: [...data.ideas, ...priv.ideas],
    disk: new Map(disk.map((d) => [d.path, d])),
    charts,
    chartHtml: new Map(charts.map((c) => [c.id, `<figure>${renderChart(c, cfg.repoRoot)}<figcaption class="meta">${esc(c.caption)}</figcaption></figure>`])),
    diagrams: [...data.diagrams, ...priv.diagrams],
    links: priv.links,
    figures: copyFigures(entries, cfg),
    icons: await drawIcons(opts.icons ?? (await sigilIcons().catch((e: Error) => {
      report.warnings.push(`icons were not drawn: ${e.message.split('\n')[0]}`);
      return noIcons;
    })), iconItems, report.warnings),
    builtAt: next.builtAt!,
  };
  lap('icons');
  for (const enrich of opts.enrichers ?? []) await enrich(model, measure);
  lap('enrich');

  const pages: Record<string, string> = {};
  let written = 0, kept = 0;
  const put = (rel: string, key: string, html: () => string) => {
    pages[rel] = key;
    if (prev.pages[rel] === key && existsSync(join(cfg.out, rel))) { kept += 1; return; }
    writeFileSync(join(cfg.out, rel), html());
    written += 1;
  };
  const rendered = Object.entries((opts.render ?? renderPages)(model));
  const shown = shownDocs(disk, existsSync(join(cfg.out, 'DOC')));
  // A doc that left the disk takes its page with it. This comes before the pages are written: on a disk
  // that ignores case, a page written under a new spelling would land in the old file and go with it.
  const live = new Set([...rendered.map(([rel]) => rel), ...shown.map((d) => docPage(d.path))]);
  for (const f of readdirSync(join(cfg.out, 'doc'), { withFileTypes: true })) if (f.isFile() && !live.has(`doc/${f.name}`)) rmSync(join(cfg.out, 'doc', f.name));
  for (const [rel, html] of rendered) put(rel, keyOf(RENDER_VERSION, withoutFooter(html)), () => html);
  const allPaths = [...model.disk.keys()].sort();
  for (const d of shown) {
    const e = model.entries.get(d.path);
    const key = keyOf(RENDER_VERSION, CSS, d.path, d.hash, e ?? null, allPaths, tracker.web, data.site.title, model.icons.get(iconKey('doc', d.path)) ?? '', model.figures.get(d.path) ?? []);
    put(docPage(d.path), key, () => renderDoc(model, d, readFileSync(d.abs, 'utf8')));
  }
  lap('render');
  const m = measure.stop();
  const record: BuildRecord = { at: now.toISOString(), ...m, written, kept, trackerFetched: fetched, forced: !!opts.force, phases };
  const state: GuideState = { ...next, dates, pages, builds: [...prev.builds, record], pending: undefined };
  writeState(cfg.statePath, state);
  const cost = `Built in ${(m.wallMs / 1000).toFixed(1)} s (cpu ${(m.cpuMs / 1000).toFixed(1)} s, ${m.tokens} tokens): ${written} pages written, ${kept} unchanged; tracker ${fetched ? 'fetched' : `from cache (${tracker.fetchedAt.slice(0, 16)}Z)`}; ${Object.entries(phases).filter(([, ms]) => ms >= 50).map(([k, ms]) => `${k} ${(ms / 1000).toFixed(1)} s`).join(', ') || 'every phase under 0.1 s'}. Why: ${decision.reason}.`;
  return { status: 'built', decision, cfg, state, report, record, lines: [...reportLines(report), cost] };
}
