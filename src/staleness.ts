/**
 * The staleness report: what changed since the last build, and what the curation file
 * does not cover yet. Printed by every build (and with `--json` as data), and shown on
 * the overview, so a new doc or a moved decision is visible the day it lands.
 *
 * The state is the previous build's snapshot (doc hashes, decision issues' update
 * times, the manual-task set, the build history the rebuild policy reads), kept in the
 * guide's home, never in a repo.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Decision, DocEntry } from './schema.js';
import type { DateCache, DiskDoc, TrackerData } from './sources.js';
import type { BuildRecord } from './policy.js';

export interface GuideState {
  builtAt?: string;
  docs: Record<string, string>;
  decisionIssues: Record<string, string>;
  manualTasks: number[];
  /** Git dates by content hash (see `repoDocs`). */
  dates: DateCache;
  /** The input key of each written page, for incremental builds. */
  pages: Record<string, string>;
  /** Every build, newest last (trimmed to the last 50). */
  builds: BuildRecord[];
  /** A request the policy deferred, still waiting for its window. */
  pending?: { since: string; reason: string };
  /** Where the guide was last published. */
  published?: { url: string; id?: string };
}

export interface StaleReport {
  since?: string;
  newDocs: DiskDoc[];
  changedDocs: DiskDoc[];
  uncurated: DiskDoc[];
  missing: DocEntry[];
  decisionsMoved: Array<{ issue: number; title: string }>;
  newManualTasks: Array<{ number: number; title: string }>;
  /** The tracker's warnings (a cache fallback, a list at its limit) and the build's own (icons, shared page addresses). */
  warnings: string[];
}

export const emptyState = (): GuideState => ({ docs: {}, decisionIssues: {}, manualTasks: [], dates: {}, pages: {}, builds: [] });

export function readState(path: string): GuideState {
  if (!existsSync(path)) return emptyState();
  return { ...emptyState(), ...JSON.parse(readFileSync(path, 'utf8')) };
}

export function writeState(path: string, state: GuideState): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ ...state, builds: state.builds.slice(-50) }, null, 2));
}

export function staleness(
  prev: GuideState,
  { disk, entries, decisions, tracker, ignore, now = new Date() }: {
    disk: DiskDoc[]; entries: DocEntry[]; decisions: Decision[]; tracker: TrackerData; ignore: string[]; now?: Date;
  },
): { report: StaleReport; next: GuideState } {
  const curated = new Set([...entries.map((e) => e.path), ...decisions.flatMap((d) => (d.path ? [d.path] : []))]);
  const onDisk = new Set(disk.map((d) => d.path));
  const firstBuild = !prev.builtAt;
  const issueBy = new Map(tracker.issues.map((i) => [i.number, i]));
  const decisionIssues = [...new Set(decisions.flatMap((d) => (d.issue ? [d.issue] : [])))];
  const manual = tracker.issues.filter((i) => i.state === 'OPEN' && i.labels.includes('manual-task'));

  const report: StaleReport = {
    since: prev.builtAt,
    newDocs: firstBuild ? [] : disk.filter((d) => !(d.path in prev.docs)),
    changedDocs: disk.filter((d) => d.path in prev.docs && prev.docs[d.path] !== d.hash),
    uncurated: disk.filter((d) => !curated.has(d.path) && !ignore.some((p) => d.path.startsWith(p))),
    missing: entries.filter((e) => !onDisk.has(e.path)),
    decisionsMoved: firstBuild ? [] : decisionIssues.flatMap((n) => {
      const i = issueBy.get(n);
      return i && prev.decisionIssues[n] && prev.decisionIssues[n] !== i.updatedAt ? [{ issue: n, title: i.title }] : [];
    }),
    newManualTasks: firstBuild ? [] : manual.filter((i) => !prev.manualTasks.includes(i.number)).map(({ number, title }) => ({ number, title })),
    warnings: [...tracker.warnings],
  };
  const next: GuideState = {
    ...prev,
    builtAt: now.toISOString(),
    docs: Object.fromEntries(disk.map((d) => [d.path, d.hash])),
    decisionIssues: Object.fromEntries(decisionIssues.flatMap((n) => {
      const i = issueBy.get(n);
      return i ? [[String(n), i.updatedAt]] : [];
    })),
    manualTasks: manual.map((i) => i.number),
  };
  return { report, next };
}

/** The report as terminal lines. */
export function reportLines(r: StaleReport): string[] {
  const lines: string[] = [`Staleness report (since ${r.since ?? 'the first build'}):`];
  const section = (title: string, items: string[]) => {
    if (items.length) lines.push(`  ${title} (${items.length}):`, ...items.map((s) => `    - ${s}`));
  };
  section('NEW docs', r.newDocs.map((d) => d.path));
  section('CHANGED docs (re-check the abstract)', r.changedDocs.map((d) => d.path));
  section('UNCURATED docs (add an entry to the curation file, or private.json for a private doc)', r.uncurated.map((d) => `${d.path}  "${d.title}"`));
  section('MISSING docs (an entry whose file is gone)', r.missing.map((e) => e.path));
  section('DECISION issues updated (re-check the status)', r.decisionsMoved.map((d) => `#${d.issue} ${d.title}`));
  section('NEW manual-task issues', r.newManualTasks.map((i) => `#${i.number} ${i.title}`));
  section('WARNINGS', r.warnings);
  if (lines.length === 1) lines.push('  nothing new; the curation covers every doc.');
  return lines;
}

/** The report as data (`--json`): paths and numbers only. */
export function reportJson(r: StaleReport) {
  return {
    since: r.since ?? null,
    new: r.newDocs.map((d) => d.path),
    changed: r.changedDocs.map((d) => d.path),
    uncurated: r.uncurated.map((d) => ({ path: d.path, title: d.title })),
    missing: r.missing.map((e) => e.path),
    decisionsMoved: r.decisionsMoved,
    newManualTasks: r.newManualTasks,
    warnings: r.warnings,
  };
}
