/**
 * research-guide: a living guide to a repo's research, generated from its docs tree, a
 * curation file and its issue tracker, rebuilt by a pluggable policy, published as one link.
 *
 * The seams, each one argument with a working default: `policy` (throttled), `tracker`
 * (gh), `icons` (sigilsmith), `render` (static pages), `enrichers` (none) and the
 * publisher (annals). See the README.
 */
export { build, loadGuideData, loadPrivate, RENDER_VERSION, type BuildOptions, type BuildResult, type Enricher } from './build.js';
export { checkCuration, type Problem } from './check.js';
export { loadConfig, SettingsSchema, type ConfigOptions, type GuideConfig, type Settings } from './config.js';
export { always, never, throttled, policyFor, startMeasure, type BuildRecord, type Decision, type PolicyInput, type RebuildPolicy } from './policy.js';
export { annalsPublisher, annalsArgs, upsertKey, type Publisher, type PublishRequest, type Published } from './publish.js';
export { renderPages, renderDoc, type GuideModel } from './render.js';
export * from './schema.js';
export { ghTracker, loadTracker, type Tracker, type TrackerData, type TrackerRequest } from './sources.js';
export { reportJson, reportLines, staleness, type GuideState, type StaleReport } from './staleness.js';
export { noIcons, sigilIcons, type IconSource, type IconItem } from './icons.js';
export { barSvg, measureSvg, mixSvg, progressSvg, monthsSvg } from './charts.js';
