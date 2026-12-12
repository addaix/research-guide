# Where research-guide lives (new-package gate, 2026-12-12)

```
verdict: build-new
why: no fleet member and no npm package renders a repo's docs tree, a curation file and its GitHub tracker as one card site; the starter's runtime dependencies (marked, zod, sigilsmith) are light and MIT; an SSG framework would only add a build step around page rendering we already have
home: none (annals stays the delivery seam: `annals publish --upsert`; it does not generate)
fleet: annals - not a home - Python; publishes and indexes, leaves generation to an outside command
fleet: sigilsmith - compose - npm dependency for the per-area and per-doc icons
fleet: ghtraffic - not a home - GitHub traffic history plus a static dashboard; no docs, curation or issues
fleet: epythet, quiresmith, contaix, zodal-* - not a home - none renders docs and a tracker as cards
candidates:
  @docusaurus/core | MIT | overkill | avoid (a React SPA framework for a cards page)
  vitepress | MIT | overkill | avoid (Vue docs theme; no tracker source)
  @11ty/eleventy | MIT | partial | study (data cascade, incremental builds); not worth 33 deps
  astro | MIT | overkill | avoid
  issue-status | partial | study (an issues-backed static page, for service status)
  marked | MIT | good | depend
  zod | MIT | good | depend
  sigilsmith | MIT | good | depend
place: addaix/research-guide, public, MIT, npm (beside addaix/annals)
names: research-guide - npm free, pypi free, crates free
```

Context: addaix/annals#11.
