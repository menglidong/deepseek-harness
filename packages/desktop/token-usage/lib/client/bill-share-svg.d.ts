/**
 * Pure-vector SVG renderer for the range bill-share card.
 *
 * Shapes, text truncation, pills, the DSH icon and offscreen-canvas
 * rasterization are shared with the annual-report engine
 * (`annual-share-svg.ts`). The data layer supplies the aggregated
 * `BillShareSummary`; this file only draws it.
 *
 * Like the annual cards it avoids `<foreignObject>`, external fonts, CSS
 * custom properties, and nested `<svg>` elements so the browser and desktop
 * canvas can rasterize it safely. The card uses one 560 × 940 sheet (2× PNG
 * export = 1120 × 1880), putting total tokens front and center above a 2×2
 * summary grid (cost, AI duration, calls, cache hit), daily token bars, and
 * the top 5 models by tokens.
 *
 * @module token-usage/client/bill-share-svg
 */
import { type AnnualShareTheme, type RenderedAnnualSvg } from './annual-share-svg.ts';
import { type CurrencyView } from './format.ts';
import type { BillShareSummary } from '../wire.ts';
/** Display language of the card text; mirrors the annual report's `lang`. */
export type BillShareLang = 'zh' | 'en';
/** Options for {@link renderBillShareSvg}. */
export interface RenderBillShareSvgOptions {
    theme: AnnualShareTheme;
    /** Card text language, defaulting to simplified Chinese. */
    lang?: BillShareLang;
    /** The range's display label (for example `近 7 天` or `12.01 — 12.10`). */
    label: string;
    /** Display currency for money fields, defaulting to CNY. */
    view?: CurrencyView;
}
/**
 * Render one range snapshot as a pure-vector SVG.
 */
export declare function renderBillShareSvg(summary: BillShareSummary, options: RenderBillShareSvgOptions): RenderedAnnualSvg;
//# sourceMappingURL=bill-share-svg.d.ts.map