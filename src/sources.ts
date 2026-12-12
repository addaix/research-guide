/**
 * What a guide is built from: the docs on disk (repo and private), their git dates and
 * content hashes, and the tracker (issues, merged PRs, epics' progress, discussions).
 *
 * Both reads are incremental. A doc's git dates are cached by its content hash, so an
 * unchanged doc costs no `git log`. The tracker snapshot is reused while it is younger
 * than `maxAgeMinutes`; past that, only issues and PRs updated since the last fetch are
 * asked for and merged in. `offline` reads the cache alone.
 *
 * The tracker is a seam: anything with `fetch(request, previous?)` returning a
 * `TrackerData` will do. `ghTracker` (the `gh` CLI) is the default.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { PRIVATE_SKIP } from './config.js';

export interface DiskDoc {
  /** The key curation uses: repo-relative, or `private:<root>/<rel>`. */
  path: string;
  abs: string;
  title: string;
  hash: string;
  /** First and last commit dates (repo docs), or the file's mtime (private docs). */
  created?: string;
  updated: string;
  isPrivate: boolean;
}

function walk(dir: string, keep: (rel: string) => boolean, root = dir): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const abs = join(dir, name);
    const rel = relative(root, abs);
    if (!keep(rel)) continue;
    if (statSync(abs).isDirectory()) out.push(...walk(abs, keep, root));
    else if (name.endsWith('.md')) out.push(abs);
  }
  return out.sort();
}

export function titleOf(text: string, fallback: string): string {
  const h = text.match(/^#\s+(.+)$/m);
  return (h ? h[1] : fallback).replace(/[*_`]/g, '').trim();
}

export const hashOf = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 12);

/** Git dates by content hash, carried from build to build. */
export type DateCache = Record<string, { created?: string; updated: string }>;

/** Every Markdown file under the docs roots, with its git dates (cached by content hash). */
export function repoDocs(repoRoot: string, docsRoots: string[], cache: DateCache = {}): DiskDoc[] {
  const files = docsRoots.flatMap((r) => walk(join(repoRoot, r), () => true));
  return files.map((abs) => {
    const path = relative(repoRoot, abs).split('\\').join('/');
    const text = readFileSync(abs, 'utf8');
    const hash = hashOf(text);
    const key = `${path}@${hash}`;
    let dates = cache[key];
    if (!dates) {
      const log = execFileSync('git', ['log', '--follow', '--format=%cs', '--', path], { cwd: repoRoot, encoding: 'utf8' })
        .trim().split('\n').filter(Boolean);
      dates = { created: log.at(-1), updated: log[0] ?? new Date().toISOString().slice(0, 10) };
      // Uncommitted edits have no date of their own yet: do not cache them.
      if (log.length) cache[key] = dates;
    }
    return { path, abs, title: titleOf(text, path), hash, ...dates, isPrivate: false };
  });
}

/** Every Markdown file under the private roots, minus agent briefs. */
export function privateDocs(roots: Record<string, string>): DiskDoc[] {
  return Object.entries(roots).flatMap(([name, dir]) =>
    walk(dir, (rel) => !PRIVATE_SKIP.some((re) => re.test(rel))).map((abs) => {
      const text = readFileSync(abs, 'utf8');
      const rel = relative(dir, abs).split('\\').join('/');
      return {
        path: `private:${name}/${rel}`, abs, title: titleOf(text, rel),
        hash: hashOf(text), updated: statSync(abs).mtime.toISOString().slice(0, 10), isPrivate: true,
      };
    }),
  );
}

/** Resolve a `private:<root>/<rel>` path (or a repo-relative one) to a file on disk. */
export function resolveDocPath(path: string, repoRoot: string, roots: Record<string, string>): string | undefined {
  if (!path.startsWith('private:')) return join(repoRoot, path);
  const rest = path.slice('private:'.length);
  const slash = rest.indexOf('/');
  const root = roots[rest.slice(0, slash)];
  return root ? join(root, rest.slice(slash + 1)) : undefined;
}

export interface Issue {
  number: number; title: string; state: 'OPEN' | 'CLOSED'; url: string;
  labels: string[]; createdAt: string; updatedAt: string; closedAt?: string | null;
}
export interface Pr { number: number; title: string; mergedAt: string; url: string }
export interface Epic {
  number: number; title: string; state: string; url: string; updatedAt: string;
  subTotal: number; subDone: number; boxTotal: number; boxDone: number;
}
export interface Discussion { number: number; title: string; url: string; updatedAt: string; comments: number; excerpt: string }
export interface TrackerData {
  repo: string;
  /** The base URL of the repo's web pages (issues, pulls, blobs). */
  web: string;
  fetchedAt: string;
  issues: Issue[];
  prs: Pr[];
  epics: Epic[];
  discussions: Discussion[];
  warnings: string[];
}

export interface TrackerRequest { repo: string; epics: number[]; discussions: number[] }

/** The tracker seam. `previous` is the cached snapshot, for an incremental fetch. */
export interface Tracker {
  fetch(req: TrackerRequest, previous?: TrackerData): TrackerData;
}

export type Runner = (args: string[]) => string;

const ghRunner: Runner = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const LIST_LIMIT = 3000;

/** The default tracker: GitHub through the `gh` CLI, epics and discussions in one GraphQL query each. */
export function ghTracker({ run = ghRunner, limit = LIST_LIMIT }: { run?: Runner; limit?: number } = {}): Tracker {
  return {
    fetch({ repo, epics, discussions }, previous) {
      const [owner, name] = repo.split('/');
      const warnings: string[] = [];
      const since = previous && previous.repo === repo ? previous.fetchedAt.slice(0, 10) : undefined;
      const search = since ? ['--search', `updated:>=${since}`] : [];
      const rawIssues = JSON.parse(run(['issue', 'list', '--repo', repo, '--state', 'all', '--limit', String(limit), ...search,
        '--json', 'number,title,state,url,labels,createdAt,updatedAt,closedAt'])) as Array<Omit<Issue, 'labels'> & { labels: Array<{ name: string }> }>;
      if (rawIssues.length >= limit) warnings.push(`the issue list hit its limit (${limit}): older issues are missing`);
      const issues = mergeBy(previous?.issues ?? [], rawIssues.map((i) => ({ ...i, labels: i.labels.map((l) => l.name) })), since);
      const prSearch = since ? ['--search', `merged:>=${since}`] : [];
      const rawPrs = JSON.parse(run(['pr', 'list', '--repo', repo, '--state', 'merged', '--limit', String(limit), ...prSearch,
        '--json', 'number,title,mergedAt,url'])) as Pr[];
      if (rawPrs.length >= limit) warnings.push(`the merged-PR list hit its limit (${limit}): older PRs are missing`);
      const prs = mergeBy(previous?.prs ?? [], rawPrs, since);
      const graphql = <T>(query: string): T => JSON.parse(run(['api', 'graphql', '-f', `query=${query}`])).data as T;
      const epicData = epics.length
        ? graphql<{ repository: Record<string, RawEpic | null> }>(`{repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){${epics
          .map((n) => `e${n}:issue(number:${n}){number title state url updatedAt body subIssuesSummary{total completed}}`).join(' ')}}}`).repository
        : {};
      const discData = discussions.length
        ? graphql<{ repository: Record<string, RawDiscussion | null> }>(`{repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){${discussions
          .map((n) => `d${n}:discussion(number:${n}){number title url updatedAt body comments{totalCount}}`).join(' ')}}}`).repository
        : {};
      for (const n of epics) if (!epicData[`e${n}`]) warnings.push(`epic #${n} was not found`);
      for (const n of discussions) if (!discData[`d${n}`]) warnings.push(`discussion #${n} was not found`);
      return {
        repo, web: `https://github.com/${repo}`, fetchedAt: new Date().toISOString(), issues, prs, warnings,
        epics: epics.flatMap((n) => (epicData[`e${n}`] ? [toEpic(epicData[`e${n}`]!)] : [])),
        discussions: discussions.flatMap((n) => (discData[`d${n}`] ? [toDiscussion(discData[`d${n}`]!)] : [])),
      };
    },
  };
}

interface RawEpic { number: number; title: string; state: string; url: string; updatedAt: string; body: string; subIssuesSummary: { total: number; completed: number } }
interface RawDiscussion { number: number; title: string; url: string; updatedAt: string; body: string; comments: { totalCount: number } }

function toEpic(i: RawEpic): Epic {
  return {
    number: i.number, title: i.title, state: i.state, url: i.url, updatedAt: i.updatedAt,
    subTotal: i.subIssuesSummary.total, subDone: i.subIssuesSummary.completed,
    boxTotal: (i.body.match(/^\s*[-*] \[[ xX]\]/gm) ?? []).length,
    boxDone: (i.body.match(/^\s*[-*] \[[xX]\]/gm) ?? []).length,
  };
}

function toDiscussion(d: RawDiscussion): Discussion {
  const excerpt = d.body.replace(/[#>*`_]/g, '').split(/\n\s*\n/).map((p) => p.trim()).find((p) => p.length > 60) ?? '';
  return { number: d.number, title: d.title, url: d.url, updatedAt: d.updatedAt, comments: d.comments.totalCount, excerpt: excerpt.slice(0, 400) };
}

/** Newer records replace older ones by number; a full fetch (no `since`) replaces everything. */
function mergeBy<T extends { number: number }>(old: T[], fresh: T[], since?: string): T[] {
  if (!since) return fresh;
  const by = new Map(old.map((x) => [x.number, x]));
  for (const x of fresh) by.set(x.number, x);
  return [...by.values()].sort((a, b) => b.number - a.number);
}

export function readTrackerCache(path: string): TrackerData | undefined {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as TrackerData) : undefined;
}

/**
 * The tracker data for this build: the cache when offline or still fresh, else a fetch
 * (incremental from the cache). A failed fetch falls back to the cache with a warning.
 */
export function loadTracker(
  tracker: Tracker,
  cachePath: string,
  req: TrackerRequest,
  { offline = false, maxAgeMinutes = 60, now = new Date() }: { offline?: boolean; maxAgeMinutes?: number; now?: Date } = {},
): { data: TrackerData; fetched: boolean } {
  const cached = readTrackerCache(cachePath);
  const sameShape = cached && cached.repo === req.repo
    && sameSet(cached.epics.map((e) => e.number), req.epics) && sameSet(cached.discussions.map((d) => d.number), req.discussions);
  if (offline) {
    if (!cached) throw new Error(`--offline needs a tracker cache from an earlier online build; none at ${cachePath}`);
    return { data: cached, fetched: false };
  }
  if (cached && sameShape && now.getTime() - Date.parse(cached.fetchedAt) < maxAgeMinutes * 60_000) return { data: cached, fetched: false };
  try {
    const data = tracker.fetch(req, cached && cached.repo === req.repo ? cached : undefined);
    mkdirSync(dirname(cachePath), { recursive: true });
    writeFileSync(cachePath, JSON.stringify(data));
    return { data, fetched: true };
  } catch (e) {
    if (!cached) throw e;
    return { data: { ...cached, warnings: [...cached.warnings, `the tracker fetch failed (${(e as Error).message.split('\n')[0]}): showing data as of ${cached.fetchedAt}`] }, fetched: false };
  }
}

function sameSet(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}
