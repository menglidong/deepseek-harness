/**
 * Daily / hourly / request-bucketed / request-sequence token & cost trend
 * chart (browser half): a dependency-free SVG chart implementing Plan A —
 * interval mode renders soft four-bucket rounded stacked bars (or amber cost
 * bars) with an effective non-zero average line; cumulative mode renders a
 * Fritsch-Carlson monotone cubic spline with adaptive light/dark area wash.
 * Baseline markers highlight failure/rate-limit attempts and compaction
 * events, and hovering opens a rich HTML detail card.
 *
 * @module token-usage/client/TrendChart
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { AuxKind, BucketCosts, DailySlot, RequestAuxDetail, RequestPoint, UsageDayRow, UsageHourRow, UsageTotals } from '../wire.ts';
import type { CurrencyView } from './format.ts';
import type { BucketKey, ChartPoint, ChartSeries } from './trend-chart/points.ts';
/** Re-export the chart's pure helpers for the test suite. */
export { COST_BUCKET_BY_TOKEN, MAX_BAR_WIDTH_PX, MAX_BUCKETS, MAX_SEQUENCE_POINTS, MIN_BAR_WIDTH_PX, MIN_SEGMENT_HEIGHT_PX, MIN_SEQUENCE_BARS, MIN_SEQUENCE_SLOT_PX, STACK_BUCKET_ORDER, STACK_GAP_PX, activeCostOf, activeTokensOf, areaPath, barLayout, bucketSeries, bucketWidth, buildChartPoints, cumulateSeries, dotRadius, effectiveAverage, gapAfter, gapPatchedPoints, hasBucketBreakdown, hasCostBreakdown, labelIndices, maxSequenceBars, monotoneSplinePath, niceStep, roundedBarPath, scaleSeries, scaleToSpan, sequenceSeries, seriesPath, smoothSeriesPath, smoothStackedBandPath, stackedBarSegments, stackedSplineBandPath, tickValues, } from './trend-chart/index.ts';
export type { BarLayoutResult, BucketKey, ChartPoint, ChartSeries, CostBucketKey, ScaleResult, StackedSegment, TemporalChartPoint, TrendBucket } from './trend-chart/index.ts';
/** All four buckets in display order (input, output, cacheRead, cacheWrite). */
export declare const BUCKET_DISPLAY_ORDER: readonly BucketKey[];
/** The chart's y-axis reading: per-interval bars or running cumulative curve. */
export type TrendChartMode = 'interval' | 'cumulative';
/** The plotted measure: four-bucket tokens or billed cost. */
export type TrendChartMetric = 'tokens' | 'cost';
/** Hover summary reported to parent headers for live scrub readouts. */
export interface TrendActiveSummary {
    label: string;
    valueText: string;
    requests?: number | undefined;
    failures?: number | undefined;
}
/** Full active/pinned point snapshot reported for external narrow-pane inspectors. */
export interface TrendActivePointState {
    readonly point: ChartPoint;
    readonly activeValue: number;
    readonly pinned: boolean;
}
/** Toggle one bucket in a hidden-bucket set (never hiding all four at once). */
export declare function toggleHiddenBucket(current: ReadonlySet<BucketKey>, bucket: BucketKey): Set<BucketKey>;
/** Isolate one bucket (hide the other three), or restore all if already isolated. */
export declare function soloBucket(current: ReadonlySet<BucketKey>, bucket: BucketKey): Set<BucketKey>;
/** One horizontal peak-time backdrop span in SVG viewBox coordinates. */
export interface PeakBandRange {
    x: number;
    width: number;
}
/**
 * Project peak daily slots onto SVG x-ranges for the active trend series.
 * - Single-day 24h series (`kind === 'hour'`, 24 local hours on one day):
 *   maps Beijing-time slots into the host-local day `[0, 1440)` and aligns
 *   with the 24 equal hour slots (interval) or 0..23 grid (cumulative).
 * - Temporal request series (`mode === 'temporal'`, span <= 7 days):
 *   maps concrete epoch spans onto the series' exact time domain.
 * Multi-day and request-sequence series return `[]` (no wall-clock hour axis).
 */
export declare function computePeakBandRanges(input: {
    series: ChartSeries;
    mode: TrendChartMode;
    peakSlots?: readonly DailySlot[] | undefined;
    leftEdge: number;
    rightEdge: number;
    barWidth: number;
}): PeakBandRange[];
/**
 * Shared interactive four-bucket legend: single-click toggles a bucket (re-scaling
 * the trend y-axis), double-click isolates that bucket alone. Used inline in
 * `OverviewBoard` trend heads.
 */
export declare function BucketLegend({ hiddenBuckets, onToggle, onSolo, onReset, totals, bucketCosts, metric, view, disabled, t, }: {
    hiddenBuckets: ReadonlySet<BucketKey>;
    onToggle: (bucket: BucketKey) => void;
    onSolo: (bucket: BucketKey) => void;
    onReset?: (() => void) | undefined;
    totals?: UsageTotals | undefined;
    bucketCosts?: BucketCosts | undefined;
    metric?: TrendChartMetric | undefined;
    view?: CurrencyView | undefined;
    disabled?: boolean | undefined;
    t: TranslateNS<'token-usage'>;
}): ReactNode;
/** Format one scalar chart value according to the active metric and currency view. */
export declare function formatMetricValue(value: number, metric: TrendChartMetric, view: CurrencyView): string;
/** Localized display label for an auxiliary call category. */
export declare function auxKindLabel(kind: AuxKind, t: TranslateNS<'token-usage'>): string;
/** Format the inline auxiliary breakdown string shared by tooltips and external inspectors. */
export declare function formatAuxBreakdown(details: readonly RequestAuxDetail[], metric: TrendChartMetric, costAvailable: boolean, view: CurrencyView, t: TranslateNS<'token-usage'>): string;
/** Compute cache-hit percentage label for a point with bucket breakdown, or null. */
export declare function hitRatePct(point: ChartPoint): string | null;
export interface TrendChartProps {
    rows: readonly UsageDayRow[];
    hours?: readonly UsageHourRow[];
    requests?: readonly RequestPoint[];
    sequence?: readonly RequestPoint[];
    from?: string;
    to?: string;
    mode?: TrendChartMode;
    metric?: TrendChartMetric;
    view?: CurrencyView;
    costAvailable?: boolean;
    hiddenBuckets?: ReadonlySet<BucketKey>;
    highlightModel?: string | null;
    /** Active models' peak/off-peak daily slots (UTC+8) for single-day 24h and
     * temporal-axis peak backdrop bands; omitted for flat-rate views. */
    peakSlots?: readonly DailySlot[] | undefined;
    showAverage?: boolean;
    height?: number;
    /** Optional minimum plot width (px) enabling horizontal scroll inside narrow panes. */
    minWidth?: number | undefined;
    /** Suppress the in-chart floating tooltip and allow click-to-pin for an external narrow inspector. */
    externalTooltip?: boolean | undefined;
    /** Incrementing token from the host to clear the pinned bar selection externally. */
    clearPinToken?: number | undefined;
    onDayClick?: ((day: string) => void) | undefined;
    onActiveChange?: ((summary: TrendActiveSummary | null) => void) | undefined;
    onActivePointChange?: ((state: TrendActivePointState | null) => void) | undefined;
    t: TranslateNS<'token-usage'>;
}
/**
 * Render the token / cost trend chart. Interval mode draws Plan A rounded
 * stacked bars (or amber cost bars) with an effective mean reference line;
 * cumulative mode draws a Fritsch-Carlson monotone spline with adaptive
 * light/dark gradient wash.
 */
declare function TrendChartInner({ rows, hours, requests, sequence, from, to, mode, metric, view, costAvailable, hiddenBuckets, highlightModel, peakSlots, showAverage, height, minWidth, externalTooltip, clearPinToken, onDayClick, onActiveChange, onActivePointChange, t, }: TrendChartProps): ReactNode;
export declare const TrendChart: import("react").MemoExoticComponent<typeof TrendChartInner>;
//# sourceMappingURL=TrendChart.d.ts.map