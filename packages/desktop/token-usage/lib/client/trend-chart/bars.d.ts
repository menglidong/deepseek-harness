/**
 * Pure geometry helpers for Plan A interval stacked bars: bar center layout,
 * bar width sizing, rounded-segment SVG paths, and four-bucket vertical
 * stacking with breathing gaps. Pure functions, no React, no I/O.
 *
 * @module token-usage/client/trend-chart/bars
 */
import type { BucketKey, ChartPoint, ChartSeries } from './points.ts';
/** Pixel breathing gap between stacked segments of one bar. */
export declare const STACK_GAP_PX = 1.2;
/** Floor height for any non-zero stacked segment so small buckets (such as
 * output tokens under heavy cache read) remain visibly readable. */
export declare const MIN_SEGMENT_HEIGHT_PX = 1.8;
/** Minimum bar width for comfortable rounded stacked-bar readability. */
export declare const MIN_BAR_WIDTH_PX = 6;
/** Maximum bar width so very short sessions (2–5 calls) never render bloated blocks. */
export declare const MAX_BAR_WIDTH_PX = 28;
/** Minimum slot width per request-sequence bar (`6px` bar + `4px` gap). */
export declare const MIN_SEQUENCE_SLOT_PX = 10;
/** Minimum number of bars retained even in ultra-narrow containers. */
export declare const MIN_SEQUENCE_BARS = 8;
/**
 * Maximum number of request-sequence bars that fit comfortably inside
 * `innerWidth` without squeezing bars below {@link MIN_BAR_WIDTH_PX}.
 */
export declare function maxSequenceBars(innerWidth: number): number;
/** Computed horizontal bar geometry in absolute SVG viewBox coordinates. */
export interface BarLayoutResult {
    /** Center x of every bar, kept safely inside `[leftEdge, rightEdge]`. */
    xs: number[];
    /** Width of each bar in SVG units. */
    barWidth: number;
    /** Width of one hover highlight column around the active bar. */
    colWidth: number;
    /** Plottable width (`rightEdge - leftEdge`). */
    innerWidth: number;
}
/** One rendered segment of a stacked bar. */
export interface StackedSegment {
    /** Bucket key, peak/off-peak cost slice, or `'total'` for a single-colour bar. */
    key: BucketKey | 'total' | 'costPeak' | 'costOffPeak';
    /** SVG path `d` string for this rounded bar segment. */
    path: string;
    /** Numeric value represented by this segment. */
    value: number;
}
/**
 * Compute bar centers and widths for an interval bar chart. Equidistant
 * series center each bar inside its own equal slot (`leftEdge + slot * (i + 0.5)`),
 * so first and last bars never clip against the y-axis or right edge. Temporal
 * series center each bar at its bucket's real time midpoint inset by half a bar
 * width so endpoints stay cleanly inside the canvas.
 */
export declare function barLayout(series: ChartSeries, leftEdge: number, rightEdge: number): BarLayoutResult;
/**
 * Build an SVG path `d` for a rectangle with independent top and bottom corner
 * radii, clamping radii safely when the bar is very short or narrow.
 */
export declare function roundedBarPath(x: number, y: number, width: number, height: number, rTop: number, rBottom: number): string;
/**
 * Compute stacked bar segments for one point in Plan A style.
 * - Points carrying a four-bucket breakdown (tokens or costs) stack visible
 *   non-zero buckets bottom-to-top (`cacheRead → input → cacheWrite → output`).
 * - Legacy points without a four-bucket breakdown fall back to a single
 *   `'total'` segment (or peak/off-peak cost split when `splitPeakCost` is on).
 */
export declare function stackedBarSegments(input: {
    point: ChartPoint;
    metric: 'tokens' | 'cost';
    x: number;
    width: number;
    yZero: number;
    innerHeight: number;
    top: number;
    hiddenBuckets?: ReadonlySet<BucketKey> | undefined;
    /** When true under `metric === 'cost'` without four-bucket costs, splits
     * each bar into off-peak (bottom) and peak (top) segments. */
    splitPeakCost?: boolean | undefined;
}): StackedSegment[];
//# sourceMappingURL=bars.d.ts.map