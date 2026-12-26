import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { build } from '../src/build.js';
import { noIcons } from '../src/icons.js';
import { always } from '../src/policy.js';
import { readState } from '../src/staleness.js';
import { fakeTracker, makeRepo } from './fixture.js';

const opts = (root: string, home: string, extra: object = {}) => ({ repoRoot: root, home, tracker: fakeTracker(), icons: noIcons, policy: always, ...extra });

describe('build', () => {
  it('builds every page into the home, outside the repo, and reports the uncurated doc', async () => {
    const { root, home } = makeRepo();
    const r = await build(opts(root, home));
    expect(r.status).toBe('built');
    for (const f of ['index.html', 'research.html', 'experiments.html', 'decisions.html', 'timeline.html', 'horizon.html']) {
      expect(existsSync(join(home, 'site', f))).toBe(true);
    }
    expect(existsSync(join(home, 'site', 'doc', 'docs-research-latency.html'))).toBe(true);
    expect(r.report!.uncurated.map((d) => d.path)).toEqual(['docs/research/new-idea.md']);
    const index = readFileSync(join(home, 'site', 'index.html'), 'utf8');
    expect(index).toContain('Demo research guide');
    expect(index).toContain('https://github.com/acme/demo/issues/6'); // the manual task, linked
    expect(index).toContain('class="mix"'); // the status mixes are drawn
  });

  it('rewrites a link between docs to the guide page, and a doc card links to its source', async () => {
    const { root, home } = makeRepo();
    await build(opts(root, home));
    const doc = readFileSync(join(home, 'site', 'doc', 'docs-research-latency.html'), 'utf8');
    expect(doc).toContain('href="../doc/docs-design-adr-001.html"');
    const research = readFileSync(join(home, 'site', 'research.html'), 'utf8');
    expect(research).toContain('https://github.com/acme/demo/blob/HEAD/docs/research/latency.md');
    expect(research).toMatch(/<details class="more">/); // the rest of the abstract is collapsed
  });

  it('gives headings the ids GitHub gives them, so links to a section land', async () => {
    const { root, home } = makeRepo({
      'docs/research/toc.md': '# The `camera` path: what\'s *slow*?\n\n[1](#results--more) [2](#results--more-1) [3](new-idea.md#a-new-idea)\n\n## Results & more\n\n## Results &amp; more\n\n## [Linked](x.md) `a_b`\n\n## Été 研究\n\n## !!!\n\nSetext\n------\n',
    });
    await build(opts(root, home));
    const doc = readFileSync(join(home, 'site', 'doc', 'docs-research-toc.html'), 'utf8');
    expect([...doc.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1])).toEqual(['the-camera-path-whats-slow', 'results--more', 'results--more-1', 'linked-a_b', 'été-研究', 'setext']);
    expect(doc).toContain('<h2>!!!</h2>');
    expect(doc).toContain('href="../doc/docs-research-new-idea.html#a-new-idea"');
    expect(readFileSync(join(home, 'site', 'doc', 'docs-research-new-idea.html'), 'utf8')).toContain('<h1 id="a-new-idea">');
  });

  it.each([
    ['## ![logo](l.png) Title', '-title'],
    ['## <a name="x"></a>Title', 'title'],
    ['## H<sub>2</sub>O', 'h2o'],
    ['## Title <!-- omit in toc -->', 'title-'],
    ['## R² score', 'r-score'],
    ['## R&D; costs', 'rd-costs'],
    ['## `&lt;div&gt;` tag', 'ltdivgt-tag'],
    ['## Caf&#233; \\*notes\\* **and _more_**', 'café-notes-and-more'],
  ])('gives %s the id %s', async (line, id) => {
    const { root, home } = makeRepo({ 'docs/research/one.md': `# One\n\n${line}\n` });
    await build(opts(root, home));
    expect(readFileSync(join(home, 'site', 'doc', 'docs-research-one.html'), 'utf8')).toContain(`<h2 id="${id}">`);
  });

  it('warns about docs that share one page address, and still builds', async () => {
    const { root, home } = makeRepo({ 'docs/a-b.md': '# One\n', 'docs/a/b.md': '# Two\n', 'docs/研究.md': '# Three\n', 'docs/設計.md': '# Four\n', 'docs/C-d.md': '# Five\n', 'docs/c/d.md': '# Six\n' });
    const r = await build(opts(root, home));
    expect(r.status).toBe('built');
    const shared = r.report!.warnings.filter((w) => w.includes('one page address'));
    expect(shared).toHaveLength(3);
    for (const [i, page] of ['docs-a-b', 'docs-c-d', 'docs'].entries()) expect(shared.some((w) => w.includes(`(doc/${page}.html,`)), String(i)).toBe(true);
  });

  it('shows the same doc of a shared page address at every build, and writes its page once', async () => {
    const { root, home } = makeRepo({ 'docs/a-b.md': '# One\n', 'docs/a/b.md': '# Two\n' });
    const page = () => readFileSync(join(home, 'site', 'doc', 'docs-a-b.html'), 'utf8').match(/<h1[^>]*>([^<]*)/)![1];
    await build(opts(root, home));
    const first = page();
    await build(opts(root, home)); // the index says once what is new, and is written again after that
    for (const _ of [3, 4]) {
      const again = await build(opts(root, home));
      expect([page(), again.record!.written]).toEqual([first, 0]);
    }
  });

  it('writes the page of a shared address again when another doc of it, with the same text, comes first', async () => {
    const { root, home } = makeRepo({ 'docs/a-b.md': '# Same\n', 'docs/a/b.md': '# Same\n' });
    const source = () => readFileSync(join(home, 'site', 'doc', 'docs-a-b.html'), 'utf8').match(/blob\/HEAD\/(docs\/a[^"]*)/)![1];
    await build({ ...opts(root, home), docsRoots: ['docs'] });
    const first = source();
    await build({ ...opts(root, home), docsRoots: first === 'docs/a-b.md' ? ['docs/a', 'docs'] : ['docs'] });
    expect([first, source()]).toEqual(['docs/a-b.md', 'docs/a/b.md']);
  });

  it('keeps a page a renderer of your own puts among the docs, and a folder it did not make', async () => {
    const { root, home } = makeRepo();
    mkdirSync(join(home, 'site', 'doc', 'mine'), { recursive: true });
    writeFileSync(join(home, 'site', 'doc', 'old.html'), '');
    const mine = opts(root, home, { render: () => ({ 'doc/extra.html': '<p>extra</p>' }) });
    await build(mine);
    expect((await build(mine)).record!.written).toBe(0);
    expect(['extra.html', 'mine', 'old.html'].map((f) => existsSync(join(home, 'site', 'doc', f)))).toEqual([true, true, false]);
  });

  it.runIf(existsSync(import.meta.filename) && !existsSync(import.meta.filename.toUpperCase()))('gives docs whose pages differ only in case a page each, where the disk tells case apart', async () => {
    const { root, home } = makeRepo({ 'docs/C-d.md': '# Five\n', 'docs/c/d.md': '# Six\n' });
    await build(opts(root, home));
    expect(['docs-C-d.html', 'docs-c-d.html'].map((f) => readFileSync(join(home, 'site', 'doc', f), 'utf8').match(/<h1[^>]*>([^<]*)/)![1])).toEqual(['Five', 'Six']);
  });

  it('says nothing of a doc that two overlapping roots both hold', async () => {
    const { root, home } = makeRepo();
    const r = await build({ ...opts(root, home), docsRoots: ['docs', 'docs/research'] });
    expect(r.report!.warnings.filter((w) => w.includes('one page address'))).toEqual([]);
  });

  it('opens the month a link points at with the script every page has, once', async () => {
    const { root, home } = makeRepo();
    await build(opts(root, home));
    expect(readFileSync(join(home, 'site', 'timeline.html'), 'utf8').match(/hashchange/g)).toHaveLength(1);
  });

  it('draws sigilsmith icons inline by default', async () => {
    const { root, home } = makeRepo();
    const { icons: _drop, ...rest } = opts(root, home);
    await build(rest);
    const index = readFileSync(join(home, 'site', 'index.html'), 'utf8');
    expect(index).toMatch(/<span class="ic lg" aria-hidden="true"><svg/);
  });

  it('is incremental: an unchanged doc page is not rewritten, a changed one is', async () => {
    const { root, home } = makeRepo();
    await build(opts(root, home));
    const latency = join(home, 'site', 'doc', 'docs-research-latency.html');
    const adr = join(home, 'site', 'doc', 'docs-design-adr-001.html');
    const before = { latency: statSync(latency).mtimeMs, adr: statSync(adr).mtimeMs };
    await new Promise((r) => setTimeout(r, 20));
    appendFileSync(join(root, 'docs/research/latency.md'), '\nA new paragraph.\n');
    const r = await build(opts(root, home));
    expect(statSync(adr).mtimeMs).toBe(before.adr);
    expect(statSync(latency).mtimeMs).toBeGreaterThan(before.latency);
    expect(r.record!.kept).toBeGreaterThan(0);
    expect(r.report!.changedDocs.map((d) => d.path)).toEqual(['docs/research/latency.md']);
  });

  it('removes the page of a doc that left the disk', async () => {
    const { root, home } = makeRepo();
    await build(opts(root, home));
    const page = join(home, 'site', 'doc', 'docs-research-new-idea.html');
    expect(existsSync(page)).toBe(true);
    const { renameSync } = await import('node:fs');
    renameSync(join(root, 'docs/research/new-idea.md'), join(root, 'docs/research/new-idea.txt'));
    await build(opts(root, home));
    expect(existsSync(page)).toBe(false);
  });

  it('records each build: wall time, cpu, tokens, pages', async () => {
    const { root, home } = makeRepo();
    await build(opts(root, home, { enrichers: [(_m: unknown, ctx: { addTokens(n: number): void }) => ctx.addTokens(120)] }));
    const s = readState(join(home, 'state.json'));
    expect(s.builds).toHaveLength(1);
    expect(s.builds[0]).toMatchObject({ tokens: 120, forced: false });
    expect(s.builds[0].wallMs).toBeGreaterThanOrEqual(0);
    expect(s.builds[0].written).toBeGreaterThan(0);
    expect(Object.keys(s.builds[0].phases!)).toEqual(['docs', 'tracker', 'icons', 'enrich', 'render']);
  });

  it('defers under the throttle and remembers the request', async () => {
    const { root, home } = makeRepo();
    const t = fakeTracker();
    const now = new Date('2026-12-12T10:00:00Z');
    const base = { repoRoot: root, home, tracker: t, icons: noIcons, now };
    // A costly build history: two in the last 24 hours, the last one slow.
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, 'state.json'), JSON.stringify({ builds: [
      { at: '2026-12-12T01:00:00Z', wallMs: 90_000, cpuMs: 80_000, tokens: 0, written: 10, kept: 0, trackerFetched: true, forced: false },
      { at: '2026-12-12T08:00:00Z', wallMs: 90_000, cpuMs: 80_000, tokens: 0, written: 10, kept: 0, trackerFetched: true, forced: false },
    ] }));
    const r = await build(base);
    expect(r.status).toBe('deferred');
    expect(r.decision).toMatchObject({ action: 'defer', nextDue: '2026-12-13T01:00:00.000Z' });
    expect(readState(join(home, 'state.json')).pending?.since).toBe(now.toISOString());
    expect(t.calls).toBe(0); // nothing was read
    const forced = await build({ ...base, force: true });
    expect(forced.status).toBe('built');
    expect(readState(join(home, 'state.json')).pending).toBeUndefined();
  });

  it('honours settings from the command line: --policy never skips', async () => {
    const { root, home } = makeRepo();
    const r = await build({ repoRoot: root, home, tracker: fakeTracker(), icons: noIcons, settings: { policy: 'never' } });
    expect(r.status).toBe('skipped');
  });

  it('refuses a home inside a git work tree', async () => {
    const { root } = makeRepo();
    await expect(build(opts(root, join(root, 'guide')))).rejects.toThrow(/inside the git work tree/);
  });

  it('reuses a fresh tracker snapshot instead of fetching again', async () => {
    const { root, home } = makeRepo();
    const t = fakeTracker();
    await build({ ...opts(root, home), tracker: t });
    await build({ ...opts(root, home), tracker: t });
    expect(t.calls).toBe(1);
  });
});

describe('staleness report', () => {
  it('names decision issues that moved and new manual tasks since the last build', async () => {
    const { root, home } = makeRepo();
    const { TRACKER_DATA } = await import('./fixture.js');
    await build({ ...opts(root, home), settings: { trackerMaxAgeMinutes: 0 } });
    const moved = {
      ...TRACKER_DATA,
      issues: [
        ...TRACKER_DATA.issues.map((i) => (i.number === 5 ? { ...i, updatedAt: '2026-12-10T00:00:00Z' } : i)),
        { number: 8, title: 'Sign the licence', state: 'OPEN' as const, url: 'https://github.com/acme/demo/issues/8', labels: ['manual-task'], createdAt: '2026-12-09T00:00:00Z', updatedAt: '2026-12-09T00:00:00Z' },
      ],
    };
    const r = await build({ ...opts(root, home), tracker: fakeTracker(moved), settings: { trackerMaxAgeMinutes: 0 } });
    expect(r.report!.decisionsMoved).toEqual([{ issue: 5, title: 'Decide: cache the camera frames' }]);
    expect(r.report!.newManualTasks).toEqual([{ number: 8, title: 'Sign the licence' }]);
    expect(r.lines.join('\n')).toMatch(/NEW manual-task issues \(1\)/);
  });
});
