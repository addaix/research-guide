/**
 * `research-guide check`: the curation file's own tests, for the host repo's CI.
 *
 * It checks the schema, referential integrity (every area, doc, chart, diagram and
 * decision a record names exists; ids are unique; every status is in its vocabulary;
 * every CSV a chart reads exists) and privacy: the public file never names a `private:`
 * path or an absolute local path. The private overlay, when given, is checked the same
 * way, except that it may (and is meant to) name `private:` paths.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GuideDataSchema, PrivateDataSchema, vocabsOf, type GuideData, type PrivateData } from './schema.js';

export interface Problem { level: 'error' | 'warning'; where: string; message: string }

const LOCAL_PATH = /(^|[\s"'(=])(\/Users\/|\/home\/|\/root\/|~\/|[A-Za-z]:\\)/;

function schemaProblems(file: string, issues: Array<{ path: PropertyKey[]; message: string }>): Problem[] {
  return issues.map((i) => ({ level: 'error', where: `${file}:${i.path.join('.') || '(root)'}`, message: i.message }));
}

/** Every string in a JSON value, with its path. */
function* strings(x: unknown, path = ''): Generator<[string, string]> {
  if (typeof x === 'string') yield [path, x];
  else if (Array.isArray(x)) for (const [i, v] of x.entries()) yield* strings(v, `${path}.${i}`);
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) yield* strings(v, path ? `${path}.${k}` : k);
}

function integrity(file: string, data: Pick<GuideData, 'areas' | 'docs' | 'experiments' | 'charts' | 'diagrams' | 'vocab'> & Partial<Pick<GuideData, 'decisions' | 'themes'>>, { repoRoot, knownDocs }: { repoRoot?: string; knownDocs: Set<string> }): Problem[] {
  const out: Problem[] = [];
  const err = (where: string, message: string) => out.push({ level: 'error', where: `${file}:${where}`, message });
  const areas = new Set(data.areas.map((a) => a.id));
  const vocab = vocabsOf(data);
  const dupes = (kind: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) seen.has(id) ? err(kind, `duplicate id "${id}"`) : seen.add(id);
  };
  dupes('areas', data.areas.map((a) => a.id));
  dupes('docs', data.docs.map((d) => d.path));
  dupes('experiments', data.experiments.map((x) => x.id));
  dupes('charts', data.charts.map((c) => c.id));
  dupes('diagrams', data.diagrams.map((d) => d.id));
  if (data.decisions) dupes('decisions', data.decisions.map((d) => d.id));
  if (data.themes) dupes('themes', data.themes.map((t) => t.id));
  const area = (where: string, a?: string) => { if (a !== undefined && !areas.has(a)) err(where, `unknown area "${a}" (declare it under "areas")`); };
  const doc = (where: string, p?: string) => { if (p !== undefined && !knownDocs.has(p)) err(where, `"${p}" is not a curated doc`); };
  data.docs.forEach((d, i) => {
    area(`docs.${i}.area`, d.area);
    if (!(d.status in vocab.doc)) err(`docs.${i}.status`, `"${d.status}" is not in the doc vocabulary (${Object.keys(vocab.doc).join(', ')})`);
  });
  data.experiments.forEach((x, i) => {
    area(`experiments.${i}.area`, x.area);
    doc(`experiments.${i}.doc`, x.doc);
    if (!(x.verdict in vocab.verdict)) err(`experiments.${i}.verdict`, `"${x.verdict}" is not in the verdict vocabulary (${Object.keys(vocab.verdict).join(', ')})`);
  });
  data.charts.forEach((c, i) => {
    area(`charts.${i}.area`, c.area);
    doc(`charts.${i}.doc`, c.doc);
    if (c.csv && repoRoot && !existsSync(join(repoRoot, c.csv))) err(`charts.${i}.csv`, `no file at ${c.csv}`);
  });
  data.diagrams.forEach((d, i) => { area(`diagrams.${i}.area`, d.area); doc(`diagrams.${i}.doc`, d.doc); });
  const decisionIds = new Set((data.decisions ?? []).map((d) => d.id));
  (data.decisions ?? []).forEach((d, i) => {
    if (!(d.status in vocab.decision)) err(`decisions.${i}.status`, `"${d.status}" is not in the decision vocabulary (${Object.keys(vocab.decision).join(', ')})`);
    if (d.supersededBy && !decisionIds.has(d.supersededBy)) err(`decisions.${i}.supersededBy`, `unknown decision "${d.supersededBy}"`);
  });
  return out;
}

export function checkCuration(
  curationPath: string,
  { repoRoot, privatePath }: { repoRoot?: string; privatePath?: string } = {},
): Problem[] {
  const raw = JSON.parse(readFileSync(curationPath, 'utf8'));
  const parsed = GuideDataSchema.safeParse(raw);
  if (!parsed.success) return schemaProblems(curationPath, parsed.error.issues);
  const data = parsed.data;
  const out: Problem[] = [];
  for (const [path, s] of strings(raw)) {
    if (s.startsWith('private:')) out.push({ level: 'error', where: `${curationPath}:${path}`, message: 'the public curation file names a private path; move this record to the private overlay' });
    if (LOCAL_PATH.test(s)) out.push({ level: 'error', where: `${curationPath}:${path}`, message: 'an absolute local path; use a repo-relative one' });
  }
  if (repoRoot) {
    data.docs.forEach((d, i) => {
      if (!existsSync(join(repoRoot, d.path))) out.push({ level: 'warning', where: `${curationPath}:docs.${i}.path`, message: `no file at ${d.path}` });
    });
  }
  let priv: PrivateData | undefined;
  if (privatePath && existsSync(privatePath)) {
    const p = PrivateDataSchema.safeParse(JSON.parse(readFileSync(privatePath, 'utf8')));
    if (!p.success) return [...out, ...schemaProblems(privatePath, p.error.issues)];
    priv = p.data;
  }
  // A doc is curated by a doc entry or by a decision that points at it (an ADR).
  const decisionDocs = data.decisions.flatMap((d) => (d.path ? [d.path] : []));
  const publicDocs = new Set([...data.docs.map((d) => d.path), ...decisionDocs]);
  const knownDocs = new Set([...publicDocs, ...(priv?.docs ?? []).map((d) => d.path)]);
  out.push(...integrity(curationPath, data, { repoRoot, knownDocs: publicDocs }));
  if (priv) {
    out.push(...integrity(privatePath!, { ...priv, areas: data.areas, vocab: data.vocab }, { repoRoot, knownDocs }));
    const publicIds = new Set([...data.experiments.map((x) => x.id), ...data.charts.map((c) => c.id), ...data.diagrams.map((d) => d.id)]);
    for (const [kind, ids] of [['experiments', priv.experiments.map((x) => x.id)], ['charts', priv.charts.map((c) => c.id)], ['diagrams', priv.diagrams.map((d) => d.id)]] as const) {
      for (const id of ids) if (publicIds.has(id)) out.push({ level: 'error', where: `${privatePath}:${kind}`, message: `id "${id}" is already used in the public file` });
    }
  }
  return out;
}
