# Changelog

## Unreleased

- Headings on a doc's page have ids, by GitHub's rule, so a table of contents and links to a section of another doc land on it. Every doc page is written again at the next build.
- A build warns when docs share one page address (`docs/a-b.md` and `docs/a/b.md`, or two names in a non-Latin script in one folder) and names them. One of them still takes the page of the other, as before, until all but one are renamed.
- Charts from a CSV leave blank cells out. They counted as 0, so a `mean` or `min` may change, and a group with only blank cells has no bar.
- A deferred rebuild names the moment it can go through, also when more builds than the limit are in the window. With a limit of 0 every request is skipped, unless there is no build yet or the last one was cheap.
