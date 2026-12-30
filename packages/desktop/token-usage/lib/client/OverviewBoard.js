import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * The dashboards' shared overview board (browser half): the metric cards
 * (the composite first card「请求数 · 运行开销」spanning two grid
 * tracks, then cost / total / hit rate and the four buckets), the pricing
 * status line, and the trend card — titled 趋势, plotting the day's 24
 * hours on a single-day window (fixed; no plot pick) and the daily rows
 * on any wider window. Both the main page and the settings panel render
 * this same board, so the two surfaces read as one.
 *
 * @module token-usage/client/OverviewBoard
 */
import { useCallback, useState } from 'react';
import { ActivityHeatmap, HeatmapLegend } from "./ActivityHeatmap.js";
import { BudgetBar } from "./BudgetBar.js";
import { costCardDisplay, excludedCostSubline } from "./ExcludedCostText.js";
import { buildOverviewKpiComparisons } from "./kpi-comparison.js";
import { costsAvailable } from "./PricingStatus.js";
import { PricingStatus } from "./PricingStatus.js";
import { BUCKET_DOTS, KPI_ICONS, StatCard, RequestsStatCard, OverheadPill, PeakCostPill } from "./StatCard.js";
import { BUCKET_DISPLAY_ORDER, BucketLegend, COST_BUCKET_BY_TOKEN, TrendChart, hasCostBreakdown, soloBucket, toggleHiddenBucket } from "./TrendChart.js";
import { HitRateText } from "./HitRateText.js";
import { formatCost, formatTokens, auxCallCount } from "./format.js";
import { totalTokens } from "./day.js";
import styles from './OverviewBoard.module.css';
import surface from './surface.module.css';
/**
 * Render the overview board: one metric row (the composite lead card
 * spans two tracks), the pricing status, and the trend card.
 */
export function OverviewBoard({ total, totalCost, excludedCost, excludedProviderCount, bucketCosts, peakBreakdown, peakSlots, costState, pricingUnavailableReason, associationStorageError, customPricingStorageError, cloudCoveredCustomPrices, aux, byDay, byHour, heatmapDays, heatmapEndDay, periodComparison, trendMode, onTrendModeChange, from, to, onOverheadActivate, onDrillDay, canExitDrill = false, onExitDrill, compact = false, view, budget, onOpenSettings, t, }) {
    const [internalMode, setInternalMode] = useState('interval');
    const [chartMetric, setChartMetric] = useState('tokens');
    const [hiddenBuckets, setHiddenBuckets] = useState(() => new Set());
    const [scrub, setScrub] = useState(null);
    const [heatmapSummary, setHeatmapSummary] = useState(null);
    const handleHeatmapSummary = useCallback((next) => {
        setHeatmapSummary(prev => (prev !== null && prev.weeks === next.weeks && prev.activeDays === next.activeDays ? prev : next));
    }, []);
    const activeMode = trendMode ?? internalMode;
    const isHeatmap = activeMode === 'heatmap';
    const setActiveMode = (next) => {
        setScrub(null);
        if (onTrendModeChange !== undefined) {
            onTrendModeChange(next);
        }
        else {
            setInternalMode(next);
        }
    };
    // A single-day window plots the day's 24 hours; any other window plots daily rows.
    const singleDay = from !== '' && from === to;
    const canPlotCost = costsAvailable(costState);
    const effectiveMetric = chartMetric === 'cost' && canPlotCost ? 'cost' : 'tokens';
    const hasCostBuckets = bucketCosts !== undefined
        || byDay.some(hasCostBreakdown)
        || byHour.some(hasCostBreakdown);
    const showBucketLegend = !isHeatmap && (effectiveMetric === 'tokens' || hasCostBuckets);
    const cardSize = compact ? 'sm' : 'lg';
    const effectiveTokens = hiddenBuckets.size === 0
        ? totalTokens(total)
        : BUCKET_DISPLAY_ORDER.reduce((sum, key) => hiddenBuckets.has(key) ? sum : sum + total[key], 0);
    const effectiveCost = hiddenBuckets.size === 0 || bucketCosts === undefined
        ? totalCost
        : BUCKET_DISPLAY_ORDER.reduce((sum, key) => hiddenBuckets.has(key) ? sum : sum + bucketCosts[COST_BUCKET_BY_TOKEN[key]], 0);
    const defaultScrub = isHeatmap
        ? (heatmapSummary !== null
            ? t('chart.heatmap.summary', {
                weeks: String(heatmapSummary.weeks),
                days: heatmapSummary.activeDays.toLocaleString(),
            })
            : '')
        : effectiveMetric === 'cost'
            ? t('chart.scrub.summary', { value: formatCost(effectiveCost, view), count: String(total.requests) })
            : t('chart.scrub.summary', { value: formatTokens(effectiveTokens), count: String(total.requests) });
    const costDisplay = costCardDisplay({
        totalCost,
        excludedCost,
        excludedProviderCount,
        costState,
        view,
    });
    const costSubline = excludedCostSubline(excludedCost, excludedProviderCount, costState, view, t);
    const kpiComparisons = buildOverviewKpiComparisons({
        total,
        totalCost,
        excludedCost,
        excludedSubline: costSubline,
        canPlotCost,
        periodComparison,
        view,
        t,
    });
    const deltaToneClass = (tone) => (tone === 'good'
        ? (styles['kpiDeltaGood'] ?? '')
        : tone === 'warn'
            ? (styles['kpiDeltaWarn'] ?? '')
            : (styles['kpiDeltaNeutral'] ?? ''));
    const renderKpiSubline = (item) => {
        if (item === undefined)
            return undefined;
        const deltaNode = item.deltaText !== undefined
            ? (_jsx("span", { className: deltaToneClass(item.deltaTone), "data-kpi-delta-tone": item.deltaTone ?? 'neutral', children: item.deltaText }))
            : null;
        if (deltaNode !== null && item.avgText !== undefined) {
            return (_jsxs(_Fragment, { children: [deltaNode, _jsx("span", { className: styles['kpiSublineSep'], "aria-hidden": "true", children: "\u00B7" }), _jsx("span", { children: item.avgText })] }));
        }
        if (deltaNode !== null && item.prefixVsPrev === true) {
            const template = t('stat.delta.vsPrev', { delta: '__DELTA__' });
            const [prefix, suffix] = template.split('__DELTA__');
            return (_jsxs(_Fragment, { children: [prefix, deltaNode, suffix] }));
        }
        if (deltaNode !== null)
            return deltaNode;
        return item.avgText;
    };
    const resolvedCostSubline = kpiComparisons.cost !== undefined
        ? renderKpiSubline(kpiComparisons.cost)
        : costSubline;
    const resolvedCostTooltip = kpiComparisons.cost?.tooltip;
    const scrubText = scrub !== null
        ? `${scrub.label} · ${scrub.valueText}${scrub.requests !== undefined ? ` · ${t('chart.tooltip.requests', { count: String(scrub.requests) })}` : ''}`
        : defaultScrub;
    return (_jsxs("div", { className: styles['board'], children: [_jsxs("div", { className: compact ? styles['metricGridCompact'] : styles['metricGrid'], children: [_jsx("div", { className: compact ? styles['leadSpanCompact'] : styles['leadSpan'], children: _jsx(RequestsStatCard, { requests: total.requests, failures: total.failures ?? 0, failuresByCode: total.failuresByCode, ...(compact
                                ? {
                                    labelExtra: (_jsx(OverheadPill, { requests: aux !== undefined ? auxCallCount(aux.total) : undefined, byKind: aux?.byKind, onActivate: onOverheadActivate, t: t })),
                                    // The narrow tile fits the count plus the failure
                                    // breakdown only as bare text — a capsule wraps to a
                                    // third line and stretches the whole grid row.
                                    failureBare: true,
                                }
                                : {
                                    overheadRequests: aux !== undefined ? auxCallCount(aux.total) : undefined,
                                    overheadByKind: aux?.byKind,
                                    onOverheadActivate,
                                }), size: cardSize, icon: KPI_ICONS.requests, subline: renderKpiSubline(kpiComparisons.requests), sublineTooltip: kpiComparisons.requests?.tooltip, t: t }) }), _jsx("div", { className: canPlotCost && peakBreakdown !== undefined && peakBreakdown.peakCost > 0 && totalCost > 0 ? styles['costCardWithPeak'] : styles['costCardSlot'], children: _jsx(StatCard, { size: cardSize, icon: KPI_ICONS.cost, accent: "cost", label: t('stat.cost'), value: costDisplay.value, valueMuted: costDisplay.valueMuted, subline: resolvedCostSubline, sublineTooltip: resolvedCostTooltip, ...(canPlotCost && peakBreakdown !== undefined && peakBreakdown.peakCost > 0 && totalCost > 0
                                ? { labelExtra: _jsx(PeakCostPill, { breakdown: peakBreakdown, totalCost: totalCost, view: view, t: t }) }
                                : {}) }) }), _jsx(StatCard, { size: cardSize, icon: KPI_ICONS.tokens, label: t('stat.totalTokens'), value: formatTokens(totalTokens(total)), subline: renderKpiSubline(kpiComparisons.tokens), sublineTooltip: kpiComparisons.tokens?.tooltip }), _jsx(StatCard, { size: cardSize, icon: KPI_ICONS.hit, accent: "hit", label: t('stat.hitRate'), value: _jsx(HitRateText, { totals: total }), subline: renderKpiSubline(kpiComparisons.hit), sublineTooltip: kpiComparisons.hit?.tooltip }), _jsx(StatCard, { size: cardSize, icon: BUCKET_DOTS.input, label: t('stat.input'), value: formatTokens(total.inputTokens) }), _jsx(StatCard, { size: cardSize, icon: BUCKET_DOTS.output, label: t('stat.output'), value: formatTokens(total.outputTokens) }), _jsx(StatCard, { size: cardSize, icon: BUCKET_DOTS.cacheRead, label: t('stat.cacheRead'), value: formatTokens(total.cacheReadTokens) }), _jsx(StatCard, { size: cardSize, icon: BUCKET_DOTS.cacheWrite, label: t('stat.cacheWrite'), value: formatTokens(total.cacheWriteTokens) })] }), _jsx(BudgetBar, { budget: budget, onOpenSettings: onOpenSettings, t: t }), _jsx(PricingStatus, { costState: costState, pricingUnavailableReason: pricingUnavailableReason, associationStorageError: associationStorageError, customPricingStorageError: customPricingStorageError, cloudCoveredCustomPrices: cloudCoveredCustomPrices, t: t }), _jsxs("div", { className: `${surface['surface']} ${styles['trendCard']}`, children: [_jsxs("div", { className: styles['trendHead'], children: [_jsxs("div", { className: styles['trendHeadLeft'], children: [_jsx("span", { className: styles['trendTitle'], children: t('trend.title') }), canExitDrill && onExitDrill !== undefined
                                        ? (_jsxs("button", { type: "button", className: styles['drillBack'], onClick: onExitDrill, children: ["\u2190 ", t('chart.drill.back')] }))
                                        : null, !compact ? _jsx("span", { className: styles['trendScrub'], children: scrubText }) : null] }), _jsxs("div", { className: styles['trendHeadRight'], children: [isHeatmap
                                        ? _jsx(HeatmapLegend, { metric: effectiveMetric, t: t })
                                        : showBucketLegend
                                            ? (_jsx(BucketLegend, { hiddenBuckets: hiddenBuckets, onToggle: bucket => setHiddenBuckets(current => toggleHiddenBucket(current, bucket)), onSolo: bucket => setHiddenBuckets(current => soloBucket(current, bucket)), onReset: () => setHiddenBuckets(new Set()), t: t }))
                                            : null, canPlotCost
                                        ? (_jsxs("div", { className: styles['segmented'], role: "group", "aria-label": t('chart.metric.label'), children: [_jsx("button", { type: "button", className: effectiveMetric === 'tokens' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": effectiveMetric === 'tokens', onClick: () => setChartMetric('tokens'), children: t('chart.metric.tokens') }), _jsx("button", { type: "button", className: effectiveMetric === 'cost' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": effectiveMetric === 'cost', onClick: () => setChartMetric('cost'), children: t('chart.metric.cost') })] }))
                                        : null, _jsxs("div", { className: styles['segmented'], role: "group", "aria-label": t('chart.mode.label'), children: [_jsx("button", { type: "button", className: activeMode === 'interval' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": activeMode === 'interval', onClick: () => setActiveMode('interval'), children: t('chart.mode.interval') }), _jsx("button", { type: "button", className: activeMode === 'cumulative' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": activeMode === 'cumulative', onClick: () => setActiveMode('cumulative'), children: t('chart.mode.cumulative') }), _jsx("button", { type: "button", className: activeMode === 'heatmap' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": activeMode === 'heatmap', onClick: () => setActiveMode('heatmap'), children: t('chart.mode.heatmap') })] })] })] }), isHeatmap
                        ? (_jsx(ActivityHeatmap, { heatmapDays: heatmapDays, fallbackDays: byDay, endDay: heatmapEndDay, metric: effectiveMetric, costAvailable: canPlotCost, view: view, from: from, to: to, compact: compact, onDayClick: onDrillDay, onActiveChange: setScrub, onSummaryChange: handleHeatmapSummary, t: t }))
                        : (_jsx(TrendChart, { rows: byDay, mode: activeMode, metric: effectiveMetric, view: view, costAvailable: canPlotCost, hiddenBuckets: hiddenBuckets, peakSlots: peakSlots, onActiveChange: setScrub, t: t, ...from !== '' ? { from } : {}, ...to !== '' ? { to } : {}, ...(singleDay ? { hours: byHour } : (onDrillDay !== undefined ? { onDayClick: onDrillDay } : {})) }))] })] }));
}
//# sourceMappingURL=OverviewBoard.js.map