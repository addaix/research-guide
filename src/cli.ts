#!/usr/bin/env node
/**
 * The `research-guide` command.
 *
 *   research-guide build            # if the rebuild policy says so: build, print the staleness report
 *   research-guide build --now      # rebuild whatever the policy says
 *   research-guide build --publish  # and publish to annals (one living link per repo)
 *   research-guide check            # the curation file's tests (schema, references, privacy)
 *   research-guide status           # the last builds, their cost, a deferred request, the link
 *   research-guide init             # write a starter curation file
 *
 * Build flags: --offline, --out DIR, --home DIR, --curation FILE, --repo OWNER/NAME,
 * --docs a,b, --json, --strict (exit 1 on uncurated or missing docs), --replace LINK
 * (bind an existing annals document once), and the policy knobs --policy
 * throttled|always|never, --max-per-day N, --cheap-seconds S, --tracker-max-age MIN.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from './build.js';
import { checkCuration } from './check.js';
import { loadConfig, workTreeOf, type ConfigOptions, type Settings } from './config.js';
import { annalsPublisher } from './publish.js';
import { reportJson } from './staleness.js';
import { readState, writeState } from './staleness.js';

const USAGE = `usage: research-guide <build|check|status|init> [options]   (research-guide <command> --help)`;

const OPTIONS = {
  offline: { type: 'boolean' }, now: { type: 'boolean' }, publish: { type: 'boolean' }, json: { type: 'boolean' },
  strict: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  out: { type: 'string' }, home: { type: 'string' }, curation: { type: 'string' }, repo: { type: 'string' },
  docs: { type: 'string' }, replace: { type: 'string' }, private: { type: 'string' }, title: { type: 'string' },
  policy: { type: 'string' }, 'max-per-day': { type: 'string' }, 'cheap-seconds': { type: 'string' }, 'tracker-max-age': { type: 'string' },
} as const;

function num(v: string | undefined, flag: string): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${flag} takes a number, got "${v}"`);
  return n;
}

function configOptions(v: Record<string, string | boolean | undefined>): ConfigOptions {
  const policy = v.policy as string | undefined;
  if (policy && !['throttled', 'always', 'never'].includes(policy)) throw new Error(`--policy is throttled, always or never, got "${policy}"`);
  const settings: Partial<Settings> = {
    policy: policy as Settings['policy'] | undefined,
    maxPerDay: num(v['max-per-day'] as string, '--max-per-day'),
    cheapSeconds: num(v['cheap-seconds'] as string, '--cheap-seconds'),
    trackerMaxAgeMinutes: num(v['tracker-max-age'] as string, '--tracker-max-age'),
  };
  return {
    out: v.out as string, home: v.home as string, curation: v.curation as string, repo: v.repo as string,
    docsRoots: v.docs ? (v.docs as string).split(',').filter(Boolean) : undefined, settings,
  };
}

const STARTER = (title: string) => ({
  site: { title, lede: 'What this project researched, measured and decided, and what is next.' },
  areas: [{ id: 'general', title: 'General', blurb: 'Everything not yet sorted into an area.' }],
  docs: [], experiments: [], decisions: [], themes: [], epics: [], discussions: [], charts: [], diagrams: [], ignoreDocs: [],
});

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const { values: v } = parseArgs({ args: rest, options: OPTIONS, allowPositionals: false });
  if (!cmd || cmd === '--help' || cmd === '-h') { console.log(USAGE); return cmd ? 0 : 2; }
  if (v.help) { console.log(USAGE); return 0; }

  if (cmd === 'init') {
    const root = workTreeOf(process.cwd()) ?? process.cwd();
    const path = resolve(root, (v.curation as string) ?? join('docs', 'research-guide.json'));
    if (existsSync(path)) { console.error(`${path} exists; not overwritten`); return 1; }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(STARTER((v.title as string) ?? 'Research guide'), null, 2)}\n`);
    console.log(`Wrote ${path}. Add your areas, then run \`research-guide build\`: its report lists every doc still to curate.`);
    return 0;
  }

  if (cmd === 'check') {
    const cfg = loadConfig({ ...configOptions(v), home: (v.home as string) ?? undefined });
    const problems = checkCuration(cfg.curationPath, { repoRoot: cfg.repoRoot, privatePath: (v.private as string) ?? cfg.privateDataPath });
    if (v.json) console.log(JSON.stringify({ problems }, null, 2));
    else for (const p of problems) console.log(`${p.level}: ${p.where}: ${p.message}`);
    const errors = problems.filter((p) => p.level === 'error').length;
    if (!v.json) console.log(errors ? `${errors} error(s)` : 'ok');
    return errors ? 1 : 0;
  }

  if (cmd === 'status') {
    const cfg = loadConfig(configOptions(v));
    const s = readState(cfg.statePath);
    const out = { home: cfg.home, builtAt: s.builtAt ?? null, pending: s.pending ?? null, published: s.published ?? null, builds: s.builds.slice(-5), settings: cfg.settings };
    console.log(v.json ? JSON.stringify(out, null, 2) : [
      `home: ${cfg.home}`,
      `last build: ${s.builtAt ?? 'never'}`,
      ...s.builds.slice(-5).map((b) => `  ${b.at}  ${(b.wallMs / 1000).toFixed(1)} s, cpu ${(b.cpuMs / 1000).toFixed(1)} s, ${b.tokens} tokens, ${b.written} written / ${b.kept} kept${b.forced ? ', forced' : ''}`),
      `deferred request: ${s.pending ? `since ${s.pending.since} (${s.pending.reason})` : 'none'}`,
      `published: ${s.published?.url ?? 'not yet'}`,
      `policy: ${cfg.settings.policy}, ${cfg.settings.maxPerDay}/day once a build takes ${cfg.settings.cheapSeconds} s or more`,
    ].join('\n'));
    return 0;
  }

  if (cmd === 'build') {
    const result = await build({ ...configOptions(v), offline: !!v.offline, force: !!v.now });
    let published: { url: string; created?: boolean } | undefined;
    if (result.status === 'built' && v.publish) {
      const data = JSON.parse((await import('node:fs')).readFileSync(result.cfg.curationPath, 'utf8')) as { site: { title: string } };
      published = annalsPublisher()({ out: result.cfg.out, repo: result.cfg.repo, title: data.site.title, session: result.cfg.settings.session, replace: v.replace as string });
      writeState(result.cfg.statePath, { ...result.state, published: { url: published.url } });
    }
    const strictFail = !!v.strict && !!result.report && (result.report.uncurated.length > 0 || result.report.missing.length > 0);
    if (v.json) {
      console.log(JSON.stringify({ status: result.status, decision: result.decision, out: result.cfg.out, record: result.record ?? null, report: result.report ? reportJson(result.report) : null, published: published ?? null }, null, 2));
    } else {
      console.log(result.lines.join('\n'));
      if (result.status === 'built') console.log(`Site: ${result.cfg.out}`);
      if (published) console.log(`Published: ${published.url}`);
    }
    return strictFail ? 1 : 0;
  }

  console.error(USAGE);
  return 2;
}

main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e: Error) => { console.error(`research-guide: ${e.message}`); process.exitCode = 1; });
