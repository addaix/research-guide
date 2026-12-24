/**
 * Charts drawn at build time as inline SVG (no chart library, no script on the page):
 * bars from a curation record's numbers or a CSV, an experiment's number against its
 * baseline and threshold, a status mix as one stacked bar, a progress bar and monthly
 * activity columns. Every chart is drawn from data, never typed as a picture.
 *
 * Colours are CSS tokens with fallbacks (`var(--ok, #2b8a3e)`), so a chart reads the
 * same inside the site, pasted elsewhere, and in dark mode.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Chart, Measure, Tone } from './schema.js';

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const TONE_COLOR: Record<Tone, string> = {
  ok: 'var(--ok, #2b8a3e)', info: 'var(--info, #1971c2)', warn: 'var(--warn, #e67700)',
  neg: 'var(--neg, #c92a2a)', muted: 'var(--muted, #868e96)',
};

/** A minimal CSV reader: comma separated, no quoted commas (what measurement scripts write). */
export function parseCsv(text: string): Array<Record<string, string>> {
  const [head, ...rows] = text.trim().split(/\r?\n/);
  const cols = head.split(',');
  return rows.map((r) => Object.fromEntries(r.split(',').map((v, i) => [cols[i], v])));
}

export function aggregate(rows: Array<Record<string, string>>, chart: Pick<Chart, 'filter' | 'value' | 'groupBy' | 'agg'>): Array<{ key: string; value: number }> {
  const groups = new Map<string, number[]>();
  for (const row of rows) {
    if (chart.filter && Object.entries(chart.filter).some(([k, v]) => row[k] !== v)) continue;
    const cell = row[chart.value!];
    const v = cell?.trim() ? Number(cell) : NaN; // a blank cell is a missing measurement, not 0
    if (!Number.isFinite(v)) continue;
    const key = row[chart.groupBy!];
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  const agg = (vs: number[]) =>
    chart.agg === 'max' ? Math.max(...vs) : chart.agg === 'min' ? Math.min(...vs) : vs.reduce((a, b) => a + b, 0) / vs.length;
  return [...groups].map(([key, vs]) => ({ key, value: agg(vs) })).sort((a, b) => b.value - a.value);
}

export const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2).replace(/\.?0+$/, '') || '0');

/** Horizontal bars, labels left, values right, an optional dashed reference line. */
export function barSvg(
  bars: Array<{ key: string; value: number; color?: string; href?: string }>,
  { label, unit = '', threshold }: { label: string; unit?: string; threshold?: { value: number; label: string } },
): string {
  const rowH = 20, labelW = 150, barW = 220, valueW = 60, top = 8;
  const max = Math.max(...bars.map((b) => Math.abs(b.value)), threshold ? Math.abs(threshold.value) : 0, 1e-9);
  const h = top + bars.length * rowH + (threshold ? 36 : 22);
  const rows = bars.map((b, i) => {
    const y = top + i * rowH;
    const w = Math.max(1, (Math.abs(b.value) / max) * barW);
    const fill = b.color ?? (i === 0 ? 'var(--top, #3b5bdb)' : 'var(--bar, #91a7ff)');
    const text = `<text x="${labelW - 6}" y="${y + 14}" text-anchor="end" class="ch-label">${esc(b.key.length > 24 ? `${b.key.slice(0, 23)}…` : b.key)}<title>${esc(b.key)}</title></text>`;
    const row = `${text}<rect x="${labelW}" y="${y + 3}" width="${w.toFixed(1)}" height="${rowH - 6}" rx="3" fill="${fill}"/>`
      + `<text x="${labelW + w + 6}" y="${y + 14}" class="ch-value">${fmt(b.value)}${esc(unit ? ` ${unit}` : '')}</text>`;
    return b.href ? `<a href="${esc(b.href)}">${row}</a>` : row;
  }).join('');
  const ref = threshold
    ? (() => {
      const x = labelW + (Math.abs(threshold.value) / max) * barW;
      const y2 = top + bars.length * rowH;
      return `<line x1="${x.toFixed(1)}" y1="${top}" x2="${x.toFixed(1)}" y2="${y2}" stroke="var(--warn, #e67700)" stroke-width="2" stroke-dasharray="4 3"/>`
        + `<text x="${Math.min(x, labelW + barW - 10).toFixed(1)}" y="${y2 + 12}" text-anchor="middle" class="ch-axis">${esc(`${threshold.label} (${fmt(threshold.value)}${unit ? ` ${unit}` : ''})`)}</text>`;
    })()
    : '';
  return `<svg viewBox="0 0 ${labelW + barW + valueW + 10} ${h}" role="img" aria-label="${esc(label)}" class="chart">${rows}${ref}`
    + `<text x="${labelW}" y="${h - 4}" class="ch-axis">${esc(label)}</text></svg>`;
}

export function renderChart(chart: Chart, repoRoot: string): string {
  if (chart.data?.length) {
    return barSvg(chart.data.map((d) => ({ key: d.key, value: d.value })), { label: chart.title, unit: chart.unit, threshold: chart.threshold });
  }
  const rows = parseCsv(readFileSync(join(repoRoot, chart.csv!), 'utf8'));
  return barSvg(aggregate(rows, chart), { label: `${chart.agg} ${chart.value} by ${chart.groupBy}`, unit: chart.unit, threshold: chart.threshold });
}

/** Whether a measure cleared its threshold (else its baseline); undefined when it has neither. */
export function measurePassed(m: Measure): boolean | undefined {
  const ref = m.threshold ?? m.baseline;
  if (!ref) return undefined;
  return m.better === 'higher' ? m.value >= ref.value : m.value <= ref.value;
}

/** An experiment's number as a small chart: the result, its baseline, and the bar it had to clear. */
export function measureSvg(m: Measure): string {
  const passed = measurePassed(m);
  const bars = [
    { key: m.label, value: m.value, color: passed === undefined ? undefined : TONE_COLOR[passed ? 'ok' : 'neg'] },
    ...(m.baseline ? [{ key: m.baseline.label, value: m.baseline.value, color: 'var(--line, #ced4da)' }] : []),
  ];
  return barSvg(bars, { label: `${m.better} is better`, unit: m.unit, threshold: m.threshold });
}

/** A one-line stacked bar of counts by tone (a status mix), each segment titled and optionally linked. */
export function mixSvg(parts: Array<{ label: string; count: number; tone: Tone; href?: string }>, { width = 240, height = 10 } = {}): string {
  const total = parts.reduce((a, p) => a + p.count, 0);
  if (!total) return '';
  let x = 0;
  const segs = parts.filter((p) => p.count).map((p) => {
    const w = (p.count / total) * width;
    const rect = `<rect x="${x.toFixed(1)}" y="0" width="${Math.max(w, 1).toFixed(1)}" height="${height}" fill="${TONE_COLOR[p.tone]}"><title>${esc(`${p.count} ${p.label}`)}</title></rect>`;
    x += w;
    return p.href ? `<a href="${esc(p.href)}">${rect}</a>` : rect;
  }).join('');
  const label = parts.filter((p) => p.count).map((p) => `${p.count} ${p.label}`).join(', ');
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}" class="mix"><g>${segs}</g></svg>`;
}

/** A progress bar: done of total. */
export function progressSvg(done: number, total: number, { width = 200, height = 8 } = {}): string {
  if (!total) return '';
  const w = (Math.min(done, total) / total) * width;
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none" role="img" aria-label="${done} of ${total} done" class="mix">`
    + `<rect width="${width}" height="${height}" rx="${height / 2}" fill="var(--chip, #f1efe9)"/><rect width="${w.toFixed(1)}" height="${height}" rx="${height / 2}" fill="${TONE_COLOR.ok}"/></svg>`;
}

/** Every month from the first to the last (YYYY-MM), so a gap in activity shows as a gap. */
export function monthRange(first: string, last: string): string[] {
  const out: string[] = [];
  let [y, m] = first.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/**
 * Activity by month: columns stacked by kind on one scale, and an optional second row
 * (`under`, e.g. merged PRs) on its own scale below, so a busy kind does not flatten the
 * rest. Empty months are drawn empty. Each month links to `href(month)`.
 */
export function monthsSvg(
  months: Array<{ month: string; counts: Record<string, number> }>,
  kinds: Array<{ kind: string; label: string; color: string }>,
  { href, under }: { href?: (month: string) => string; under?: { kind: string; label: string; color: string } } = {},
): string {
  if (!months.length) return '';
  const colW = 16, gap = 4, h = 90, top = 4, labelH = 14, underH = under ? 26 : 0;
  const max = Math.max(...months.map((m) => kinds.reduce((a, k) => a + (m.counts[k.kind] ?? 0), 0)), 1);
  const maxUnder = under ? Math.max(...months.map((m) => m.counts[under.kind] ?? 0), 1) : 1;
  const cols = months.map((m, i) => {
    const x = i * (colW + gap);
    let y = top + h;
    const segs = kinds.map((k) => {
      const n = m.counts[k.kind] ?? 0;
      if (!n) return '';
      const sh = (n / max) * h;
      y -= sh;
      return `<rect x="${x}" y="${y.toFixed(1)}" width="${colW}" height="${sh.toFixed(1)}" fill="${k.color}"><title>${esc(`${m.month}: ${n} ${k.label}`)}</title></rect>`;
    }).join('');
    const nu = under ? m.counts[under.kind] ?? 0 : 0;
    const u = under && nu
      ? `<rect x="${x}" y="${top + h + 4}" width="${colW}" height="${((nu / maxUnder) * (underH - 6)).toFixed(1)}" fill="${under.color}"><title>${esc(`${m.month}: ${nu} ${under.label}`)}</title></rect>`
      : '';
    // A label every `every` months from the first, so labels never collide (each is ~5 columns wide).
    const every = months.length > 18 ? 6 : 3;
    const tick = i % every === 0
      ? `<text x="${x}" y="${top + h + underH + labelH - 2}" text-anchor="start" class="ch-axis" font-size="10">${esc(m.month)}</text>`
      : '';
    const g = `<g>${segs}${u}${tick}<rect x="${x}" y="${top}" width="${colW}" height="${h + underH}" fill="transparent"><title>${esc(m.month)}</title></rect></g>`;
    return href ? `<a href="${esc(href(m.month))}">${g}</a>` : g;
  }).join('');
  const w = months.length * (colW + gap);
  const label = `activity by month, ${months[0].month} to ${months.at(-1)!.month}${under ? `; ${under.label} on their own scale below` : ''}`;
  return `<svg viewBox="0 0 ${w} ${top + h + underH + labelH}" width="100%" preserveAspectRatio="xMinYMid meet" role="img" aria-label="${esc(label)}" class="chart months">${cols}</svg>`;
}
