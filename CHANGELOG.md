# Changelog

## Unreleased

- Headings on a doc's page have ids, by GitHub's rule (but for letters written as `&eacute;`, which are left out), so a table of contents and links to a section of another doc land on it. Every doc page is written again at the next build.
- A build warns when docs share one page address (`docs/a-b.md` and `docs/a/b.md`, two names in a non-Latin script in one folder, or names that differ only in case) and names them. The page is the first one's, at every build (for names that differ in case, on a disk that ignores it), until all but one are renamed. Before, the choice could change between builds, and the page was written again each time.
- On a disk that ignores case, a doc renamed to another spelling of its page's name keeps its page. It was missing for one build.
- Charts from a CSV leave blank cells out. They counted as 0, so a `mean` or `min` may change, and a group with only blank cells has no bar.
- A deferred rebuild names the moment it can go through, also when more builds than the limit are in the window. With a limit of 0 every request without `--now` is skipped, unless there is no build yet or the last one was cheap.
