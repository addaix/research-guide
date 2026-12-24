import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { aggregate, parseCsv } from '../src/charts.js';
import { checkCuration } from '../src/check.js';
import { slugFromRemote } from '../src/config.js';
import { never, policyFor, throttled, type BuildRecord } from '../src/policy.js';
import { annalsArgs, annalsPublisher } from '../src/publish.js';
import { ghTracker, loadTracker, type TrackerData } from '../src/sources.js';
import { CURATION, makeRepo, TRACKER_DATA } from './fixture.js';

const rec = (at: string, wallMs: number, tokens = 0): BuildRecord => ({ at, wallMs, cpuMs: wallMs, tokens, written: 1, kept: 0, trackerFetched: true, forced: false });
const now = new Date('2026-12-12T12:00:00Z');

describe('throttled policy', () => {
  const p = throttled({ maxPerDay: 2, cheapSeconds: 20 });
  it('rebuilds on the first build, when forced, and whenever builds are cheap', () => {
    expect(p({ now, history: [], force: false }).action).toBe('rebuild');
    const cheap = Array.from({ length: 10 }, (_, i) => rec(`2026-12-12T0${i}:00:00Z`, 3000));
    expect(p({ now, history: cheap, force: false })).toMatchObject({ action: 'rebuild', reason: expect.stringMatching(/^cheap/) });
    const slow = [rec('2026-12-12T01:00:00Z', 60_000), rec('2026-12-12T02:00:00Z', 60_000)];
    expect(p({ now, history: slow, force: true }).action).toBe('rebuild');
  });
  it('counts model tokens as cost even when the build was quick', () => {
    const quickButPaid = [rec('2026-12-12T01:00:00Z', 2000, 5000), rec('2026-12-12T02:00:00Z', 2000, 5000)];
    expect(p({ now, history: quickButPaid, force: false }).action).toBe('defer');
  });
  it('allows maxPerDay costly builds per rolling 24 hours, then defers to when the oldest leaves the window', () => {
    expect(p({ now, history: [rec('2026-12-11T09:00:00Z', 60_000), rec('2026-12-12T01:00:00Z', 60_000)], force: false }).action).toBe('rebuild');
    const d = p({ now, history: [rec('2026-12-12T01:00:00Z', 60_000), rec('2026-12-12T02:00:00Z', 60_000)], force: false });
    expect(d).toEqual({ action: 'defer', reason: expect.any(String), nextDue: '2026-12-13T01:00:00.000Z' });
  });
  it('names the moment the call can go through, also when cheap builds overfilled the window', () => {
    const history = [...Array.from({ length: 10 }, (_, i) => rec(`2026-12-12T0${i}:00:00Z`, 3000)), rec('2026-12-12T10:00:00Z', 60_000)];
    const d = p({ now, history, force: false });
    expect(d).toMatchObject({ action: 'defer', nextDue: '2026-12-13T09:00:00.000Z' });
    const at = (iso: string) => p({ now: new Date(iso), history, force: false }).action;
    expect([at('2026-12-13T08:59:59Z'), at('2026-12-13T09:00:00Z')]).toEqual(['defer', 'rebuild']);
  });
  it('finds that moment in a history that is out of order', () => {
    const one = throttled({ maxPerDay: 1, cheapSeconds: 0 });
    expect(one({ now, history: [rec('2026-12-12T09:00:00Z', 60_000), rec('2026-12-12T01:00:00Z', 60_000)], force: false })).toMatchObject({ action: 'defer', nextDue: '2026-12-13T09:00:00.000Z' });
  });
  it('skips with a limit of 0, whatever the window holds', () => {
    const none = throttled({ maxPerDay: 0, cheapSeconds: 0 });
    for (const at of ['2026-12-01T01:00:00Z', '2026-12-12T01:00:00Z']) {
      expect(none({ now, history: [rec(at, 60_000)], force: false })).toMatchObject({ action: 'skip', reason: expect.stringContaining('limit of 0') });
      expect(none({ now, history: [rec(at, 60_000)], force: true }).action).toBe('rebuild');
    }
  });
  it('is chosen by name from the settings', () => {
    expect(policyFor({ policy: 'never', maxPerDay: 2, cheapSeconds: 20 })).toBe(never);
    expect(policyFor({ policy: 'always', maxPerDay: 0, cheapSeconds: 0 })({ now, history: [], force: false }).action).toBe('rebuild');
    expect(never({ now, history: [], force: true }).action).toBe('rebuild');
  });
});

describe('check', () => {
  const write = (data: object) => {
    const p = join(mkdtempSync(join(tmpdir(), 'rgc-')), 'guide.json');
    writeFileSync(p, JSON.stringify(data));
    return p;
  };
  it('passes the fixture', () => {
    const { root } = makeRepo();
    expect(checkCuration(join(root, 'docs/research-guide.json'), { repoRoot: root }).filter((p) => p.level === 'error')).toEqual([]);
  });
  it('names unknown areas, statuses and docs, duplicate ids and a dangling supersededBy', () => {
    const bad = structuredClone(CURATION) as typeof CURATION & { decisions: Array<Record<string, unknown>> };
    bad.docs[0].area = 'nowhere';
    bad.docs[1].status = 'maybe';
    bad.experiments[1].id = 'x1';
    (bad.charts[0] as { doc: string }).doc = 'docs/missing.md';
    bad.decisions[0].supersededBy = 'adr-9';
    const msgs = checkCuration(write(bad)).map((p) => `${p.where.split(':').pop()} ${p.message}`);
    expect(msgs).toEqual(expect.arrayContaining([
      expect.stringMatching(/docs\.0\.area unknown area "nowhere"/),
      expect.stringMatching(/docs\.1\.status "maybe" is not in the doc vocabulary/),
      expect.stringMatching(/experiments duplicate id "x1"/),
      expect.stringMatching(/charts\.0\.doc "docs\/missing.md" is not a curated doc/),
      expect.stringMatching(/decisions\.0\.supersededBy unknown decision "adr-9"/),
    ]));
  });
  it('keeps private material out of the public file', () => {
    const leak = structuredClone(CURATION);
    leak.docs[0].path = 'private:notes/secret.md';
    leak.docs[1].abstract = 'see /Users/someone/notes.md';
    const msgs = checkCuration(write(leak)).map((p) => p.message);
    expect(msgs).toContain('the public curation file names a private path; move this record to the private overlay');
    expect(msgs).toContain('an absolute local path; use a repo-relative one');
  });
  it('counts a doc curated by a decision (an ADR) as curated', () => {
    const adr = structuredClone(CURATION);
    (adr.diagrams[0] as { doc?: string }).doc = 'docs/design/adr-002.md';
    (adr.decisions[0] as { path?: string }).path = 'docs/design/adr-002.md';
    expect(checkCuration(write(adr)).filter((p) => p.level === 'error')).toEqual([]);
  });
  it('accepts a vocabulary of the file\'s own', () => {
    const own = { ...structuredClone(CURATION), vocab: { doc: { draft: 'warn', done: 'ok' } } };
    own.docs[0].status = 'draft';
    own.docs[1].status = 'done';
    expect(checkCuration(write(own)).filter((p) => p.level === 'error')).toEqual([]);
  });
  it('rejects unknown keys (the contract is additive within a major version)', () => {
    expect(checkCuration(write({ ...CURATION, colour: 'blue' }))[0].message).toMatch(/Unrecognized key/);
  });
  it('lets the private overlay cite public docs, and refuses an id the public file already uses', () => {
    const { root } = makeRepo();
    const priv = join(mkdtempSync(join(tmpdir(), 'rgp-')), 'private.json');
    writeFileSync(priv, JSON.stringify({
      docs: [{ path: 'private:notes/a.md', title: 'A', area: 'timing', status: 'current', abstract: 'x' }],
      experiments: [{ id: 'x1', title: 'dup', area: 'timing', verdict: 'positive', number: '1', summary: 's', doc: 'docs/research/latency.md' }],
    }));
    const msgs = checkCuration(join(root, 'docs/research-guide.json'), { repoRoot: root, privatePath: priv }).map((p) => p.message);
    expect(msgs).toEqual(['id "x1" is already used in the public file']);
  });
});

describe('charts', () => {
  it('leaves out a blank cell, and keeps a measured 0', () => {
    const rows = parseCsv('stage,ms\nrender,4\nrender,\nrender, \naudio,0\naudio,6\nidle,\n');
    const by = (agg: 'mean' | 'min' | 'max') => Object.fromEntries(aggregate(rows, { value: 'ms', groupBy: 'stage', agg }).map((b) => [b.key, b.value]));
    expect(by('mean')).toEqual({ render: 4, audio: 3 });
    expect(by('min')).toEqual({ render: 4, audio: 0 });
  });
});

describe('tracker', () => {
  it('fetches epics in one GraphQL query and merges an incremental fetch into the cache', () => {
    const calls: string[][] = [];
    const run = (args: string[]) => {
      calls.push(args);
      if (args[0] === 'issue') return JSON.stringify([{ number: 3, title: 'Latency fixed', state: 'CLOSED', url: 'u3', labels: [{ name: 'perf' }], createdAt: 'a', updatedAt: '2026-12-02T00:00:00Z' }]);
      if (args[0] === 'pr') return '[]';
      return JSON.stringify({ data: { repository: { e10: { number: 10, title: 'First instrument', state: 'OPEN', url: 'u10', updatedAt: 'x', body: '- [x] a\n- [ ] b', subIssuesSummary: { total: 0, completed: 0 } } } } });
    };
    const data = ghTracker({ run }).fetch({ repo: 'acme/demo', epics: [10], discussions: [] }, TRACKER_DATA);
    expect(calls.filter((c) => c[0] === 'api')).toHaveLength(1);
    expect(calls[0]).toEqual(expect.arrayContaining(['--search', 'updated:>=2026-12-01']));
    expect(data.issues.find((i) => i.number === 3)).toMatchObject({ state: 'CLOSED', labels: ['perf'] });
    expect(data.issues.map((i) => i.number)).toEqual([6, 5, 3]); // the others are kept from the cache
    expect(data.epics[0]).toMatchObject({ boxTotal: 2, boxDone: 1 });
  });
  it('warns when a list reaches its limit', () => {
    const run = (args: string[]) => (args[0] === 'issue' ? JSON.stringify([{ number: 1, title: 't', state: 'OPEN', url: 'u', labels: [], createdAt: 'a', updatedAt: 'b' }]) : '[]');
    expect(ghTracker({ run, limit: 1 }).fetch({ repo: 'acme/demo', epics: [], discussions: [] }).warnings[0]).toMatch(/hit its limit/);
  });
  it('falls back to the cache, with a warning, when a fetch fails', () => {
    const cache = join(mkdtempSync(join(tmpdir(), 'rgt-')), 'tracker-cache.json');
    writeFileSync(cache, JSON.stringify(TRACKER_DATA));
    const failing = { fetch(): TrackerData { throw new Error('API rate limit exceeded'); } };
    const { data, fetched } = loadTracker(failing, cache, { repo: 'acme/demo', epics: [10], discussions: [] }, { maxAgeMinutes: 0 });
    expect(fetched).toBe(false);
    expect(data.warnings[0]).toMatch(/API rate limit exceeded.*as of 2026-12-01/);
  });
  it('refuses --offline with no cache', () => {
    expect(() => loadTracker({ fetch: () => TRACKER_DATA }, '/nonexistent/c.json', { repo: 'a/b', epics: [], discussions: [] }, { offline: true })).toThrow(/--offline needs a tracker cache/);
  });
  it('reads owner/name from https and ssh remotes', () => {
    expect(slugFromRemote('https://github.com/acme/demo.git')).toBe('acme/demo');
    expect(slugFromRemote('git@github.com:acme/demo.git')).toBe('acme/demo');
  });
});

describe('publish', () => {
  const req = { out: '/site', repo: 'acme/demo', title: 'Demo', session: 'research-guide' };
  it('upserts one living document per repo, tagged private', () => {
    expect(annalsArgs(req)).toEqual(['publish', '/site', '--json', '--session', 'research-guide', '--title', 'Demo', '--tags', 'research-guide,private', '--upsert', 'item=research-guide:acme/demo']);
  });
  it('binds an existing document once with --replace and the key as --meta', () => {
    expect(annalsArgs({ ...req, replace: 'https://x/annals/d/abc' }).slice(-4)).toEqual(['--replace', 'https://x/annals/d/abc', '--meta', 'item=research-guide:acme/demo']);
  });
  it('reads the link from annals --json', () => {
    const run = () => JSON.stringify({ id: 'abc', title: 'Demo', url: 'https://x/annals/d/abc', created: false });
    expect(annalsPublisher({ run })(req)).toEqual({ url: 'https://x/annals/d/abc', id: 'abc', created: false });
  });
});

describe('schema file', () => {
  it('the README example curation file is valid', () => {
    const readme = readFileSync(join(__dirname, '..', 'README.md'), 'utf8');
    const block = readme.match(/```json\n([\s\S]*?)\n```/);
    expect(block).not.toBeNull();
    const p = join(mkdtempSync(join(tmpdir(), 'rgr-')), 'guide.json');
    writeFileSync(p, block![1]);
    expect(checkCuration(p).filter((x) => x.level === 'error')).toEqual([]);
  });
});
