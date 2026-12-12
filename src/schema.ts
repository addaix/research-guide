/**
 * The curation contract: the hand-written data the generator merges with what it reads
 * from the repo (the docs tree) and from the tracker (issues, PRs, epics, discussions).
 *
 * Two files share it. The public curation file (committed in the host repo, default
 * `docs/research-guide.json`) holds only what is derived from public material. The
 * private overlay (`private.json` in the guide's home, never in a repo) holds the same
 * shapes for private working documents and measurements. A private record may cite a
 * public id; a public record never cites a private one (`check` enforces it).
 *
 * Areas are declared in the file, not in code: every `area` field must name one of them.
 * Status vocabularies have defaults (below) a file may replace under `vocab`. A doc found
 * on disk with no entry is never dropped: it is reported as "new, needs an abstract".
 */
import { z } from 'zod';

/** The tone a status is drawn in. */
export const TONES = ['ok', 'info', 'warn', 'neg', 'muted'] as const;
export const ToneSchema = z.enum(TONES);
export type Tone = z.infer<typeof ToneSchema>;

/** A vocabulary: each allowed status and its tone. */
const VocabSchema = z.record(z.string(), ToneSchema);

export const DEFAULT_VOCAB = {
  doc: {
    current: 'ok', implemented: 'ok', 'design-record': 'info', open: 'warn',
    'measured-negative': 'neg', superseded: 'muted', moved: 'muted',
  },
  verdict: { positive: 'ok', negative: 'neg', mixed: 'info', inconclusive: 'muted' },
  decision: {
    accepted: 'ok', implemented: 'ok', proposed: 'info', open: 'warn', rejected: 'neg', superseded: 'muted',
  },
} as const satisfies Record<string, Record<string, Tone>>;

export const VocabsSchema = z.object({
  doc: VocabSchema.optional(),
  verdict: VocabSchema.optional(),
  decision: VocabSchema.optional(),
}).strict();
export type Vocabs = { doc: Record<string, Tone>; verdict: Record<string, Tone>; decision: Record<string, Tone> };

const nums = z.array(z.number().int().positive()).optional();
const id = z.string().regex(/^\S+$/, 'an id is one word: no spaces');

/** A picture or clip of what the research led to, linked from where it is served, never copied. */
export const MediaSchema = z.object({
  src: z.string(),
  alt: z.string(),
  kind: z.enum(['image', 'video']).default('image'),
  href: z.string().optional(),
  /** A still shown before a video plays. */
  poster: z.string().optional(),
}).strict();

export const AreaSchema = z.object({
  id,
  title: z.string(),
  blurb: z.string(),
  /** A page elsewhere (a user guide, a demo) for what this area led to. */
  guide: z.object({ url: z.string(), label: z.string() }).strict().optional(),
  media: z.array(MediaSchema).default([]),
}).strict();
export type Area = z.infer<typeof AreaSchema>;

export const DocEntrySchema = z.object({
  /** Repo-relative path, or `private:<root>/<path>` (overlay only). */
  path: z.string(),
  title: z.string(),
  area: id,
  abstract: z.string(),
  status: z.string(),
  numbers: z.array(z.string()).optional(),
  issues: nums,
  prs: nums,
  /** Repo-relative (or `private:`) images the doc uses: copied into the site. */
  figures: z.array(z.string()).optional(),
  /** The doc's own published page, when it has one. */
  link: z.string().optional(),
}).strict();
export type DocEntry = z.infer<typeof DocEntrySchema>;

const RefSchema = z.object({ value: z.number(), label: z.string() }).strict();

/** An experiment's headline number, structured so its card can draw it against its baseline or threshold. */
export const MeasureSchema = z.object({
  value: z.number(),
  unit: z.string().optional(),
  label: z.string(),
  baseline: RefSchema.optional(),
  threshold: RefSchema.optional(),
  better: z.enum(['higher', 'lower']),
}).strict();
export type Measure = z.infer<typeof MeasureSchema>;

export const ExperimentSchema = z.object({
  id,
  title: z.string(),
  area: id,
  verdict: z.string(),
  number: z.string(),
  measure: MeasureSchema.optional(),
  summary: z.string(),
  issues: nums,
  prs: nums,
  doc: z.string().optional(),
  date: z.string().optional(),
  /** Where a private record came from (`ledger:<name>`). */
  source: z.string().optional(),
}).strict();
export type Experiment = z.infer<typeof ExperimentSchema>;

export const DecisionSchema = z.object({
  id,
  title: z.string(),
  kind: z.enum(['adr', 'design', 'decision']),
  status: z.string(),
  decided: z.string(),
  path: z.string().optional(),
  issue: z.number().int().positive().optional(),
  prs: nums,
  date: z.string().optional(),
  supersededBy: z.string().optional(),
}).strict();
export type Decision = z.infer<typeof DecisionSchema>;

export const IdeaSchema = z.object({
  title: z.string(),
  source: z.string(),
  issue: z.number().int().positive().optional(),
  summary: z.string(),
}).strict();
export type Idea = z.infer<typeof IdeaSchema>;

/** Open issues are grouped by the first theme whose label or title keyword matches. */
export const ThemeSchema = z.object({
  id,
  title: z.string(),
  labels: z.array(z.string()).optional(),
  keywords: z.array(z.string()).default([]),
}).strict();
export type Theme = z.infer<typeof ThemeSchema>;

/** A bar chart drawn at build time: inline `data`, or a CSV in the repo (`agg` over `value`, one bar per `groupBy`). */
export const ChartSchema = z.object({
  id,
  title: z.string(),
  caption: z.string(),
  area: id.optional(),
  /** The doc the chart illustrates (its card shows the chart). */
  doc: z.string().optional(),
  data: z.array(z.object({ key: z.string(), value: z.number(), note: z.string().optional() }).strict()).optional(),
  unit: z.string().optional(),
  threshold: RefSchema.optional(),
  csv: z.string().optional(),
  filter: z.record(z.string(), z.string()).optional(),
  groupBy: z.string().optional(),
  value: z.string().optional(),
  agg: z.enum(['max', 'mean', 'min']).default('max'),
}).strict()
  .refine((c) => !!c.data?.length !== !!c.csv, { message: 'a chart has either inline `data` or a `csv` (with `groupBy` and `value`)' })
  .refine((c) => !c.csv || (!!c.groupBy && !!c.value), { message: 'a csv chart needs `groupBy` and `value`' });
export type Chart = z.infer<typeof ChartSchema>;

/** A Mermaid diagram; with no `area` it is drawn on the overview, else in its area (and on its doc's card). */
export const DiagramSchema = z.object({
  id,
  title: z.string(),
  caption: z.string(),
  area: id.optional(),
  doc: z.string().optional(),
  mermaid: z.string(),
}).strict();
export type Diagram = z.infer<typeof DiagramSchema>;

/** The words the site shows about itself. */
export const SiteSchema = z.object({
  title: z.string(),
  lede: z.string().default(''),
}).strict();

export const GuideDataSchema = z.object({
  /** The JSON Schema of this file, for editors. Ignored by the generator. */
  $schema: z.string().optional(),
  site: SiteSchema,
  /** The tracker's repo (`owner/name`); default: the host repo's `origin`. */
  repo: z.string().regex(/^[^/\s]+\/[^/\s]+$/).optional(),
  vocab: VocabsSchema.optional(),
  areas: z.array(AreaSchema).min(1),
  docs: z.array(DocEntrySchema).default([]),
  experiments: z.array(ExperimentSchema).default([]),
  decisions: z.array(DecisionSchema).default([]),
  ideas: z.array(IdeaSchema).default([]),
  themes: z.array(ThemeSchema).default([]),
  epics: z.array(z.number().int().positive()).default([]),
  discussions: z.array(z.number().int().positive()).default([]),
  charts: z.array(ChartSchema).default([]),
  diagrams: z.array(DiagramSchema).default([]),
  /** Doc path prefixes that are not research, design or reference: never listed as "needs an abstract". */
  ignoreDocs: z.array(z.string()).default([]),
}).strict();
export type GuideData = z.infer<typeof GuideDataSchema>;

/** The private overlay: the same records, for material that must never reach the repo. */
export const PrivateDataSchema = z.object({
  $schema: z.string().optional(),
  docs: z.array(DocEntrySchema).default([]),
  experiments: z.array(ExperimentSchema).default([]),
  ideas: z.array(IdeaSchema).default([]),
  charts: z.array(ChartSchema).default([]),
  diagrams: z.array(DiagramSchema).default([]),
  /** Published-page links for repo docs too. */
  links: z.record(z.string(), z.string()).default({}),
  /** `private:` path prefixes that are not research: never listed as "needs an abstract". */
  ignoreDocs: z.array(z.string()).default([]),
}).strict();
export type PrivateData = z.infer<typeof PrivateDataSchema>;

/** The status vocabularies in force: the file's own, else the defaults. */
export function vocabsOf(data: Pick<GuideData, 'vocab'>): Vocabs {
  return {
    doc: data.vocab?.doc ?? DEFAULT_VOCAB.doc,
    verdict: data.vocab?.verdict ?? DEFAULT_VOCAB.verdict,
    decision: data.vocab?.decision ?? DEFAULT_VOCAB.decision,
  };
}
