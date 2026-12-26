/** Builds on a disk that ignores letter case, as on most Macs. The pages' folder is given that rule here, so it is tested on any disk. */
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { build } from '../src/build.js';
import { noIcons } from '../src/icons.js';
import { always } from '../src/policy.js';
import { fakeTracker, makeRepo } from './fixture.js';

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  /** The entry of the site that `path` opens when case is ignored, else `path` itself. */
  const same = (path: string) => {
    if (!String(path).includes(`${sep}site${sep}`) || !fs.existsSync(dirname(path))) return path;
    const there = fs.readdirSync(dirname(path)).find((f) => f.toLowerCase() === basename(path).toLowerCase());
    return there ? join(dirname(path), there) : path;
  };
  return {
    ...fs,
    existsSync: (p: string) => fs.existsSync(same(p)),
    readFileSync: (p: string, ...rest: []) => fs.readFileSync(same(p), ...rest),
    writeFileSync: (p: string, ...rest: [string]) => fs.writeFileSync(same(p), ...rest),
    rmSync: (p: string) => fs.rmSync(same(p)),
  };
});

const setup = (files: Record<string, string>) => {
  const { root, home } = makeRepo(files);
  const page = join(home, 'site', 'doc', 'docs-a-b.html');
  return {
    root,
    run: () => build({ repoRoot: root, home, tracker: fakeTracker(), icons: noIcons, policy: always }),
    title: () => (existsSync(page) ? readFileSync(page, 'utf8').match(/<h1[^>]*>([^<]*)/)![1] : 'no page'),
  };
};

describe('a build on a disk that ignores case', () => {
  it('keeps the page of a doc whose rename changes only the case of its page', async () => {
    const { root, run, title } = setup({ 'docs/A-b.md': '# One\n' });
    await run();
    renameSync(join(root, 'docs', 'A-b.md'), join(root, 'docs', 'a-b.md'));
    await run();
    expect(title()).toBe('One');
    await run(); // the index says once what is new or changed
    expect((await run()).record!.written).toBe(0);
  });

  it('keeps the page of the doc that stays when the other of its address goes', async () => {
    const { root, run, title } = setup({ 'docs/A-b.md': '# One\n', 'docs/a/b.md': '# Two\n' });
    await run();
    expect(title()).toBe('One');
    unlinkSync(join(root, 'docs', 'A-b.md'));
    await run();
    expect(title()).toBe('Two');
  });

  it('shows the same doc of two whose pages differ only in case, also when the other changes', async () => {
    const { root, run, title } = setup({ 'docs/A-b.md': '# One\n', 'docs/a/b.md': '# Two\n' });
    await run();
    writeFileSync(join(root, 'docs', 'a', 'b.md'), '# Two, changed\n');
    await run();
    expect(title()).toBe('One');
    await run(); // the index says once what is new or changed
    expect((await run()).record!.written).toBe(0);
  });
});
