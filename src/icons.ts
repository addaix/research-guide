/**
 * Icons: one deterministic identity image per area, doc, epic, decision and experiment,
 * drawn at build time by sigilsmith and inlined as SVG, so the same area always wears the
 * same picture across builds, pages and machines.
 *
 * The icon source is a seam: any `(item) => Promise<string>` returning an SVG string (or
 * '' for none). `sigilIcons()` is the default; `noIcons` turns them off.
 */
import type { IconKind } from './render.js';

export interface IconItem { kind: IconKind; id: string; title: string }
export type IconSource = (item: IconItem) => Promise<string>;

export const noIcons: IconSource = async () => '';

/** sigilsmith, wired by `sigilsmith build` from `sigilsmith.config.json` (see the package root). */
export async function sigilIcons({ size = 40 }: { size?: number } = {}): Promise<IconSource> {
  const { sigil } = await import('./sigilsmith.gen.js');
  return async ({ kind, id, title }) => {
    const img = await sigil.render({ id: `${kind}:${id}`, type: kind, title }, { size });
    return img.type === 'svg' ? img.svg : '';
  };
}
