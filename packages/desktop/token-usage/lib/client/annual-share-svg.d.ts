/**
 * Zero-dependency pure vector SVG renderer and 2x Retina PNG rasterizer for
 * the annual report share cards. Strictly avoids `<foreignObject>`, external
 * fonts, CSS custom properties, and nested `<svg>` elements so the generated
 * SVG rasterizes cleanly onto an offscreen `<canvas>` across Safari, Chrome,
 * and Electron without tainting or clipping.
 *
 * @module token-usage/client/annual-share-svg
 */
import { type AnnualExportLayout, type AnnualReportPayload } from '../wire.ts';
/** Resolved color palette consumed by {@link renderAnnualShareSvg}. */
export interface AnnualShareTheme {
    dark: boolean;
    bg: string;
    surface: string;
    surfaceAlt: string;
    border: string;
    text: string;
    textSecondary: string;
    textMuted: string;
    accent: string;
    accentSoft: string;
    gold: string;
    purple: string;
    green: string;
    heatmap: readonly [string, string, string, string, string];
}
/** Options controlling layout, card selection, language, and theme. */
export interface RenderAnnualSvgOptions {
    layout: AnnualExportLayout;
    cardIndex?: 0 | 1 | 2 | 3;
    lang: 'zh' | 'en';
    theme: AnnualShareTheme;
}
/** Rendered vector SVG string together with its logical CSS pixel size. */
export interface RenderedAnnualSvg {
    svg: string;
    width: number;
    height: number;
}
/** Escape XML special characters and strip disallowed XML 1.0 control characters. */
export declare function escapeXml(value: string): string;
/**
 * Truncate text by estimated display column units (CJK/wide glyphs = 2, ASCII = 1),
 * appending `…` when truncated. Safe across Unicode surrogate pairs.
 */
export declare function truncateText(text: string, maxUnits: number): string;
/**
 * Resolve the effective light/dark share card theme from the host DOM element
 * via `window.getComputedStyle`, falling back to dark mode in SSR/Node.
 */
export declare function resolveAnnualShareTheme(root?: Element | null): AnnualShareTheme;
export declare function renderDshIconGroup(x: number, y: number, size: number, theme: AnnualShareTheme): string;
export declare function renderPill(x: number, y: number, label: string, opts: {
    bg: string;
    border: string;
    color: string;
    font?: string;
    fontSize?: number;
    height?: number;
    padX?: number;
    anchorRight?: boolean;
}): {
    svg: string;
    width: number;
};
/**
 * Render the annual report cards as a self-contained pure vector SVG string
 * according to the requested layout (`grid2x2`, `vertical`, or `single`).
 */
export declare function renderAnnualShareSvg(payload: AnnualReportPayload, options: RenderAnnualSvgOptions): RenderedAnnualSvg;
/**
 * Rasterize a rendered vector SVG onto an offscreen `<canvas>` at the requested
 * pixel scale (default 2x Retina) and encode as a PNG `Blob`.
 */
export declare function svgToPngBlob(rendered: RenderedAnnualSvg, scale?: number): Promise<Blob>;
/**
 * Render the annual report as a 2x Retina PNG and trigger a browser file download.
 */
export declare function downloadAnnualPng(payload: AnnualReportPayload, options: RenderAnnualSvgOptions, filename?: string): Promise<void>;
/**
 * Render the annual report as a 2x Retina PNG and copy it to the system clipboard,
 * automatically falling back to file download when clipboard image write is
 * unsupported or denied.
 */
export declare function copyAnnualPng(payload: AnnualReportPayload, options: RenderAnnualSvgOptions, filename?: string): Promise<'copied' | 'downloaded'>;
//# sourceMappingURL=annual-share-svg.d.ts.map