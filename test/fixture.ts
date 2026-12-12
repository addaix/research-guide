/** A synthetic host repo (docs, curation file, git history) and a fake tracker, for the tests. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Tracker, TrackerData } from '../src/sources.js';

export const CURATION = {
  site: { title: 'Demo research guide', lede: 'What the demo project measured and decided.' },
  repo: 'acme/demo',
  areas: [
    { id: 'timing', title: 'Timing', blurb: 'How fast things respond.' },
    { id: 'data', title: 'Data', blurb: 'What the models learn from.' },
  ],
  docs: [
    { path: 'docs/research/latency.md', title: 'Latency budget', area: 'timing', status: 'current', abstract: 'Where the milliseconds go. The camera dominates; the rest is small.', numbers: ['camera 33 ms', 'render 4 ms', 'audio 6 ms'], issues: [3], prs: [7] },
    { path: 'docs/design/adr-001.md', title: 'ADR 1: one store', area: 'data', status: 'design-record', abstract: 'One store for every recording.' },
  ],
  experiments: [
    { id: 'x1', title: 'Onset F1', area: 'timing', verdict: 'positive', number: 'F1 0.91', summary: 'Measured on the test set.', measure: { value: 0.91, label: 'F1', better: 'higher', threshold: { value: 0.85, label: 'target' } }, date: '2026-11-02' },
    { id: 'x2', title: 'Bigger model', area: 'data', verdict: 'negative', number: '+0.2% for 3x cost', summary: 'Not worth it.', date: '2026-11-20' },
  ],
  decisions: [
    { id: 'adr-1', title: 'One store', kind: 'adr', status: 'accepted', decided: 'One store for every recording.', path: 'docs/design/adr-001.md' },
    { id: 'd-cache', title: 'Cache the camera frames?', kind: 'decision', status: 'open', decided: 'Not yet.', issue: 5 },
  ],
  themes: [{ id: 'perf', title: 'Performance', keywords: ['latency', 'slow'] }],
  epics: [10],
  discussions: [],
  charts: [{ id: 'c1', title: 'Latency by stage', caption: 'From the latency doc.', area: 'timing', doc: 'docs/research/latency.md', unit: 'ms', data: [{ key: 'camera', value: 33 }, { key: 'audio', value: 6 }, { key: 'render', value: 4 }] }],
  diagrams: [{ id: 'g1', title: 'Pipeline', caption: 'Camera to sound.', mermaid: 'graph LR; camera-->model-->sound' }],
  ignoreDocs: ['docs/drafts/'],
};

export function makeRepo(files: Record<string, string> = {}, curation: object = CURATION): { root: string; home: string } {
  const base = mkdtempSync(join(tmpdir(), 'rg-'));
  const root = join(base, 'repo');
  const home = join(base, 'home');
  const all: Record<string, string> = {
    'docs/research/latency.md': '# Latency budget\n\nThe camera dominates. See [the ADR](../design/adr-001.md).\n',
    'docs/design/adr-001.md': '# ADR 1: one store\n\nWe keep one store.\n',
    'docs/research/new-idea.md': '# A new idea\n\nNot curated yet.\n',
    'docs/drafts/wip.md': '# Work in progress\n',
    'docs/research-guide.json': JSON.stringify(curation, null, 2),
    ...files,
  };
  for (const [rel, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_DATE: '2026-11-01T10:00:00Z', GIT_COMMITTER_DATE: '2026-11-01T10:00:00Z' } });
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'docs');
  return { root, home };
}

export const TRACKER_DATA: TrackerData = {
  repo: 'acme/demo', web: 'https://github.com/acme/demo', fetchedAt: '2026-12-01T00:00:00.000Z', warnings: [],
  issues: [
    { number: 3, title: 'Latency too high on old phones', state: 'OPEN', url: 'https://github.com/acme/demo/issues/3', labels: [], createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' },
    { number: 5, title: 'Decide: cache the camera frames', state: 'OPEN', url: 'https://github.com/acme/demo/issues/5', labels: ['decision'], createdAt: '2026-10-05T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z' },
    { number: 6, title: 'Record the calibration video', state: 'OPEN', url: 'https://github.com/acme/demo/issues/6', labels: ['manual-task'], createdAt: '2026-10-06T00:00:00Z', updatedAt: '2026-11-03T00:00:00Z' },
  ],
  prs: [{ number: 7, title: 'Faster camera path', mergedAt: '2026-11-10T00:00:00Z', url: 'https://github.com/acme/demo/pull/7' }],
  epics: [{ number: 10, title: 'First instrument', state: 'OPEN', url: 'https://github.com/acme/demo/issues/10', updatedAt: '2026-11-01T00:00:00Z', subTotal: 4, subDone: 3, boxTotal: 0, boxDone: 0 }],
  discussions: [],
};

/** A tracker that returns fixed data and counts its calls. */
export function fakeTracker(data: TrackerData = TRACKER_DATA): Tracker & { calls: number } {
  const t = {
    calls: 0,
    fetch() { t.calls += 1; return { ...data, fetchedAt: new Date().toISOString() }; },
  };
  return t;
}
