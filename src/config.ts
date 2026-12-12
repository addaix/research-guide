/**
 * Where a guide reads from and writes to. Everything is resolved from arguments, the
 * environment and the host repo itself, so no absolute path is ever committed.
 *
 * - The host repo: `repoRoot` (default: the git work tree around the current folder).
 * - The curation file: `curation` (default `docs/research-guide.json` in the host repo).
 * - The docs: every Markdown file under `docsRoots` (default `['docs']`).
 * - The tracker repo: the curation file's `repo`, else the `origin` remote.
 * - The guide's home (`--home`, `RESEARCH_GUIDE_HOME`, default
 *   `~/.local/share/research-guide/<owner>/<repo>`): the built site (`site/`), the state
 *   (`state.json`), the tracker cache (`tracker-cache.json`), the private overlay
 *   (`private.json`) and the settings (`settings.json`). The site may carry private
 *   material, so neither the home nor the output folder may sit inside a git work tree.
 * - Private roots (`RESEARCH_GUIDE_PRIVATE_ROOTS`, `name=dir:name=dir`, or `privateRoots`
 *   in the settings): folders of private working docs, addressed as `private:<name>/<rel>`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';

export const SettingsSchema = z.object({
  /** The rebuild policy by name: `throttled` (default), `always` or `never`. */
  policy: z.enum(['throttled', 'always', 'never']).default('throttled'),
  /** Rebuilds allowed per rolling 24 hours, once builds are no longer cheap. */
  maxPerDay: z.number().int().nonnegative().default(2),
  /** A build measured under this many seconds, with no model tokens, is cheap: it always runs. */
  cheapSeconds: z.number().nonnegative().default(20),
  /** The tracker snapshot is reused when younger than this (minutes); 0 always refetches. */
  trackerMaxAgeMinutes: z.number().nonnegative().default(60),
  privateRoots: z.record(z.string(), z.string()).default({}),
  /** The annals `--session` the guide is published under. */
  session: z.string().default('research-guide'),
}).strict();
export type Settings = z.infer<typeof SettingsSchema>;

export interface GuideConfig {
  repoRoot: string;
  /** `owner/name` of the tracker repo. */
  repo: string;
  curationPath: string;
  docsRoots: string[];
  home: string;
  out: string;
  statePath: string;
  trackerCachePath: string;
  privateDataPath: string;
  settingsPath: string;
  privateRoots: Record<string, string>;
  settings: Settings;
}

export interface ConfigOptions {
  repoRoot?: string;
  curation?: string;
  docsRoots?: string[];
  home?: string;
  out?: string;
  /** The tracker repo, when the curation file does not name it. */
  repo?: string;
  /** Settings given on the command line: they win over `settings.json`. */
  settings?: Partial<Settings>;
  env?: NodeJS.ProcessEnv;
}

function sh(cmd: string, args: string[], cwd: string): string | undefined {
  try {
    return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
}

/** The git work tree containing `dir`, if any. */
export function workTreeOf(dir: string): string | undefined {
  let d = resolve(dir);
  while (!existsSync(d)) d = resolve(d, '..');
  return sh('git', ['rev-parse', '--show-toplevel'], d);
}

/** `owner/name` from a GitHub remote URL (https or ssh). */
export function slugFromRemote(url: string): string | undefined {
  const m = url.match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : undefined;
}

export function parseRoots(spec: string): Record<string, string> {
  const roots: Record<string, string> = {};
  for (const pair of spec.split(':').filter(Boolean)) {
    const eq = pair.indexOf('=');
    if (eq <= 0) throw new Error(`private roots: expected name=dir, got "${pair}"`);
    roots[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return roots;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Resolve every path a build needs; throws with the fix when one is missing or unsafe. */
export function loadConfig(opts: ConfigOptions = {}): GuideConfig {
  const env = opts.env ?? process.env;
  const repoRoot = resolve(opts.repoRoot ?? workTreeOf(process.cwd()) ?? process.cwd());
  const curationPath = resolve(repoRoot, opts.curation ?? join('docs', 'research-guide.json'));
  if (!existsSync(curationPath)) {
    throw new Error(`no curation file at ${curationPath}: create one (\`research-guide init\`) or pass --curation`);
  }
  const declared = (readJson(curationPath) as { repo?: string }).repo;
  const remote = sh('git', ['remote', 'get-url', 'origin'], repoRoot);
  const repo = declared ?? opts.repo ?? (remote ? slugFromRemote(remote) : undefined);
  if (!repo) throw new Error('no tracker repo: set "repo": "owner/name" in the curation file, or pass --repo');
  const [owner, name] = repo.split('/');
  const home = resolve(opts.home ?? env.RESEARCH_GUIDE_HOME ?? join(homedir(), '.local', 'share', 'research-guide', owner, name));
  const out = resolve(opts.out ?? join(home, 'site'));
  for (const [what, dir] of [['home', home], ['output folder', out]] as const) {
    const tree = workTreeOf(dir);
    if (tree) throw new Error(`the guide's ${what} (${dir}) is inside the git work tree ${tree}: the site may carry private material, so build it outside any repo`);
  }
  const settingsPath = join(home, 'settings.json');
  const fileSettings = existsSync(settingsPath) ? (readJson(settingsPath) as object) : {};
  const settings = SettingsSchema.parse({ ...fileSettings, ...stripUndefined(opts.settings ?? {}) });
  const envRoots = env.RESEARCH_GUIDE_PRIVATE_ROOTS ? parseRoots(env.RESEARCH_GUIDE_PRIVATE_ROOTS) : {};
  const privateRoots = Object.fromEntries(
    Object.entries({ ...settings.privateRoots, ...envRoots }).map(([k, v]) => [k, isAbsolute(v) ? v : resolve(home, v)]),
  );
  return {
    repoRoot, repo, curationPath,
    docsRoots: opts.docsRoots ?? ['docs'],
    home, out,
    statePath: join(home, 'state.json'),
    trackerCachePath: join(home, 'tracker-cache.json'),
    privateDataPath: join(home, 'private.json'),
    settingsPath,
    privateRoots,
    settings,
  };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Folders under a private root that hold agent briefs or dependencies, not research: never listed. */
export const PRIVATE_SKIP = [/(^|\/)\d{4}-\d{2}-\d{2}-(briefs|guides)(\/|$)/, /(^|\/)node_modules(\/|$)/];
