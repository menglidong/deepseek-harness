/**
 * Public re-exports of the trend-chart helpers, so the test suite and
 * any future module can import them from a single barrel.
 */
export { MAX_BUCKETS, MAX_SEQUENCE_POINTS, bucketSeries, bucketWidth, scaleToSpan, sequenceSeries } from "./bucket.js";
export { niceStep, tickValues } from "./axis.js";
export { COST_BUCKET_BY_TOKEN, STACK_BUCKET_ORDER, activeCostOf, activeTokensOf, buildChartPoints, cumulateSeries, effectiveAverage, hasBucketBreakdown, hasCostBreakdown, } from "./points.js";
export { dotRadius, labelIndices, scaleSeries } from "./scale.js";
export { MAX_BAR_WIDTH_PX, MIN_BAR_WIDTH_PX, MIN_SEGMENT_HEIGHT_PX, MIN_SEQUENCE_BARS, MIN_SEQUENCE_SLOT_PX, STACK_GAP_PX, barLayout, maxSequenceBars, roundedBarPath, stackedBarSegments, } from "./bars.js";
export { areaPath, gapAfter, gapPatchedPoints, monotoneSplinePath, seriesPath, smoothSeriesPath, smoothStackedBandPath, stackedSplineBandPath, } from "./path.js";
//# sourceMappingURL=index.js.map