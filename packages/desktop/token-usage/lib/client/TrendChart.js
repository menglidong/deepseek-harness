import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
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
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { peakWindowsInEpochSpan, peakWindowsOnLocalDay } from "../wire.js";
import { formatCost, formatCostAxisTick, formatTokens } from "./format.js";
import { formatCompactBytes } from "./ImageCompressedViews.js";
import { tickValues } from "./trend-chart/axis.js";
import { barLayout, maxSequenceBars, stackedBarSegments } from "./trend-chart/bars.js";
import { areaPath, gapAfter, smoothSeriesPath, smoothStackedBandPath } from "./trend-chart/path.js";
import { COST_BUCKET_BY_TOKEN, STACK_BUCKET_ORDER, activeCostOf, activeTokensOf, buildChartPoints, cumulateSeries, effectiveAverage, hasBucketBreakdown, hasCostBreakdown, } from "./trend-chart/points.js";
import { dotRadius, labelIndices, scaleSeries } from "./trend-chart/scale.js";
import { useIsLightMode } from "./use-color-scheme.js";
import styles from './TrendChart.module.css';
/** Re-export the chart's pure helpers for the test suite. */
export { COST_BUCKET_BY_TOKEN, MAX_BAR_WIDTH_PX, MAX_BUCKETS, MAX_SEQUENCE_POINTS, MIN_BAR_WIDTH_PX, MIN_SEGMENT_HEIGHT_PX, MIN_SEQUENCE_BARS, MIN_SEQUENCE_SLOT_PX, STACK_BUCKET_ORDER, STACK_GAP_PX, activeCostOf, activeTokensOf, areaPath, barLayout, bucketSeries, bucketWidth, buildChartPoints, cumulateSeries, dotRadius, effectiveAverage, gapAfter, gapPatchedPoints, hasBucketBreakdown, hasCostBreakdown, labelIndices, maxSequenceBars, monotoneSplinePath, niceStep, roundedBarPath, scaleSeries, scaleToSpan, sequenceSeries, seriesPath, smoothSeriesPath, smoothStackedBandPath, stackedBarSegments, stackedSplineBandPath, tickValues, } from "./trend-chart/index.js";
/** SVG canvas defaults; viewBox width tracks ResizeObserver 1:1. */
const WIDTH = 800;
const HEIGHT = 190;
const TOP = 14;
const BOTTOM = 20;
// Keep one fixed left margin across token and cost metrics so toggling the
// metric switch never shifts the y-axis, plot area, or bar x-positions.
const LEFT = 52;
const RIGHT_DEFAULT = 16;
const RIGHT_AVG = 56;
const X_LABELS = 22;
const HIT_TARGET_FLOOR = 6;
const TOOLTIP_MAX_WIDTH = 260;
/** Suppress passive scroll-sweep hover updates briefly after ancestor scrolls. */
const SCROLL_HOVER_QUIET_MS = 120;
/** Leading+trailing throttle window (ms) for ResizeObserver SVG redraws during
 * animated column transitions and sidebar drag gestures. */
const RESIZE_THROTTLE_MS = 80;
const DEFAULT_VIEW = { symbol: '￥', rate: 1 };
function nowMs() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
}
/** All four buckets in display order (input, output, cacheRead, cacheWrite). */
export const BUCKET_DISPLAY_ORDER = [
    'inputTokens',
    'outputTokens',
    'cacheReadTokens',
    'cacheWriteTokens',
];
/** Toggle one bucket in a hidden-bucket set (never hiding all four at once). */
export function toggleHiddenBucket(current, bucket) {
    const next = new Set(current);
    if (next.has(bucket)) {
        next.delete(bucket);
    }
    else if (next.size < BUCKET_DISPLAY_ORDER.length - 1) {
        next.add(bucket);
    }
    return next;
}
/** Isolate one bucket (hide the other three), or restore all if already isolated. */
export function soloBucket(current, bucket) {
    const alreadySolo = BUCKET_DISPLAY_ORDER.every(key => (key === bucket ? !current.has(key) : current.has(key)));
    if (alreadySolo)
        return new Set();
    return new Set(BUCKET_DISPLAY_ORDER.filter(key => key !== bucket));
}
function bucketLabelKey(key) {
    if (key === 'inputTokens')
        return 'stat.input';
    if (key === 'outputTokens')
        return 'stat.output';
    if (key === 'cacheReadTokens')
        return 'stat.cacheRead';
    return 'stat.cacheWrite';
}
function bucketDotClass(key) {
    if (key === 'inputTokens')
        return styles['dotInput'] ?? '';
    if (key === 'outputTokens')
        return styles['dotOutput'] ?? '';
    if (key === 'cacheReadTokens')
        return styles['dotCacheRead'] ?? '';
    return styles['dotCacheWrite'] ?? '';
}
function segmentColorClass(key, metric) {
    if (key === 'costPeak')
        return styles['segCostPeak'] ?? '';
    if (key === 'costOffPeak')
        return styles['segCostOffPeak'] ?? '';
    if (key === 'inputTokens')
        return styles['segInput'] ?? '';
    if (key === 'outputTokens')
        return styles['segOutput'] ?? '';
    if (key === 'cacheReadTokens')
        return styles['segCacheRead'] ?? '';
    if (key === 'cacheWriteTokens')
        return styles['segCacheWrite'] ?? '';
    if (metric === 'cost')
        return styles['segCost'] ?? '';
    return styles['segTotal'] ?? '';
}
/** Maximum temporal span (ms) over which peak backdrop bands are drawn; beyond
 * seven days the chart compresses too tightly for legible hourly bands. */
const MAX_TEMPORAL_PEAK_BAND_SPAN_MS = 7 * 86_400_000;
/**
 * Project peak daily slots onto SVG x-ranges for the active trend series.
 * - Single-day 24h series (`kind === 'hour'`, 24 local hours on one day):
 *   maps Beijing-time slots into the host-local day `[0, 1440)` and aligns
 *   with the 24 equal hour slots (interval) or 0..23 grid (cumulative).
 * - Temporal request series (`mode === 'temporal'`, span <= 7 days):
 *   maps concrete epoch spans onto the series' exact time domain.
 * Multi-day and request-sequence series return `[]` (no wall-clock hour axis).
 */
export function computePeakBandRanges(input) {
    const { series, mode, peakSlots, leftEdge, rightEdge, barWidth } = input;
    if (peakSlots === undefined || peakSlots.length === 0)
        return [];
    const innerWidth = rightEdge - leftEdge;
    if (innerWidth <= 0)
        return [];
    if (series.mode === 'equidistant' && series.kind === 'hour' && series.points.length === 24) {
        const firstDay = series.points[0].key.slice(0, 10);
        const lastDay = series.points[23].key.slice(0, 10);
        if (firstDay !== lastDay)
            return [];
        const windows = peakWindowsOnLocalDay(peakSlots, firstDay);
        const out = [];
        for (const win of windows) {
            const x0 = mode === 'interval'
                ? leftEdge + (win.startMinute / 1440) * innerWidth
                : leftEdge + (Math.min(23, win.startMinute / 60) / 23) * innerWidth;
            const x1 = mode === 'interval'
                ? leftEdge + (win.endMinute / 1440) * innerWidth
                : leftEdge + (Math.min(23, win.endMinute / 60) / 23) * innerWidth;
            const clampedStart = Math.max(leftEdge, Math.min(rightEdge, x0));
            const clampedEnd = Math.max(leftEdge, Math.min(rightEdge, x1));
            if (clampedEnd - clampedStart >= 1.5) {
                out.push({ x: clampedStart, width: clampedEnd - clampedStart });
            }
        }
        return out;
    }
    if (series.mode === 'temporal' && series.points.length >= 2) {
        const temporal = series.points;
        const first = temporal[0].time;
        const lastEnd = mode === 'interval'
            ? Math.max(temporal[temporal.length - 1].end, temporal[temporal.length - 1].time)
            : temporal[temporal.length - 1].time;
        const span = lastEnd - first;
        if (span <= 0 || span > MAX_TEMPORAL_PEAK_BAND_SPAN_MS)
            return [];
        const pad = mode === 'interval' ? Math.min(barWidth / 2 + 2, innerWidth / 4) : 0;
        const usable = Math.max(1, innerWidth - pad * 2);
        const spans = peakWindowsInEpochSpan(peakSlots, first, lastEnd);
        const out = [];
        for (const item of spans) {
            const x0 = leftEdge + pad + ((item.startMs - first) / span) * usable;
            const x1 = leftEdge + pad + ((item.endMs - first) / span) * usable;
            const clampedStart = Math.max(leftEdge, Math.min(rightEdge, x0));
            const clampedEnd = Math.max(leftEdge, Math.min(rightEdge, x1));
            if (clampedEnd - clampedStart >= 1.5) {
                out.push({ x: clampedStart, width: clampedEnd - clampedStart });
            }
        }
        return out;
    }
    return [];
}
function bucketColorValue(key) {
    if (key === 'inputTokens')
        return 'light-dark(#2563eb, #60a5fa)';
    if (key === 'outputTokens')
        return 'light-dark(#7c3aed, #a78bfa)';
    if (key === 'cacheReadTokens')
        return 'var(--dsw-alias-state-success-primary, #16a34a)';
    return 'light-dark(#b45309, #d9ac64)';
}
/**
 * Shared interactive four-bucket legend: single-click toggles a bucket (re-scaling
 * the trend y-axis), double-click isolates that bucket alone. Used inline in
 * `OverviewBoard` trend heads.
 */
export function BucketLegend({ hiddenBuckets, onToggle, onSolo, onReset, totals, bucketCosts, metric = 'tokens', view = DEFAULT_VIEW, disabled = false, t, }) {
    const clickTimer = useRef(undefined);
    useEffect(() => () => {
        window.clearTimeout(clickTimer.current);
    }, []);
    return (_jsxs("div", { className: styles['legend'], role: "group", "aria-label": t('chart.legend.label'), children: [BUCKET_DISPLAY_ORDER.map(key => {
                const hidden = !disabled && hiddenBuckets.has(key);
                const valueText = metric === 'cost'
                    ? (bucketCosts !== undefined ? formatCost(bucketCosts[COST_BUCKET_BY_TOKEN[key]], view) : undefined)
                    : (totals !== undefined ? formatTokens(totals[key]) : undefined);
                return (_jsxs("button", { type: "button", disabled: disabled, "aria-pressed": !hidden, title: disabled ? undefined : t('chart.legend.toggleHint'), className: hidden ? `${styles['legendChip']} ${styles['legendChipHidden']}` : styles['legendChip'], onClick: () => {
                        if (disabled)
                            return;
                        window.clearTimeout(clickTimer.current);
                        clickTimer.current = window.setTimeout(() => onToggle(key), 150);
                    }, onDoubleClick: () => {
                        if (disabled)
                            return;
                        window.clearTimeout(clickTimer.current);
                        onSolo(key);
                    }, children: [_jsx("span", { className: `${styles['dotBadge']} ${bucketDotClass(key)}`, "aria-hidden": "true" }), _jsx("span", { children: t(bucketLabelKey(key)) }), valueText !== undefined ? _jsx("b", { className: styles['legendVal'], children: valueText }) : null] }, key));
            }), !disabled && hiddenBuckets.size > 0 && onReset !== undefined
                ? (_jsx("button", { type: "button", className: styles['legendReset'], onClick: onReset, children: t('chart.legend.reset') }))
                : null] }));
}
function pointValueOf(point, metric, hiddenBuckets) {
    if (metric === 'cost')
        return activeCostOf(point, hiddenBuckets);
    return activeTokensOf(point, hiddenBuckets);
}
/** Format one scalar chart value according to the active metric and currency view. */
export function formatMetricValue(value, metric, view) {
    return metric === 'cost' ? formatCost(value, view) : formatTokens(value);
}
/** Format one Y-axis tick or average-line label (keeps sub-cent cost ticks distinct). */
function formatAxisValue(value, metric, view) {
    return metric === 'cost' ? formatCostAxisTick(value, view) : formatTokens(value);
}
/** Localized display label for an auxiliary call category. */
export function auxKindLabel(kind, t) {
    if (kind === 'auto-review')
        return t('aux.kind.auto-review');
    if (kind === 'session-title')
        return t('aux.kind.session-title');
    if (kind === 'timeline-report')
        return t('aux.kind.timeline-report');
    if (kind === 'translation')
        return t('aux.kind.translation');
    return t('aux.kind.other');
}
/** Format the inline auxiliary breakdown string shared by tooltips and external inspectors. */
export function formatAuxBreakdown(details, metric, costAvailable, view, t) {
    return details.map(item => {
        const label = auxKindLabel(item.kind, t);
        const countSuffix = item.count > 1 ? `×${item.count}` : '';
        const amount = metric === 'cost' && costAvailable && item.cost !== undefined
            ? formatCost(item.cost, view)
            : formatTokens(item.tokens);
        return `${label}${countSuffix} ${amount}`;
    }).join(' · ');
}
/** Compute cache-hit percentage label for a point with bucket breakdown, or null. */
export function hitRatePct(point) {
    if (!hasBucketBreakdown(point))
        return null;
    const inputSide = (point.inputTokens ?? 0) + (point.cacheReadTokens ?? 0) + (point.cacheWriteTokens ?? 0);
    if (inputSide <= 0)
        return null;
    return `${Math.round(((point.cacheReadTokens ?? 0) / inputSide) * 100)}%`;
}
function tipOf(t, point, mode, metric, value, view) {
    const formatted = formatMetricValue(value, metric, view);
    if ('time' in point && typeof point.time === 'number') {
        const count = 'count' in point && typeof point.count === 'number' ? point.count : (point.requests ?? 0);
        const params = { window: point.full, count: String(count), tokens: formatted };
        return mode === 'cumulative' ? t('chart.cumulativeBucket', params) : t('chart.bucket', params);
    }
    const params = { day: point.full, tokens: formatted };
    return mode === 'cumulative' ? t('chart.cumulativePoint', params) : t('chart.pointLabel', params);
}
/**
 * Render the token / cost trend chart. Interval mode draws Plan A rounded
 * stacked bars (or amber cost bars) with an effective mean reference line;
 * cumulative mode draws a Fritsch-Carlson monotone spline with adaptive
 * light/dark gradient wash.
 */
function TrendChartInner({ rows, hours, requests, sequence, from, to, mode = 'interval', metric = 'tokens', view = DEFAULT_VIEW, costAvailable = true, hiddenBuckets, highlightModel, peakSlots, showAverage = true, height = HEIGHT, minWidth, externalTooltip = false, clearPinToken = 0, onDayClick, onActiveChange, onActivePointChange, t, }) {
    const isLight = useIsLightMode();
    const gradientId = useId();
    const [active, setActive] = useState(null);
    const [pinned, setPinned] = useState(null);
    const svgRef = useRef(null);
    const svgRectRef = useRef(null);
    const lastScrollAtRef = useRef(-Infinity);
    const keyboardFocusRef = useRef(false);
    const floorWidth = minWidth !== undefined && minWidth > 0 ? Math.round(minWidth) : 0;
    const [measuredWidth, setMeasuredWidth] = useState(WIDTH);
    const width = floorWidth > 0 ? Math.max(measuredWidth, floorWidth) : measuredWidth;
    const effectiveMetric = metric === 'cost' && costAvailable ? 'cost' : 'tokens';
    const leftMargin = LEFT;
    // Viewport-adaptive folding for interval request-sequence bars: keep each bar
    // within [MIN_BAR_WIDTH_PX, MAX_BAR_WIDTH_PX] while cumulative curves keep full resolution.
    const maxSequencePoints = mode === 'interval'
        ? maxSequenceBars(width - leftMargin - (showAverage ? RIGHT_AVG : RIGHT_DEFAULT))
        : undefined;
    const series = useMemo(() => {
        const base = buildChartPoints({ rows, hours, requests, sequence, maxSequencePoints, from, to });
        return base === null ? null : (mode === 'cumulative' ? cumulateSeries(base) : base);
    }, [rows, hours, requests, sequence, maxSequencePoints, from, to, mode]);
    const points = series?.points ?? [];
    const hasSeries = series !== null && points.length > 0;
    useLayoutEffect(() => {
        if (!hasSeries)
            return;
        const el = svgRef.current;
        if (el === null)
            return;
        // Measure synchronously before paint so the initial viewBox matches the container width 1:1
        // whenever layout dimensions are available, falling back to WIDTH (800) in jsdom or hidden hosts.
        const measured = Math.round(el.getBoundingClientRect().width);
        if (measured > 0) {
            const effective = floorWidth > 0 ? Math.max(measured, floorWidth) : measured;
            setMeasuredWidth(current => (Math.abs(effective - current) > 1 ? effective : current));
        }
        if (typeof ResizeObserver === 'undefined')
            return;
        let lastEmitAt = 0;
        let trailingTimer;
        let pendingRawWidth = 0;
        const applyWidth = (rawNext) => {
            if (rawNext <= 0)
                return;
            const next = floorWidth > 0 ? Math.max(rawNext, floorWidth) : rawNext;
            setMeasuredWidth(current => (Math.abs(next - current) > 1 ? next : current));
        };
        const observer = new ResizeObserver(entries => {
            svgRectRef.current = null;
            const rawNext = Math.round(entries[0]?.contentRect.width ?? 0);
            if (rawNext <= 0)
                return;
            const now = nowMs();
            const elapsed = now - lastEmitAt;
            if (elapsed >= RESIZE_THROTTLE_MS) {
                if (trailingTimer !== undefined) {
                    window.clearTimeout(trailingTimer);
                    trailingTimer = undefined;
                }
                lastEmitAt = now;
                applyWidth(rawNext);
                return;
            }
            pendingRawWidth = rawNext;
            if (trailingTimer === undefined) {
                trailingTimer = window.setTimeout(() => {
                    trailingTimer = undefined;
                    lastEmitAt = nowMs();
                    applyWidth(pendingRawWidth);
                }, RESIZE_THROTTLE_MS - elapsed);
            }
        });
        observer.observe(el);
        return () => {
            if (trailingTimer !== undefined)
                window.clearTimeout(trailingTimer);
            observer.disconnect();
        };
    }, [hasSeries, floorWidth]);
    // Dismiss hover scrub and suppress scroll-sweep mouseenter/mousemove storms
    // while an ancestor scroll container is actively moving the chart under the cursor.
    useEffect(() => {
        if (!hasSeries || typeof window === 'undefined')
            return;
        const onScroll = (event) => {
            const svg = svgRef.current;
            if (svg === null)
                return;
            const target = event.target;
            if (target !== document
                && target !== window
                && !(target instanceof Node && target.contains(svg))) {
                return;
            }
            lastScrollAtRef.current = nowMs();
            svgRectRef.current = null;
            if (!keyboardFocusRef.current) {
                setActive(current => (current === null ? current : null));
            }
        };
        window.addEventListener('scroll', onScroll, { capture: true, passive: true });
        return () => {
            window.removeEventListener('scroll', onScroll, { capture: true });
        };
    }, [hasSeries]);
    const values = useMemo(() => points.map(point => pointValueOf(point, effectiveMetric, hiddenBuckets)), [points, effectiveMetric, hiddenBuckets]);
    const displayIndex = active !== null
        ? (active < points.length ? active : null)
        : (externalTooltip && pinned !== null && pinned < points.length ? pinned : null);
    const activePointForEffect = displayIndex !== null ? points[displayIndex] ?? null : null;
    const activeLabel = activePointForEffect?.full ?? null;
    const activeValueText = activePointForEffect !== null
        ? formatMetricValue(values[displayIndex] ?? 0, effectiveMetric, view)
        : null;
    const activeValueForEffect = activePointForEffect !== null ? (values[displayIndex] ?? 0) : 0;
    const isPinnedActive = externalTooltip && pinned !== null && active === null && activePointForEffect !== null;
    const activeRequests = activePointForEffect?.requests;
    const activeFailures = activePointForEffect?.failures;
    const onActiveChangeRef = useRef(onActiveChange);
    onActiveChangeRef.current = onActiveChange;
    const onActivePointChangeRef = useRef(onActivePointChange);
    onActivePointChangeRef.current = onActivePointChange;
    useEffect(() => {
        const notify = onActiveChangeRef.current;
        if (notify !== undefined) {
            if (activeLabel === null || activeValueText === null) {
                notify(null);
            }
            else {
                notify({
                    label: activeLabel,
                    valueText: activeValueText,
                    requests: activeRequests,
                    failures: activeFailures,
                });
            }
        }
        const notifyPoint = onActivePointChangeRef.current;
        if (notifyPoint !== undefined) {
            if (activePointForEffect === null) {
                notifyPoint(null);
            }
            else {
                notifyPoint({
                    point: activePointForEffect,
                    activeValue: activeValueForEffect,
                    pinned: isPinnedActive,
                });
            }
        }
    }, [activeLabel, activeValueText, activeRequests, activeFailures, activePointForEffect, activeValueForEffect, isPinnedActive]);
    // Clear stale hover/pin index when series shrinks, mode switches back to in-chart tooltip, or parent clears pin.
    useEffect(() => {
        setActive(current => (current !== null && current >= points.length ? null : current));
        setPinned(current => (current !== null && current >= points.length ? null : current));
    }, [points.length]);
    useEffect(() => {
        if (!externalTooltip) {
            setPinned(null);
        }
    }, [externalTooltip]);
    const prevClearPinRef = useRef(clearPinToken);
    useEffect(() => {
        if (prevClearPinRef.current !== clearPinToken) {
            prevClearPinRef.current = clearPinToken;
            setPinned(null);
        }
    }, [clearPinToken]);
    const geometry = useMemo(() => {
        if (series === null || points.length === 0)
            return null;
        const maxValue = Math.max(...values, 0);
        const { top, ticks } = tickValues(maxValue);
        const avgValue = mode === 'interval' && showAverage ? effectiveAverage(values) : null;
        const rightMargin = avgValue !== null ? RIGHT_AVG : RIGHT_DEFAULT;
        const innerHeight = height - TOP - BOTTOM - X_LABELS;
        const yAt = (value) => TOP + innerHeight - (value / top) * innerHeight;
        const yZero = yAt(0);
        // Interval mode centers bars inside padded slots; cumulative mode uses the
        // continuous curve scale across [leftMargin, width - rightMargin].
        const curveScale = scaleSeries(series, leftMargin, width - rightMargin);
        const bars = barLayout(series, leftMargin, width - rightMargin);
        const xs = mode === 'interval' ? bars.xs : curveScale.xs;
        const ys = values.map(value => yAt(value));
        const radius = dotRadius(points.length);
        const temporalGaps = series.mode === 'temporal' ? gapAfter(series.points) : undefined;
        const temporalXEnds = series.mode === 'temporal' ? (curveScale.xEnds ?? curveScale.xs) : undefined;
        const seriesHasCostBreakdown = points.some(hasCostBreakdown);
        const useStackedCumulative = mode === 'cumulative'
            && (effectiveMetric === 'tokens' ? points.some(hasBucketBreakdown) : seriesHasCostBreakdown);
        const bandValue = (point, key) => effectiveMetric === 'cost' ? (point[COST_BUCKET_BY_TOKEN[key]] ?? 0) : (point[key] ?? 0);
        const stackedBands = [];
        if (useStackedCumulative) {
            const activeKeys = STACK_BUCKET_ORDER.filter(key => hiddenBuckets?.has(key) !== true && points.some(point => bandValue(point, key) > 0));
            let prevAcc = points.map(() => 0);
            for (let bi = 0; bi < activeKeys.length; bi += 1) {
                const key = activeKeys[bi];
                const nextAcc = points.map((point, idx) => prevAcc[idx] + bandValue(point, key));
                const lowerYs = prevAcc.map(yAt);
                const upperYs = nextAcc.map(yAt);
                const { bandPath, strokePath } = smoothStackedBandPath({
                    xs: curveScale.xs,
                    upperYs,
                    lowerYs,
                    yZero,
                    gaps: temporalGaps,
                    xEnds: temporalXEnds,
                    hold: 'previous',
                });
                stackedBands.push({
                    key,
                    color: bucketColorValue(key),
                    bandPath,
                    strokePath,
                    upperYs,
                    isTop: bi === activeKeys.length - 1,
                });
                prevAcc = nextAcc;
            }
        }
        const linePath = mode === 'cumulative' && (!useStackedCumulative || stackedBands.length === 0)
            ? smoothSeriesPath({
                xs: curveScale.xs,
                ys,
                yZero,
                gaps: temporalGaps,
                xEnds: temporalXEnds,
                hold: 'previous',
            })
            : '';
        const area = mode === 'cumulative' && linePath !== '' ? areaPath(linePath, curveScale.xs, yZero) : '';
        const hasAnyFailures = points.some(point => (point.failures ?? 0) > 0);
        const hasAnyCompactions = points.some(point => (point.compactions ?? 0) > 0);
        const hasAnyAuxMarkers = points.some(point => point.isAux !== true && (point.auxDetails?.length ?? 0) > 0);
        const hasAnyAdvisoryAccepted = points.some(point => point.advisories?.some(item => item.outcome === 'accepted') === true);
        const hasAnyAdvisoryDeclined = points.some(point => point.advisories?.some(item => item.outcome === 'declined') === true);
        const hasAnyAdvisoryIgnored = points.some(point => point.advisories?.some(item => item.outcome !== 'accepted' && item.outcome !== 'declined') === true);
        const hasAnyImageCompressed = points.some(point => (point.imageCompressions?.length ?? 0) > 0);
        const hasAnyPeakCost = points.some(point => (point.peakCost ?? 0) > 0);
        const splitPeakCost = effectiveMetric === 'cost' && !seriesHasCostBreakdown && hasAnyPeakCost;
        const peakBands = computePeakBandRanges({
            series,
            mode,
            peakSlots,
            leftEdge: leftMargin,
            rightEdge: width - rightMargin,
            barWidth: bars.barWidth,
        });
        const barSegments = mode === 'interval'
            ? points.map((point, index) => stackedBarSegments({
                point,
                metric: effectiveMetric,
                x: xs[index] - bars.barWidth / 2,
                width: bars.barWidth,
                yZero,
                innerHeight,
                top,
                hiddenBuckets,
                splitPeakCost,
            }))
            : null;
        const hitExtents = points.map((_, index) => {
            if (points.length === 1)
                return { start: leftMargin, width: width - leftMargin - rightMargin };
            const center = xs[index];
            const before = index === 0 ? undefined : xs[index - 1];
            const after = index === points.length - 1 ? undefined : xs[index + 1];
            const toPrev = before === undefined ? bars.colWidth / 2 : (center - before) / 2;
            const toNext = after === undefined ? bars.colWidth / 2 : (after - center) / 2;
            const halfLeft = Math.max(toPrev, HIT_TARGET_FLOOR);
            const halfRight = Math.max(toNext, HIT_TARGET_FLOOR);
            const start = Math.max(leftMargin, center - halfLeft);
            const end = Math.min(width - rightMargin, center + halfRight);
            return { start, width: Math.max(HIT_TARGET_FLOOR * 2, end - start) };
        });
        const xAxisLabels = labelIndices(xs, points.map(point => point.label));
        return {
            top,
            ticks,
            avgValue,
            rightMargin,
            innerHeight,
            y: yAt,
            yZero,
            bars,
            xs,
            radius,
            useStackedCumulative,
            stackedBands,
            linePath,
            area,
            hasAnyFailures,
            hasAnyCompactions,
            hasAnyAuxMarkers,
            hasAnyAdvisoryAccepted,
            hasAnyAdvisoryDeclined,
            hasAnyAdvisoryIgnored,
            hasAnyImageCompressed,
            splitPeakCost,
            peakBands,
            barSegments,
            hitExtents,
            xAxisLabels,
        };
    }, [series, points, values, mode, effectiveMetric, showAverage, height, width, leftMargin, hiddenBuckets, peakSlots]);
    if (series === null || points.length === 0 || geometry === null) {
        return _jsx("p", { className: styles['empty'], children: t('chart.empty') });
    }
    const { ticks, avgValue, rightMargin, innerHeight, y, yZero, bars, xs, radius, useStackedCumulative, stackedBands, linePath, area, hasAnyFailures, hasAnyCompactions, hasAnyAuxMarkers, hasAnyAdvisoryAccepted, hasAnyAdvisoryDeclined, hasAnyAdvisoryIgnored, hasAnyImageCompressed, splitPeakCost, peakBands, barSegments, hitExtents, xAxisLabels, } = geometry;
    const activePoint = displayIndex === null ? null : points[displayIndex] ?? null;
    const activeValue = displayIndex === null ? 0 : (values[displayIndex] ?? 0);
    const bandValueOf = (point, key) => effectiveMetric === 'cost' ? (point[COST_BUCKET_BY_TOKEN[key]] ?? 0) : (point[key] ?? 0);
    const chartAria = mode === 'cumulative'
        ? t('chart.ariaCumulative')
        : series.kind === 'sequence'
            ? t('chart.ariaSequence')
            : series.mode === 'temporal'
                ? t('chart.ariaRequests')
                : hours !== undefined ? t('chart.ariaHour') : t('chart.aria');
    const isScrollQuiet = () => nowMs() - lastScrollAtRef.current < SCROLL_HOVER_QUIET_MS;
    const handleSvgMouseEnter = (event) => {
        if (isScrollQuiet())
            return;
        svgRectRef.current = event.currentTarget.getBoundingClientRect();
    };
    const handleSvgMouseLeave = () => {
        svgRectRef.current = null;
        keyboardFocusRef.current = false;
        setActive(current => (current === null ? current : null));
    };
    const handleMouseMove = (event) => {
        if (points.length <= 1 || isScrollQuiet())
            return;
        const rect = svgRectRef.current ?? event.currentTarget.getBoundingClientRect();
        svgRectRef.current = rect;
        if (rect.width <= 0)
            return;
        const svgX = ((event.clientX - rect.left) / rect.width) * width;
        let closest = 0;
        let minDiff = Math.abs(xs[0] - svgX);
        for (let i = 1; i < xs.length; i += 1) {
            const diff = Math.abs(xs[i] - svgX);
            if (diff < minDiff) {
                minDiff = diff;
                closest = i;
            }
        }
        keyboardFocusRef.current = false;
        setActive(current => (current === closest ? current : closest));
    };
    const handlePointActivate = (point, index) => {
        if (onDayClick !== undefined && point.drillDay !== undefined) {
            onDayClick(point.drillDay);
            return;
        }
        if (externalTooltip) {
            setPinned(current => (current === index ? null : index));
        }
    };
    const handleKeyDown = (event, point, index) => {
        if (event.key === 'Escape' && externalTooltip) {
            setPinned(null);
            return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
            if (onDayClick !== undefined && point.drillDay !== undefined) {
                event.preventDefault();
                onDayClick(point.drillDay);
                return;
            }
            if (externalTooltip) {
                event.preventDefault();
                setPinned(current => (current === index ? null : index));
            }
        }
    };
    // Adaptive gradient stop opacities for cumulative mode (light vs dark, token vs cost).
    const gradColor = effectiveMetric === 'cost'
        ? 'light-dark(#b45309, #f59e0b)'
        : 'var(--dsw-alias-label-primary)';
    const gradStops = isLight
        ? (effectiveMetric === 'cost' ? ['0.18', '0.05', '0.0'] : ['0.045', '0.012', '0.0'])
        : (effectiveMetric === 'cost' ? ['0.28', '0.09', '0.0'] : ['0.16', '0.045', '0.0']);
    const bandTopOpacity = isLight ? '0.25' : '0.34';
    const bandBottomOpacity = isLight ? '0.06' : '0.09';
    const clipSplitX = displayIndex !== null ? xs[displayIndex] : width;
    const renderCumulativeGraphic = () => {
        if (useStackedCumulative && stackedBands.length > 0) {
            return (_jsxs(_Fragment, { children: [stackedBands.map(band => (band.bandPath !== ''
                        ? (_jsx("path", { d: band.bandPath, fill: `url(#${gradientId}-${band.key})`, className: styles['area'], "data-cumulative-band": band.key }, `band-${band.key}`))
                        : null)), stackedBands.map(band => (band.strokePath !== ''
                        ? (_jsx("path", { d: band.strokePath, stroke: band.color, strokeWidth: band.isTop ? 1.85 : 1.25, strokeOpacity: band.isTop ? 0.96 : 0.78, className: styles['bandStroke'], "data-cumulative-stroke": band.key }, `stroke-${band.key}`))
                        : null))] }));
        }
        return (_jsxs(_Fragment, { children: [area !== '' ? _jsx("path", { d: area, fill: `url(#${gradientId})`, className: styles['area'] }) : null, linePath !== ''
                    ? (_jsx("path", { d: linePath, className: effectiveMetric === 'cost' ? `${styles['line']} ${styles['lineCost']}` : styles['line'] }))
                    : null] }));
    };
    // Tooltip horizontal/vertical placement inside `.stage`.
    const tooltipStyle = !externalTooltip && activePoint !== null && displayIndex !== null
        ? (() => {
            const cx = xs[displayIndex];
            const cy = y(activeValue);
            const effectiveTipWidth = Math.min(TOOLTIP_MAX_WIDTH, Math.max(0, width - 8));
            const preferRight = cx + effectiveTipWidth + 16 < width;
            const rawLeft = preferRight ? cx + 12 : cx - effectiveTipWidth - 12;
            const maxLeft = Math.max(4, width - effectiveTipWidth - 4);
            const leftPx = Math.max(4, Math.min(rawLeft, maxLeft));
            const topPx = Math.max(4, Math.min(cy - 20, Math.max(4, height - 128)));
            return { left: `${leftPx.toFixed(1)}px`, top: `${topPx.toFixed(1)}px` };
        })()
        : undefined;
    const chartSurface = (_jsxs("div", { className: styles['chartWrap'], style: floorWidth > 0 ? { minWidth: `${floorWidth}px` } : undefined, children: [_jsxs("svg", { role: "img", "aria-label": chartAria, height: height, style: { height: `${height}px` }, viewBox: `0 0 ${width} ${height}`, ref: svgRef, className: `${styles['chart']} ${isLight ? styles['chartLight'] : ''}`.trim(), "data-theme": isLight ? 'light' : 'dark', "data-chart-mode": mode, "data-chart-metric": effectiveMetric, onMouseEnter: handleSvgMouseEnter, onMouseMove: handleMouseMove, onMouseLeave: handleSvgMouseLeave, children: [mode === 'cumulative'
                        ? (_jsxs("defs", { children: [_jsxs("linearGradient", { id: gradientId, x1: "0", y1: "0", x2: "0", y2: "1", children: [_jsx("stop", { offset: "0%", stopColor: gradColor, stopOpacity: gradStops[0] }), _jsx("stop", { offset: "55%", stopColor: gradColor, stopOpacity: gradStops[1] }), _jsx("stop", { offset: "100%", stopColor: gradColor, stopOpacity: gradStops[2] })] }), STACK_BUCKET_ORDER.map(key => {
                                    const color = bucketColorValue(key);
                                    return (_jsxs("linearGradient", { id: `${gradientId}-${key}`, x1: "0", y1: "0", x2: "0", y2: "1", children: [_jsx("stop", { offset: "0%", stopColor: color, stopOpacity: bandTopOpacity }), _jsx("stop", { offset: "100%", stopColor: color, stopOpacity: bandBottomOpacity })] }, key));
                                }), _jsx("clipPath", { id: `${gradientId}-clip-left`, children: _jsx("rect", { x: 0, y: 0, width: clipSplitX, height: height }) }), _jsx("clipPath", { id: `${gradientId}-clip-right`, children: _jsx("rect", { x: clipSplitX, y: 0, width: Math.max(0, width - clipSplitX), height: height }) })] }))
                        : null, peakBands.length > 0
                        ? (_jsx("g", { pointerEvents: "none", "data-peak-bands": "true", children: peakBands.map((band, bandIdx) => (_jsxs("g", { "data-peak-band": "true", children: [_jsx("rect", { x: band.x, y: TOP, width: band.width, height: innerHeight, rx: 3, className: styles['peakBand'] }), _jsx("rect", { x: band.x, y: TOP, width: band.width, height: 1.5, className: styles['peakBandTop'] }), band.width >= 28
                                        ? (_jsx("text", { x: band.x + band.width / 2, y: TOP + 11, textAnchor: "middle", className: styles['peakBandText'], children: t('chart.peakBandLabel') }))
                                        : null] }, bandIdx))) }))
                        : null, ticks.map(tick => (_jsxs("g", { children: [_jsx("line", { x1: leftMargin, y1: y(tick), x2: width - rightMargin, y2: y(tick), className: styles['grid'] }), _jsx("text", { x: leftMargin - 6, y: y(tick) + 3, textAnchor: "end", className: styles['tick'], children: formatAxisValue(tick, effectiveMetric, view) })] }, tick))), _jsx("line", { x1: leftMargin, y1: yZero, x2: width - rightMargin, y2: yZero, className: styles['axis'] }), mode === 'interval' && displayIndex !== null
                        ? (_jsx("rect", { x: xs[displayIndex] - bars.colWidth / 2, y: TOP, width: bars.colWidth, height: innerHeight, rx: 4, className: styles['hoverCol'] }))
                        : null, mode === 'interval' && barSegments !== null
                        ? (_jsx("g", { "data-bars": "true", children: points.map((point, index) => {
                                const segs = barSegments[index];
                                if (segs.length === 0)
                                    return null;
                                const modelMuted = highlightModel !== undefined && highlightModel !== null && highlightModel !== ''
                                    && !(point.models?.includes(highlightModel) ?? false);
                                const isActive = displayIndex === index;
                                const isOtherDimmed = displayIndex !== null && !isActive;
                                const isAuxBar = point.isAux === true;
                                const groupClass = [
                                    styles['barGroup'],
                                    isAuxBar ? styles['barGroupAux'] : '',
                                    isActive ? styles['barGroupActive'] : '',
                                    isOtherDimmed ? styles['barGroupDim'] : (modelMuted ? styles['barGroupModelDim'] : ''),
                                ].filter(Boolean).join(' ');
                                return (_jsx("g", { className: groupClass, "data-bar-index": index, "data-aux-bar": isAuxBar ? 'true' : undefined, "data-model-muted": modelMuted ? 'true' : undefined, children: segs.map(seg => (_jsx("path", { d: seg.path, className: `${styles['barSeg']} ${segmentColorClass(seg.key, effectiveMetric)}`, "data-bucket-seg": seg.key }, seg.key))) }, point.key));
                            }) }))
                        : null, avgValue !== null
                        ? (_jsxs("g", { pointerEvents: "none", "data-average-line": "true", children: [_jsx("line", { x1: leftMargin, y1: y(avgValue), x2: width - rightMargin, y2: y(avgValue), className: styles['avgLine'] }), _jsx("text", { x: width - rightMargin + 5, y: y(avgValue) + 3, className: styles['avgLabel'], children: t('chart.avg', { value: formatAxisValue(avgValue, effectiveMetric, view) }) })] }))
                        : null, mode === 'cumulative'
                        ? (_jsxs(_Fragment, { children: [_jsx("g", { clipPath: `url(#${gradientId}-clip-left)`, "data-cumulative-left": "true", children: renderCumulativeGraphic() }), displayIndex !== null
                                    ? (_jsx("g", { clipPath: `url(#${gradientId}-clip-right)`, className: styles['cumulativeDim'], "data-cumulative-right": "true", children: renderCumulativeGraphic() }))
                                    : null] }))
                        : null, mode === 'cumulative' && activePoint !== null && displayIndex !== null
                        ? (_jsx("g", { pointerEvents: "none", "data-cumulative-active-dots": "true", children: useStackedCumulative && stackedBands.length > 0
                                ? (() => {
                                    const visibleDots = stackedBands.filter(band => bandValueOf(activePoint, band.key) > 0);
                                    if (visibleDots.length === 0)
                                        return null;
                                    const topDot = visibleDots[visibleDots.length - 1];
                                    return (_jsxs(_Fragment, { children: [_jsx("circle", { cx: xs[displayIndex], cy: topDot.upperYs[displayIndex], r: radius + 4, fill: topDot.color, fillOpacity: isLight ? 0.16 : 0.22 }), visibleDots.map((band, dotIndex) => {
                                                const isTopDot = dotIndex === visibleDots.length - 1;
                                                return (_jsx("circle", { cx: xs[displayIndex], cy: band.upperYs[displayIndex], r: isTopDot ? radius + 0.3 : Math.max(2.4, radius - 0.3), fill: band.color, strokeWidth: isTopDot ? 2 : 1.5, className: styles['dotRing'], "data-cumulative-dot": band.key }, band.key));
                                            })] }));
                                })()
                                : (_jsxs(_Fragment, { children: [_jsx("circle", { cx: xs[displayIndex], cy: y(activeValue), r: radius + 4, className: effectiveMetric === 'cost' ? styles['dotHaloCost'] : styles['dotHalo'] }), _jsx("circle", { cx: xs[displayIndex], cy: y(activeValue), r: radius + 0.2, className: effectiveMetric === 'cost' ? styles['dotActiveCost'] : styles['dotActive'] })] })) }))
                        : mode === 'cumulative' && points.length >= 1
                            ? (() => {
                                const lastIdx = points.length - 1;
                                const topBand = stackedBands[stackedBands.length - 1];
                                const endY = topBand !== undefined ? topBand.upperYs[lastIdx] : y(values[lastIdx] ?? 0);
                                const endColor = topBand !== undefined ? topBand.color : gradColor;
                                return (_jsxs("g", { pointerEvents: "none", "data-end-anchor": "true", children: [_jsx("circle", { cx: xs[lastIdx], cy: endY, r: radius + 3.8, fill: endColor, fillOpacity: isLight ? 0.16 : 0.22 }), _jsx("circle", { cx: xs[lastIdx], cy: endY, r: radius, fill: endColor, strokeWidth: 1.8, className: styles['dotRing'] })] }));
                            })()
                            : null, displayIndex !== null
                        ? (_jsxs(_Fragment, { children: [_jsx("line", { x1: xs[displayIndex], y1: TOP, x2: xs[displayIndex], y2: yZero, className: styles['guide'], pointerEvents: "none" }), externalTooltip && activePoint !== null
                                    ? (() => {
                                        const pillLabel = formatMetricValue(activeValue, effectiveMetric, view);
                                        const pillW = Math.max(46, Math.min(82, pillLabel.length * 7 + 14));
                                        const pillX = Math.min(Math.max(leftMargin, xs[displayIndex] - pillW / 2), width - rightMargin - pillW);
                                        const pillY = Math.max(2, y(activeValue) - 18);
                                        return (_jsxs("g", { pointerEvents: "none", "data-active-pill": "true", children: [_jsx("rect", { x: pillX, y: pillY, width: pillW, height: 15, rx: 4, className: styles['activePillBg'] }), _jsx("text", { x: pillX + pillW / 2, y: pillY + 11, textAnchor: "middle", className: styles['activePillText'], children: pillLabel })] }));
                                    })()
                                    : null] }))
                        : null, hasAnyFailures || hasAnyCompactions || hasAnyAuxMarkers || hasAnyAdvisoryAccepted || hasAnyAdvisoryDeclined || hasAnyAdvisoryIgnored || hasAnyImageCompressed
                        ? (_jsx("g", { pointerEvents: "none", "data-event-markers": "true", children: points.map((point, index) => {
                                const markers = [];
                                if ((point.compactions ?? 0) > 0)
                                    markers.push('compaction');
                                if ((point.failures ?? 0) > 0)
                                    markers.push('failure');
                                if (point.isAux !== true && (point.auxDetails?.length ?? 0) > 0)
                                    markers.push('aux');
                                if (point.advisories !== undefined && point.advisories.length > 0) {
                                    if (point.advisories.some(item => item.outcome === 'accepted'))
                                        markers.push('advisory-accepted');
                                    if (point.advisories.some(item => item.outcome === 'declined'))
                                        markers.push('advisory-declined');
                                    if (point.advisories.some(item => item.outcome !== 'accepted' && item.outcome !== 'declined')) {
                                        markers.push('advisory-ignored');
                                    }
                                }
                                if (point.imageCompressions !== undefined && point.imageCompressions.length > 0) {
                                    markers.push('image-compressed');
                                }
                                if (markers.length === 0)
                                    return null;
                                const cx = xs[index];
                                const my = yZero + 6.5;
                                return (_jsx("g", { children: markers.map((kind, mIdx) => {
                                        const mx = cx + (mIdx - (markers.length - 1) / 2) * 6.2;
                                        if (kind === 'compaction') {
                                            return (_jsx("polygon", { points: `${mx.toFixed(1)},${(my - 2.8).toFixed(1)} ${(mx - 2.8).toFixed(1)},${(my + 2.2).toFixed(1)} ${(mx + 2.8).toFixed(1)},${(my + 2.2).toFixed(1)}`, className: styles['markerCompaction'], "data-marker": "compaction" }, "compaction"));
                                        }
                                        if (kind === 'failure') {
                                            return (_jsx("circle", { cx: mx, cy: my, r: 2.2, className: styles['markerFailure'], "data-marker": "failure" }, "failure"));
                                        }
                                        if (kind === 'aux') {
                                            return (_jsx("polygon", { points: `${mx.toFixed(1)},${(my - 2.7).toFixed(1)} ${(mx + 2.7).toFixed(1)},${my.toFixed(1)} ${mx.toFixed(1)},${(my + 2.7).toFixed(1)} ${(mx - 2.7).toFixed(1)},${my.toFixed(1)}`, className: styles['markerAux'], "data-marker": "aux" }, "aux"));
                                        }
                                        if (kind === 'advisory-accepted') {
                                            return (_jsx("rect", { x: mx - 2.4, y: my - 2.4, width: 4.8, height: 4.8, rx: 1, className: styles['markerAdvisoryAccepted'], "data-marker": "advisory-accepted" }, "advisory-accepted"));
                                        }
                                        if (kind === 'advisory-declined') {
                                            return (_jsx("rect", { x: mx - 2.3, y: my - 2.3, width: 4.6, height: 4.6, rx: 1, className: styles['markerAdvisoryDeclined'], "data-marker": "advisory-declined" }, "advisory-declined"));
                                        }
                                        if (kind === 'image-compressed') {
                                            return (_jsx("polygon", { points: `${(mx - 2.7).toFixed(1)},${(my - 2.3).toFixed(1)} ${(mx + 2.7).toFixed(1)},${(my - 2.3).toFixed(1)} ${mx.toFixed(1)},${(my + 2.6).toFixed(1)}`, className: styles['markerImageCompressed'], "data-marker": "image-compressed" }, "image-compressed"));
                                        }
                                        return (_jsx("circle", { cx: mx, cy: my, r: 2.2, className: styles['markerAdvisoryIgnored'], "data-marker": "advisory-ignored" }, "advisory-ignored"));
                                    }) }, point.key));
                            }) }))
                        : null, points.map((point, index) => {
                        const hit = hitExtents[index];
                        const clickable = externalTooltip || (onDayClick !== undefined && point.drillDay !== undefined);
                        return (_jsx("rect", { x: hit.start, y: TOP, width: hit.width, height: innerHeight + 12, fill: "transparent", "aria-label": tipOf(t, point, mode, effectiveMetric, values[index] ?? 0, view), role: "button", tabIndex: 0, className: clickable ? `${styles['hit']} ${styles['hitClickable']}` : styles['hit'], onMouseEnter: () => {
                                if (isScrollQuiet())
                                    return;
                                keyboardFocusRef.current = false;
                                setActive(current => (current === index ? current : index));
                            }, onFocus: () => {
                                keyboardFocusRef.current = true;
                                setActive(current => (current === index ? current : index));
                            }, onBlur: () => {
                                keyboardFocusRef.current = false;
                                setActive(current => current === index ? null : current);
                            }, onClick: () => handlePointActivate(point, index), onKeyDown: event => handleKeyDown(event, point, index) }, point.key));
                    }), xAxisLabels.map(index => (_jsx("text", { x: xs[index], y: height - 6, textAnchor: index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle', className: styles['tick'], children: points[index].label }, index)))] }), activePoint !== null && tooltipStyle !== undefined
                ? (() => {
                    const showCostBuckets = effectiveMetric === 'cost' && hasCostBreakdown(activePoint);
                    const showBuckets = showCostBuckets || hasBucketBreakdown(activePoint);
                    const rawTotal = showCostBuckets ? (activePoint.cost ?? 0) : activePoint.tokens;
                    const hit = hitRatePct(activePoint);
                    const showCost = costAvailable && activePoint.cost !== undefined;
                    const showModels = activePoint.models !== undefined && activePoint.models.length > 0;
                    const canDrill = onDayClick !== undefined && activePoint.drillDay !== undefined;
                    const auxDetails = activePoint.auxDetails;
                    const auxTotalCount = auxDetails?.reduce((sum, item) => sum + item.count, 0) ?? 0;
                    const showAttachedAux = activePoint.isAux !== true && auxDetails !== undefined && auxDetails.length > 0;
                    const auxBadgeText = activePoint.isAux === true
                        ? (activePoint.auxKind !== undefined ? auxKindLabel(activePoint.auxKind, t) : t('chart.aux.badge'))
                        : null;
                    const activeTokens = activeTokensOf(activePoint, hiddenBuckets);
                    return (_jsxs("div", { className: styles['tooltip'], style: tooltipStyle, role: "tooltip", "data-trend-tooltip": "true", children: [_jsxs("div", { className: styles['tipHead'], children: [_jsxs("span", { className: styles['tipTitle'], children: [activePoint.full, activePoint.peak === true
                                                ? _jsx("span", { className: styles['tipPeakBadge'], "data-peak-badge": "true", children: t('chart.peak.badge') })
                                                : null, auxBadgeText !== null
                                                ? _jsx("span", { className: styles['tipAuxBadge'], "data-aux-badge": "true", children: auxBadgeText })
                                                : null] }), activePoint.requests !== undefined
                                        ? (_jsxs("span", { className: styles['tipReq'], children: [t('chart.tooltip.requests', { count: String(activePoint.requests) }), (activePoint.failures ?? 0) > 0
                                                    ? _jsxs("span", { className: styles['tipFailCount'], children: ["/", activePoint.failures] })
                                                    : null] }))
                                        : null] }), showModels
                                ? (_jsx("div", { className: styles['tipModels'], children: t('chart.tooltip.models', { models: activePoint.models.join(' · ') }) }))
                                : null, showBuckets
                                ? (_jsx("div", { className: styles['tipRows'], children: BUCKET_DISPLAY_ORDER.map(key => {
                                        const val = showCostBuckets
                                            ? (activePoint[COST_BUCKET_BY_TOKEN[key]] ?? 0)
                                            : (activePoint[key] ?? 0);
                                        const hidden = hiddenBuckets?.has(key) === true;
                                        const pct = rawTotal > 0 ? Math.round((val / rawTotal) * 100) : null;
                                        return (_jsxs("div", { className: hidden ? `${styles['tipRow']} ${styles['tipRowHidden']}` : styles['tipRow'], children: [_jsxs("span", { className: styles['tipBucketLabel'], children: [_jsx("span", { className: `${styles['dotBadge']} ${bucketDotClass(key)}`, "aria-hidden": "true" }), t(bucketLabelKey(key))] }), _jsxs("span", { className: styles['tipBucketVal'], children: [showCostBuckets ? formatCost(val, view) : formatTokens(val), pct !== null && val > 0 ? _jsxs("span", { className: styles['tipPct'], children: [pct, "%"] }) : null] })] }, key));
                                    }) }))
                                : null, _jsxs("div", { className: styles['tipFoot'], children: [_jsxs("span", { className: styles['tipTotal'], children: [mode === 'cumulative' ? t('chart.tooltip.cumulative') : t('chart.tooltip.total'), ' ', _jsx("strong", { children: formatMetricValue(activeValue, effectiveMetric, view) })] }), _jsxs("span", { className: styles['tipMeta'], children: [showCostBuckets
                                                ? (activeTokens > 0 || hasBucketBreakdown(activePoint)
                                                    ? _jsx("span", { children: formatTokens(activeTokens) })
                                                    : null)
                                                : (showCost ? _jsx("span", { className: styles['tipCost'], children: formatCost(activePoint.cost, view) }) : null), hit !== null ? _jsx("span", { className: styles['tipHit'], children: hit }) : null] })] }), showCost && (activePoint.peakCost ?? 0) > 0
                                ? (() => {
                                    const peakVal = Math.min(activePoint.cost, activePoint.peakCost);
                                    const offPeakVal = Math.max(0, activePoint.cost - peakVal);
                                    return (_jsxs("div", { className: styles['tipPeakRow'], "data-peak-tooltip": "true", children: [_jsx("span", { className: styles['tipPeakDot'], "aria-hidden": "true" }), offPeakVal > 1e-6
                                                ? t('chart.tooltip.peakSplit', {
                                                    peak: formatCost(peakVal, view),
                                                    offPeak: formatCost(offPeakVal, view),
                                                })
                                                : t('chart.tooltip.peakOnly')] }));
                                })()
                                : null, (activePoint.compactions ?? 0) > 0
                                ? (_jsxs("div", { className: styles['tipAlertCompaction'], children: ["\u25B2 ", t('chart.tooltip.compactions', { count: String(activePoint.compactions) })] }))
                                : null, (activePoint.failures ?? 0) > 0
                                ? (_jsxs("div", { className: styles['tipAlertFailure'], children: ["\u25CF ", t('chart.tooltip.failures', { count: String(activePoint.failures) })] }))
                                : null, showAttachedAux
                                ? (_jsxs("div", { className: styles['tipAlertAux'], "data-aux-tooltip": "true", children: ["\u25C6 ", t('chart.tooltip.aux', {
                                            count: String(auxTotalCount),
                                            detail: formatAuxBreakdown(auxDetails, effectiveMetric, costAvailable, view, t),
                                        })] }))
                                : null, activePoint.advisories !== undefined && activePoint.advisories.length > 0
                                ? (_jsx("div", { className: styles['tipAdvisoryList'], "data-advisory-tooltip": "true", children: activePoint.advisories.slice(0, 3).map(adv => {
                                        const cls = adv.outcome === 'accepted'
                                            ? styles['tipAlertAdvisoryAccepted']
                                            : adv.outcome === 'declined'
                                                ? styles['tipAlertAdvisoryDeclined']
                                                : styles['tipAlertAdvisoryIgnored'];
                                        const glyph = adv.outcome === 'accepted' ? '■' : adv.outcome === 'declined' ? '□' : '○';
                                        const levelText = t(adv.level === 'critical' ? 'advisory.level.critical' : 'advisory.level.warn');
                                        const outcomeText = t(`advisory.outcome.${adv.outcome}`);
                                        const reasonPart = adv.reason !== undefined && adv.reason !== ''
                                            ? t('advisory.reasonSuffix', { reason: adv.reason })
                                            : '';
                                        const savedPart = adv.savedTokens !== undefined && adv.savedTokens > 0
                                            ? ` · -${formatTokens(adv.savedTokens)}`
                                            : '';
                                        return (_jsxs("div", { className: cls, children: [glyph, " ", t('chart.tooltip.advisory', { level: levelText, outcome: outcomeText }), reasonPart, savedPart] }, adv.id));
                                    }) }))
                                : null, activePoint.imageCompressions !== undefined && activePoint.imageCompressions.length > 0
                                ? (() => {
                                    const imgs = activePoint.imageCompressions;
                                    const totalSaved = imgs.reduce((sum, item) => sum + item.savedBytes, 0);
                                    const userCount = imgs.filter(item => item.source === 'user').length;
                                    const toolCount = imgs.filter(item => item.source === 'tool').length;
                                    const first = imgs[0];
                                    const turnStep = first?.turn !== undefined
                                        ? `T${first.turn}${first.step !== undefined ? `/S${first.step}` : ''}`
                                        : '';
                                    const srcParts = [];
                                    if (userCount > 0)
                                        srcParts.push(t('chart.tooltip.imageCompressedUser', { count: String(userCount) }));
                                    if (toolCount > 0)
                                        srcParts.push(t('chart.tooltip.imageCompressedTool', { count: String(toolCount) }));
                                    return (_jsxs("div", { className: styles['tipAlertImageCompressed'], "data-image-compression-tooltip": "true", children: ["\u25BC ", t('chart.tooltip.imageCompressed', {
                                                count: String(imgs.length),
                                                saved: formatCompactBytes(totalSaved),
                                                source: srcParts.join(' · '),
                                            }), turnStep !== '' ? ` · ${turnStep}` : ''] }));
                                })()
                                : null, canDrill
                                ? _jsx("div", { className: styles['tipDrillHint'], children: t('chart.tooltip.drillHint') })
                                : null] }));
                })()
                : null] }));
    return (_jsxs("div", { className: styles['stage'], children: [floorWidth > 0
                ? _jsx("div", { className: styles['scrollWrap'], "data-trend-scroll": "true", children: chartSurface })
                : chartSurface, hasAnyFailures || hasAnyCompactions || hasAnyAuxMarkers || hasAnyAdvisoryAccepted || hasAnyAdvisoryDeclined || hasAnyAdvisoryIgnored || hasAnyImageCompressed || peakBands.length > 0 || (mode === 'interval' && splitPeakCost)
                ? (_jsxs("div", { className: styles['markerFoot'], children: [mode === 'interval' && splitPeakCost
                            ? (_jsxs(_Fragment, { children: [_jsxs("span", { className: styles['markerItem'], "data-legend-cost-peak": "true", children: [_jsx("span", { className: styles['markerSwatchPeak'], "aria-hidden": "true" }), t('chart.legend.costPeak')] }), _jsxs("span", { className: styles['markerItem'], "data-legend-cost-offpeak": "true", children: [_jsx("span", { className: styles['markerSwatchOffPeak'], "aria-hidden": "true" }), t('chart.legend.costOffPeak')] })] }))
                            : null, peakBands.length > 0
                            ? (_jsxs("span", { className: styles['markerItem'], "data-legend-peak-band": "true", children: [_jsx("span", { className: styles['markerSwatchBand'], "aria-hidden": "true" }), t('chart.legend.peakBand')] }))
                            : null, hasAnyFailures
                            ? (_jsxs("span", { className: styles['markerItem'], children: [_jsx("span", { className: styles['markerDot'], "aria-hidden": "true" }), t('chart.legend.failures')] }))
                            : null, hasAnyCompactions
                            ? (_jsxs("span", { className: styles['markerItem'], children: [_jsx("span", { className: styles['markerTri'], "aria-hidden": "true" }), t('chart.legend.compaction')] }))
                            : null, hasAnyAuxMarkers
                            ? (_jsxs("span", { className: styles['markerItem'], children: [_jsx("span", { className: styles['markerDiamond'], "aria-hidden": "true" }), t('chart.legend.aux')] }))
                            : null, hasAnyAdvisoryAccepted
                            ? (_jsxs("span", { className: styles['markerItem'], "data-legend-advisory-accepted": "true", children: [_jsx("span", { className: styles['markerSwatchAdvAccepted'], "aria-hidden": "true" }), t('chart.legend.advisoryAccepted')] }))
                            : null, hasAnyAdvisoryDeclined
                            ? (_jsxs("span", { className: styles['markerItem'], "data-legend-advisory-declined": "true", children: [_jsx("span", { className: styles['markerSwatchAdvDeclined'], "aria-hidden": "true" }), t('chart.legend.advisoryDeclined')] }))
                            : null, hasAnyAdvisoryIgnored
                            ? (_jsxs("span", { className: styles['markerItem'], "data-legend-advisory-ignored": "true", children: [_jsx("span", { className: styles['markerSwatchAdvIgnored'], "aria-hidden": "true" }), t('chart.legend.advisoryIgnored')] }))
                            : null, hasAnyImageCompressed
                            ? (_jsxs("span", { className: styles['markerItem'], "data-legend-image-compressed": "true", children: [_jsx("span", { className: styles['markerSwatchImgCompressed'], "aria-hidden": "true" }), t('chart.legend.imageCompressed')] }))
                            : null] }))
                : null] }));
}
export const TrendChart = memo(TrendChartInner);
//# sourceMappingURL=TrendChart.js.map