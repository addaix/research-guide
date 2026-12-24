# research-guide

A living guide to a repo's research, built from three sources: its docs tree, a curation file and its issue tracker. The output is one static site with a card per doc, the experiments and their verdicts, the decisions, the epics with their progress, and the open issues by theme. A rebuild policy keeps it current without rebuilding on every deploy, and annals publishes it under one stable link.

```bash
git clone https://github.com/addaix/research-guide && cd research-guide
npm install && npm install -g .       # builds it, then links the command to this folder

cd your-repo
research-guide init                  # writes docs/research-guide.json
research-guide build                 # builds the site, prints what is not curated yet
research-guide build --publish       # and publishes it (annals)
research-guide check                 # the curation file's tests, for CI
```

The package is not on npm yet, so it is installed from a clone; `git pull && npm install` there brings it up to date.

The site is a folder: open `~/.local/share/research-guide/<owner>/<repo>/site/index.html`, or publish it. It is built outside the repo, because it can include private working notes.

## What it reads

- **The docs**: every Markdown file under `docs/` (or `--docs a,b`), with its git dates and a content hash.
- **The curation file** (`docs/research-guide.json`, committed): areas, one entry per doc (abstract, status, key numbers, issues, PRs), experiments with their verdicts and an optional structured measure, decisions, themes, epics, discussions, charts and Mermaid diagrams. Every record names an area the file declares. Unknown keys are rejected, so the contract only grows by adding fields.
- **The private overlay** (`private.json` in the guide's home, never in a repo): the same shapes, for private working docs (`private:<root>/<path>`), measurements kept only in a ledger, and published-page links. A private record may cite a public one; a public record never cites a private one.
- **The tracker**: issues, merged PRs, epics' sub-issue progress and discussions, read through `gh`. Its snapshot is cached, so `--offline` rebuilds without the network.

A doc on disk that has no entry is never dropped. It shows up as "new, needs an abstract", and every build prints it in its staleness report: new, changed, uncurated and missing docs, decision issues that moved, and new `manual-task` issues.

## The curation file

```json
{
  "site": { "title": "Demo research guide", "lede": "What we measured and decided." },
  "areas": [
    { "id": "timing", "title": "Timing", "blurb": "How fast things respond." }
  ],
  "docs": [
    {
      "path": "docs/research/latency.md",
      "title": "Latency budget",
      "area": "timing",
      "status": "current",
      "abstract": "Where the milliseconds go. The camera dominates.",
      "numbers": ["camera 33 ms", "render 4 ms"],
      "issues": [3]
    }
  ],
  "experiments": [
    {
      "id": "onset-f1",
      "title": "Onset F1",
      "area": "timing",
      "verdict": "positive",
      "number": "F1 0.91",
      "summary": "Measured on the held-out set.",
      "measure": { "value": 0.91, "label": "F1", "better": "higher", "threshold": { "value": 0.85, "label": "target" } }
    }
  ],
  "decisions": [
    { "id": "adr-1", "title": "One store", "kind": "adr", "status": "accepted", "decided": "One store for every recording." }
  ],
  "themes": [{ "id": "perf", "title": "Performance", "keywords": ["latency", "slow"] }],
  "epics": [10],
  "charts": [
    { "id": "stages", "title": "Latency by stage", "caption": "From the latency doc.", "doc": "docs/research/latency.md", "unit": "ms",
      "data": [{ "key": "camera", "value": 33 }, { "key": "render", "value": 4 }] }
  ]
}
```

Statuses come from vocabularies. The defaults are:

- **docs:** current, implemented, design-record, open, measured-negative, superseded, moved;
- **verdicts:** positive, negative, mixed, inconclusive;
- **decisions:** accepted, implemented, proposed, open, rejected, superseded.

A file can replace any vocabulary under `vocab`, mapping each status to a tone (`ok`, `info`, `warn`, `neg`, `muted`). A decision whose tone is `warn` is listed as open.

`research-guide check` validates the schema and the references between records: areas, docs, ids, vocabularies, CSV files and `supersededBy`. It also guards privacy: no `private:` path and no absolute local path may appear in the public file. Run it in the host repo's tests.

## When to rebuild: the policy

Some repos deploy many times a day, so a deploy hook calls `research-guide build` and the **rebuild policy** decides whether to rebuild, defer or skip. The default, `throttled`, measures before it decides:

- Every build records its wall time, CPU time, model tokens and pages written (`research-guide status` shows them).
- When the last build was cheap (under `cheapSeconds`, default 20 s, with no tokens), every request rebuilds.
- Otherwise it allows `maxPerDay` rebuilds (default 2) per rolling 24 hours. Requests beyond that are deferred, and the next call after the window opens rebuilds once for all of them. With a limit of 0 every request without `--now` is skipped, unless there is no build yet or the last one was cheap.
- Builds are incremental. Git dates are cached by content hash, the tracker snapshot is reused while it is fresh and then refreshed incrementally, and only pages whose inputs changed are rewritten.

The overrides need no code:

- `--now` forces a rebuild.
- `--policy always|throttled|never`, `--max-per-day N`, `--cheap-seconds S` and `--tracker-max-age MIN` set the policy and its limits.
- The same keys can go in `settings.json` in the guide's home.

In code, a policy is any function:

```ts
import { build, throttled, type RebuildPolicy } from 'research-guide';

const weekdaysOnly: RebuildPolicy = (input) =>
  [0, 6].includes(input.now.getUTCDay()) && !input.force
    ? { action: 'skip', reason: 'weekend' }
    : throttled({ maxPerDay: 4 })(input);

await build({ policy: weekdaysOnly });
```

## Visual first

The pages lead with pictures and keep prose short:

- status mixes as stacked bars, epic progress bars, and activity by month;
- the curated bar charts and Mermaid diagrams, and each experiment's number drawn against its baseline and threshold;
- a [sigilsmith](https://www.npmjs.com/package/sigilsmith) icon for every area, doc and epic, the same picture on every build.

Each card shows its first sentence; the rest of the abstract, extra numbers and summaries are collapsed. Every card, issue, PR, doc, decision and epic links to its source. Colours are CSS tokens with fallbacks, with dark mode by media query or by `data-theme` on `<html>`.

## Publishing

`--publish` runs `annals publish <site> --upsert item=research-guide:<owner>/<repo> --tags research-guide,private`. Every rebuild becomes a new version of the same document, so the reader keeps one link. To bind a document published before this convention, pass `--replace <link>` once.

## Seams

`build()` takes each mechanism as one argument, and each has a working default:

| argument | default | replace it with |
|---|---|---|
| `policy` | `throttled` from the settings | any `(input) => decision` function |
| `tracker` | `ghTracker()` (the `gh` CLI) | any object with `fetch(request, previous?)` |
| `icons` | `sigilIcons()` (sigilsmith) | any `(item) => Promise<svg>`, or `noIcons` |
| `render` | `renderPages` (static HTML) | any `(model) => { file: html }` |
| `enrichers` | none | functions that add to the model and report the tokens they spent |

The publisher is separate (`annalsPublisher()`, or any `(request) => { url }`).

## Where things live

The guide's home is `~/.local/share/research-guide/<owner>/<repo>/`, or `--home` or `RESEARCH_GUIDE_HOME`. It holds:

- `site/`, the built site;
- `state.json`, with the doc hashes, the build history and a deferred request;
- `tracker-cache.json`;
- `private.json`, the private overlay;
- `settings.json`.

Private roots come from `RESEARCH_GUIDE_PRIVATE_ROOTS` (`name=dir:name=dir`) or from `privateRoots` in the settings. The build refuses a home or an output folder inside a git work tree.

## Licence

MIT.
