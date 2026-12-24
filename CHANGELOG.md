# Changelog

## Unreleased

- Headings on a doc's page have ids, by GitHub's rule, so a table of contents and links to a section of another doc land on it. Every doc page is written again at the next build.
- A build fails when two docs would share one page (`docs/a-b.md` and `docs/a/b.md`), and names them. The later one took the place of the other before. Addresses of pages have not changed.
- Charts from a CSV leave blank cells out. They counted as 0, so a `mean` or `min` may change.
- A deferred rebuild names the moment it can go through, also when more builds than the limit are in the window. With `--max-per-day 0` a call is skipped, unless the last build was cheap.
