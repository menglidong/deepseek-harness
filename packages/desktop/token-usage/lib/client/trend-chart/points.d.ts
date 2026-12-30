/**
 * Trend-chart point series: fold the four render-mode inputs (per-day
 * rows, per-hour rows, request-order sequence, time-bucketed request series)
 * into one discriminated-union series with the mode decided at the top.
 * Pure functions, no React.
 *
 * @module token-usage/client/trend-chart/points
 */
import type { AuxKind, RequestAdvisoryMarker, RequestAuxDetail, RequestImageCompressionMarker, RequestPoint, UsageDayRow, UsageHourRow } from '../../wire.ts';
/** The four token bucket field names carried on detailed trend points. */
export type BucketKey = 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens';
/** The four cost bucket field names matching {@link BucketKey}. */
export type CostBucketKey = 'inputCost' | 'outputCost' | 'cacheReadCost' | 'cacheWriteCost';
/** Map each token bucket key to its corresponding cost bucket key. */
export declare const COST_BUCKET_BY_TOKEN: Record<BucketKey, CostBucketKey>;
/** Bottom-to-top stacking order for Plan A stacked bars: cacheRead forms the
 * stable base, followed by uncached input, cacheWrite, and output at the tip. */
export declare const STACK_BUCKET_ORDER: readonly BucketKey[];
/** Common point shape shared by equidistant and temporal trend series. */
export interface ChartPoint {
    key: string;
    label: string;
    full: string;
    tokens: number;
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    cost?: number;
    inputCost?: number;
    outputCost?: number;
    cacheReadCost?: number;
    cacheWriteCost?: number;
    peakCost?: number;
    peak?: true;
    requests?: number;
    failures?: number;
    compactions?: number;
    models?: readonly string[];
    /** True when this bar represents auxiliary bypass call(s) only (visual de-emphasis). */
    isAux?: true;
    /** Specific auxiliary kind when every call in this bar shares one kind. */
    auxKind?: AuxKind;
    /** Auxiliary call breakdown attached to this point (baseline diamond + tooltip). */
    auxDetails?: readonly RequestAuxDetail[];
    /** Active-compaction advisory markers anchored to this point/bucket (baseline + tooltip). */
    advisories?: readonly RequestAdvisoryMarker[];
    /** First-time request-image compression markers anchored to this point/bucket. */
    imageCompressions?: readonly RequestImageCompressionMarker[];
    /** Calendar day key (`YYYY-MM-DD`) when the bar represents one whole day
     * and can drill into a single-day 24h view. */
    drillDay?: string;
}
/** One temporal bucket point carrying wall-time bounds and request count. */
export interface TemporalChartPoint extends ChartPoint {
    time: number;
    end: number;
    count: number;
}
/**
 * The chart series, normalised over the render modes. Equidistant modes
 * (days, hours, request sequence) advance one step per point; temporal mode
 * (request buckets) attaches wall time so the renderer scales each point at
 * its real temporal proportion of the span.
 */
export type ChartSeries = {
    mode: 'equidistant';
    kind?: 'day' | 'hour' | 'sequence';
    points: ChartPoint[];
} | {
    mode: 'temporal';
    kind?: 'temporal';
    points: TemporalChartPoint[];
};
interface BuildPointsInput {
    rows: readonly UsageDayRow[];
    hours?: readonly UsageHourRow[] | undefined;
    requests?: readonly RequestPoint[] | undefined;
    sequence?: readonly RequestPoint[] | undefined;
    /** Optional viewport-driven bar cap applied only to `sequence` points so
     * narrow containers re-fold consecutive requests instead of squashing bars. */
    maxSequencePoints?: number | undefined;
    from?: string | undefined;
    to?: string | undefined;
}
/** Whether a point carries an explicit four-bucket token breakdown. */
export declare function hasBucketBreakdown(point: Pick<ChartPoint, 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>): boolean;
/** Whether a point carries an explicit four-bucket cost breakdown. */
export declare function hasCostBreakdown(point: Pick<ChartPoint, 'inputCost' | 'outputCost' | 'cacheReadCost' | 'cacheWriteCost'>): boolean;
/** Visible token total of one point after excluding any user-hidden buckets.
 * Falls back to `point.tokens` when the point carries no bucket breakdown or
 * nothing is hidden. */
export declare function activeTokensOf(point: Pick<ChartPoint, 'tokens' | 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>, hiddenBuckets?: ReadonlySet<BucketKey>): number;
/** Visible cost total of one point after excluding any user-hidden buckets.
 * Falls back to `point.cost ?? 0` when the point carries no cost breakdown or
 * nothing is hidden. */
export declare function activeCostOf(point: Pick<ChartPoint, 'cost' | 'inputCost' | 'outputCost' | 'cacheReadCost' | 'cacheWriteCost'>, hiddenBuckets?: ReadonlySet<BucketKey>): number;
/** Mean over positive (non-idle) interval values; returns null when fewer than
 * two active intervals exist so a lone bar never draws a redundant average line. */
export declare function effectiveAverage(values: readonly number[]): number | null;
/** Render-mode priority: request sequence outranks temporal request buckets,
 * which outrank per-hour, which outrank per-day. */
export declare function buildChartPoints(input: BuildPointsInput): ChartSeries | null;
/**
 * The cumulative view of a series: every point's `tokens`, four buckets, and
 * `cost` (when present) replaced by the running prefix sum up to that point,
 * so the chart reads as a monotonic rise. Orthogonal to the mode — all input
 * shapes are time-ascending, so a plain forward fold is order-correct.
 * @param series - the series from {@link buildChartPoints}.
 * @returns a new series of the same mode and shape.
 */
export declare function cumulateSeries(series: ChartSeries): ChartSeries;
export {};
//# sourceMappingURL=points.d.ts.map