/**
 * When to rebuild: a policy seam, so a repo that deploys ten times a day does not
 * rebuild its guide ten times.
 *
 * A policy is a plain function from what it knows (the time, the build history, whether
 * a rebuild was forced, a pending deferred request) to a decision: `rebuild`, `defer`
 * (with when it is next due) or `skip`. Pass any function as `policy`; `policyFor`
 * builds the named ones from the settings.
 *
 * The default, `throttled`, measures first: when the last build was cheap (under
 * `cheapSeconds` of wall time, no model tokens), every request rebuilds. Otherwise it
 * allows `maxPerDay` rebuilds per rolling 24 hours (0: none), and defers the rest to the
 * moment enough of them have left the window; the deferred request is remembered, so the next
 * call after that moment (a later deploy, a scheduled run) rebuilds once for all of them.
 */

export interface BuildRecord {
  at: string;
  wallMs: number;
  cpuMs: number;
  /** Model tokens spent by enrichers (0 when none ran). */
  tokens: number;
  /** Pages written, and pages left as they were (incremental). */
  written: number;
  kept: number;
  trackerFetched: boolean;
  forced: boolean;
  /** Wall time per phase (ms): reading docs, the tracker, icons, rendering. Says where a slow build went. */
  phases?: Record<string, number>;
}

export interface PolicyInput {
  now: Date;
  history: BuildRecord[];
  force: boolean;
  pending?: { since: string; reason: string };
}

export type Decision =
  | { action: 'rebuild'; reason: string }
  | { action: 'defer'; reason: string; nextDue: string }
  | { action: 'skip'; reason: string };

export type RebuildPolicy = (input: PolicyInput) => Decision;

const DAY = 24 * 3600_000;

export const always: RebuildPolicy = ({ force }) => ({ action: 'rebuild', reason: force ? 'forced' : 'policy: always' });

export const never: RebuildPolicy = ({ force }) =>
  force ? { action: 'rebuild', reason: 'forced' } : { action: 'skip', reason: 'policy: never (use --now to rebuild)' };

export function throttled({ maxPerDay = 2, cheapSeconds = 20 }: { maxPerDay?: number; cheapSeconds?: number } = {}): RebuildPolicy {
  return ({ now, history, force }) => {
    if (force) return { action: 'rebuild', reason: 'forced' };
    const last = history.at(-1);
    if (!last) return { action: 'rebuild', reason: 'first build' };
    if (last.tokens === 0 && last.wallMs < cheapSeconds * 1000) {
      return { action: 'rebuild', reason: `cheap: the last build took ${(last.wallMs / 1000).toFixed(1)} s with no model tokens` };
    }
    const inWindow = history.filter((b) => now.getTime() - Date.parse(b.at) < DAY);
    if (inWindow.length < maxPerDay) return { action: 'rebuild', reason: `${inWindow.length} of ${maxPerDay} rebuilds used in the last 24 h` };
    if (maxPerDay <= 0) return { action: 'skip', reason: 'a limit of 0 rebuilds a day (use --now to rebuild)' };
    // The build whose leaving brings the count under the limit; more than `maxPerDay` can be in the window, as cheap and forced ones count too.
    const blocking = inWindow.map((b) => Date.parse(b.at)).sort((a, b) => a - b).at(-Math.ceil(maxPerDay))!;
    const nextDue = new Date(blocking + DAY).toISOString();
    return { action: 'defer', reason: `${inWindow.length} rebuilds already in the last 24 h (the last took ${(last.wallMs / 1000).toFixed(1)} s)`, nextDue };
  };
}

/** The named policy the settings ask for. */
export function policyFor(settings: { policy: 'throttled' | 'always' | 'never'; maxPerDay: number; cheapSeconds: number }): RebuildPolicy {
  if (settings.policy === 'always') return always;
  if (settings.policy === 'never') return never;
  return throttled(settings);
}

/** Time and CPU of a build, plus tokens enrichers report. */
export function startMeasure() {
  const t0 = performance.now();
  const c0 = process.cpuUsage();
  let tokens = 0;
  return {
    addTokens(n: number) { tokens += n; },
    stop() {
      const c = process.cpuUsage(c0);
      return { wallMs: Math.round(performance.now() - t0), cpuMs: Math.round((c.user + c.system) / 1000), tokens };
    },
  };
}
