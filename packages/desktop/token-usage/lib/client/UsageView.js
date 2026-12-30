import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * The conversation view tab "Usage" (browser half): one entry of the
 * `conversation.view` slot ring (beside Chat / Trajectory), rendering the
 * per-session token & cost dashboard for the ACTIVE conversation. The tab
 * shows the focused session's totals (successful requests with a failure
 * pill, 4 token buckets, cost, hit rate, TTFT average, decode throughput) with a
 * scope switch between the session alone and its whole subagent subtree, a
 * per-hour trend chart and the per-model table from the host stats route
 * (`root` + `scope` scoped), and a subagent table below — each row drill-in
 * switches the focus to that child.
 *
 * Data sources: token/cost figures come from the host route (the pricing
 * rule chain's authority). The header's TTFT and throughput come from the
 * framework's retained `sessionStats` projection (`useProjection`), which
 * covers history written before this plugin was installed; the SUBAGENT
 * table's two timing columns instead read `children[].timing`, folded by the
 * host from recorded requests (post-install, timed requests only). A
 * footnote states both scopes so the difference is not a surprise.
 *
 * The subagent table's rows come from two sources: the session mirror lists
 * the LOCAL children (which is what makes a row drillable) and the host's
 * `subagents` roster supplies each child's semantic name and delegation
 * label — and is the only place an external child appears, as a dimmed,
 * non-drillable row that states it holds no local usage.
 *
 * On DSH 0.2/0.3 hosts, the root declares `data-conversation-composer-overlay`
 * so ConversationRoot hides the chat-column width handles and overlays the
 * composer seat. On DSH 0.4.0+ hosts (where that attribute and its `:has()`
 * rule were removed in favor of a sticky composer inside `[data-conversation-scroll]`),
 * the view detects the sticky composer seat in a layout effect and switches to
 * the official negative-bottom-margin + inner scroller layout while keeping
 * `dockMode="rail"` strictly unaffected.
 *
 * @module token-usage/client/UsageView
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAsyncResource, useDebouncedValue } from "./async-resource.js";
import { fetchStats } from "./stats-client.js";
import { totalTokens } from "./day.js";
import { currencyViewOf, formatCost, formatSpeed, formatTimeOfDay, formatTokens, formatTtft } from "./format.js";
import { PricingStatus, costsAvailable } from "./PricingStatus.js";
import { costCardDisplay, ExcludedCostValue, excludedCostSubline } from "./ExcludedCostText.js";
import { ModelAssociationBadge, PricingAssociationProvider, UnpricedModelTag } from "./PricingAssociations.js";
import { getPricingRevision, usePricingAssociationRefresh } from "./pricing-associations.js";
import { HitRateText } from "./HitRateText.js";
import { CONTEXT_HEALTH_SECTION_ID, ContextHealthCard, ContextHealthPill } from "./ContextHealthCard.js";
import { RequestPoolSections } from "./RequestPool.js";
import { aggregateScopedProjections, buildChildIndex, buildSideConversationRows, buildStatsFreshnessKey, buildSubagentRows, derivedParentOf, directSideIds, directSubagentIds, hasScopedRunningSession, resolveHeaderTiming, subagentRowText, subtreeIdsWithSide } from "./session-stats.js";
import { KPI_ICONS, PeakCostPill, RequestsCell, RequestsStatCard, StatCard } from "./StatCard.js";
import { BUCKET_DISPLAY_ORDER, COST_BUCKET_BY_TOKEN, TrendChart, activeCostOf, activeTokensOf, auxKindLabel, formatAuxBreakdown, formatMetricValue, hasBucketBreakdown, hasCostBreakdown, hitRatePct, soloBucket, toggleHiddenBucket } from "./TrendChart.js";
import { useColorSchemeMirror } from "./use-color-scheme.js";
import { deleteUsageViewCache, getUsageViewCache, setUsageViewCache } from "./usage-view-cache.js";
import styles from './UsageView.module.css';
import surface from './surface.module.css';
/** Refresh debounce: bursts of session-mirror updates (one request's events)
 * collapse into a single fetch, so the dashboard refreshes at REQUEST
 * granularity instead of per event or per turn. */
const REFRESH_DEBOUNCE_MS = 250;
/** Defer the background revalidation fetch after a dock <-> expand switch when
 * a cached snapshot already paints the screen, so the response does not drop a
 * full re-render into the middle of the host's 300ms column/slide transition. */
const DOCK_REFRESH_DEFER_MS = 350;
/** Leading+trailing throttle window (ms) for ResizeObserver updates during
 * host layout transitions and sidebar drag gestures. */
const RESIZE_THROTTLE_MS = 80;
/**
 * Container width (px) below which TrendChart's left/right floating tooltip
 * cannot dodge the center bar without covering it (svgWidth < 2*(225+18) + 54 = 540).
 * Below this threshold, UsageView docks TokenMixCard beneath the chart as a live
 * hover/pin readout and collapses trend switches into single-click cycle chips.
 */
const NARROW_TREND_BREAKPOINT = 540;
/** Legacy host contract (DSH 0.2/0.3 ui-conversation ConversationRoot): views
 * that own a full-bleed scroller set this so the chat-column width handles
 * hide and the composer seat overlays instead of stealing clicks. Removed in
 * DSH 0.4.0 in favor of sticky composer + view-owned negative bottom margin. */
const COMPOSER_OVERLAY = { 'data-conversation-composer-overlay': '' };
/**
 * Detect whether `rootEl` is mounted inside a DSH 0.4.0+ `[data-conversation-scroll]`
 * container whose composer seat uses `position: sticky`. Returns false on DSH
 * 0.2/0.3 hosts (no `data-conversation-scroll`, or `position: absolute` composer
 * seat) and when docked in the right sidebar.
 */
function detectStickyComposerHost(rootEl) {
    if (rootEl === null || typeof window === 'undefined')
        return false;
    const scrollBody = rootEl.closest('[data-conversation-scroll]');
    if (scrollBody === null)
        return false;
    for (const child of Array.from(scrollBody.children)) {
        if (child === rootEl || child.contains(rootEl))
            continue;
        if (window.getComputedStyle(child).position === 'sticky')
            return true;
    }
    return false;
}
/** Stable fallback selector hook used when a caller mounts UsageView without
 * the host's `useSession` seat (keeps hook call order unconditional). */
const USE_SESSION_FALLBACK = selector => selector(undefined);
/** Compact right-dock glyph rendered inside the inline "Dock to sidebar" button. */
function DockToRailIcon() {
    return (_jsxs("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", children: [_jsx("rect", { x: "2", y: "2.5", width: "12", height: "11", rx: "2", stroke: "currentColor", strokeWidth: "1.25" }), _jsx("line", { x1: "10", y1: "2.5", x2: "10", y2: "13.5", stroke: "currentColor", strokeWidth: "1.25" }), _jsx("path", { d: "M5 8H8.2M8.2 8L6.8 6.6M8.2 8L6.8 9.4", stroke: "currentColor", strokeWidth: "1.25", strokeLinecap: "round", strokeLinejoin: "round" })] }));
}
/** Compact expand glyph rendered inside the rail "Expand" button. */
function ExpandToInlineIcon() {
    return (_jsxs("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", children: [_jsx("rect", { x: "2", y: "2.5", width: "12", height: "11", rx: "2", stroke: "currentColor", strokeWidth: "1.25" }), _jsx("line", { x1: "10", y1: "2.5", x2: "10", y2: "13.5", stroke: "currentColor", strokeWidth: "1.25" }), _jsx("path", { d: "M8.4 8H5.2M5.2 8L6.6 6.6M5.2 8L6.6 9.4", stroke: "currentColor", strokeWidth: "1.25", strokeLinecap: "round", strokeLinejoin: "round" })] }));
}
function waitAbortable(ms, signal) {
    if (signal.aborted)
        return Promise.resolve(false);
    return new Promise(resolve => {
        const onAbort = () => {
            window.clearTimeout(timer);
            resolve(false);
        };
        const timer = window.setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve(true);
        }, ms);
        signal.addEventListener('abort', onAbort, { once: true });
    });
}
/** One fetch of the session-scoped summary from the host stats route.
 * The request carries a RANGE RULE (root + scope), never the enumerated
 * subtree: the host expands it from its session-metadata lineage, so the URL
 * stays O(1) however many subagents the conversation has. */
function fetchSessionSummary(root, scope, signal) {
    if (typeof root !== 'string' || root.trim() === '') {
        return Promise.reject(new Error('missing sessionId for session usage summary'));
    }
    return fetchStats({ intent: 'session', root, scope: scope === 'tree' ? 'subtree' : 'self' }, { signal });
}
/**
 * The subagent row's hover: the semantic name (when recorded and distinct
 * from the session id), followed by the session id and lifecycle mode.
 * Never shows the session title, which on older subagents is merely a
 * truncated prompt prefix.
 */
function subagentHover(row, t) {
    const name = row.name !== undefined && row.name !== row.id ? row.name : undefined;
    if (row.external) {
        const ext = t('view.subagents.tip.external', { id: row.id });
        return name !== undefined ? `${name} · ${ext}` : ext;
    }
    const session = t('view.subagents.tip.session', { id: row.id });
    const mode = row.mode === 'one-shot' || row.mode === 'continuable'
        ? t(row.mode === 'one-shot' ? 'view.subagents.mode.one-shot' : 'view.subagents.mode.continuable')
        : undefined;
    return [name, session, mode].filter((part) => part !== undefined).join(' · ');
}
/**
 * The subagent table's name column: single-line description text (semantic
 * name lives in the hover so it never duplicates or crowds the concise
 * delegation label). A local row is the drill-in button; an external row is
 * plain text, because there is no session behind it to drill into.
 */
function SubagentNameCell(props) {
    const { text, title, onDrill } = props;
    const desc = _jsx("span", { className: styles['childDesc'], children: text });
    return onDrill === undefined
        ? _jsx("span", { className: styles['childIdentity'], title: title, children: desc })
        : (_jsx("button", { type: "button", className: `${styles['childIdentity']} ${styles['childLink']}`, title: title, onClick: onDrill, children: desc }));
}
/** Minimum visual width share (%) for a non-zero token bucket segment so small
 * buckets (e.g. 0.3% output next to 98% cache read) remain visible and clickable. */
const MIN_MIX_SEGMENT_PCT = 4;
function tokenMixShortLabelKey(key) {
    if (key === 'inputTokens')
        return 'stat.input';
    if (key === 'outputTokens')
        return 'stat.output';
    if (key === 'cacheReadTokens')
        return 'stat.cacheRead';
    return 'stat.cacheWrite';
}
function tokenMixFullLabelKey(key) {
    if (key === 'inputTokens')
        return 'view.tokenMix.input';
    if (key === 'outputTokens')
        return 'view.tokenMix.output';
    if (key === 'cacheReadTokens')
        return 'view.tokenMix.cacheRead';
    return 'view.tokenMix.cacheWrite';
}
function tokenMixColorClass(key) {
    if (key === 'inputTokens')
        return styles['mixColorInput'] ?? '';
    if (key === 'outputTokens')
        return styles['mixColorOutput'] ?? '';
    if (key === 'cacheReadTokens')
        return styles['mixColorCacheRead'] ?? '';
    return styles['mixColorCacheWrite'] ?? '';
}
function formatBucketShare(value, total) {
    if (value <= 0 || total <= 0)
        return '0%';
    const pct = (value / total) * 100;
    if (pct < 0.1)
        return '<0.1%';
    if (pct >= 99.95)
        return '100%';
    return `${String(Number(pct.toFixed(1)))}%`;
}
/**
 * Compact companion tile in the single-row top overview band: on wide panes it
 * sits flush beside the 6 single-row KPI cards (~50px tall: stacked share bar
 * over the 4 inline toggle chips); on narrower panes (<= 980px) it folds beneath
 * the 6-card row as a slim single-line strip showing values, shares, and the
 * inline share bar. Single-click toggles a bucket, double-click isolates it.
 */
const TokenMixCard = memo(function TokenMixCard({ totals, bucketCosts, metric = 'tokens', view = { symbol: '￥', rate: 1 }, hiddenBuckets, disabled, embedded = false, activePoint = null, costAvailable = false, reserveEventSlot = false, auxSummaryCount = 0, hasPeakSummary = false, onUnpin, onToggle, onSolo, onReset, t, }) {
    const clickTimer = useRef(undefined);
    useEffect(() => () => {
        window.clearTimeout(clickTimer.current);
    }, []);
    const handleClick = (bucket) => {
        if (disabled)
            return;
        window.clearTimeout(clickTimer.current);
        clickTimer.current = window.setTimeout(() => onToggle(bucket), 150);
    };
    const handleDoubleClick = (bucket) => {
        if (disabled)
            return;
        window.clearTimeout(clickTimer.current);
        onSolo(bucket);
    };
    const point = activePoint?.point ?? null;
    const pointHasCostBuckets = point !== null && hasCostBreakdown(point);
    const pointHasTokenBuckets = point !== null && hasBucketBreakdown(point);
    const costMode = point !== null
        ? metric === 'cost' && pointHasCostBuckets
        : metric === 'cost' && !disabled && bucketCosts !== undefined;
    const grandTotal = point !== null
        ? (costMode ? (point.cost ?? 0) : point.tokens)
        : (costMode
            ? bucketCosts.inputCost + bucketCosts.outputCost + bucketCosts.cacheReadCost + bucketCosts.cacheWriteCost
            : totalTokens(totals));
    const formatMixValue = (value) => costMode ? formatCost(value, view) : formatTokens(value);
    const items = BUCKET_DISPLAY_ORDER.map(key => {
        const value = point !== null
            ? (costMode ? (point[COST_BUCKET_BY_TOKEN[key]] ?? 0) : (point[key] ?? 0))
            : (costMode ? bucketCosts[COST_BUCKET_BY_TOKEN[key]] : totals[key]);
        const hidden = !disabled && hiddenBuckets.has(key);
        return {
            key,
            shortLabel: t(tokenMixShortLabelKey(key)),
            fullLabel: t(tokenMixFullLabelKey(key)),
            value,
            valueText: formatMixValue(value),
            hidden,
            shareText: formatBucketShare(value, grandTotal),
            colorClass: tokenMixColorClass(key),
        };
    });
    const activeSegments = items.filter(item => !item.hidden && item.value > 0);
    const activeTotal = activeSegments.reduce((sum, item) => sum + item.value, 0);
    const rawWidths = activeSegments.map(item => Math.max(MIN_MIX_SEGMENT_PCT, (item.value / activeTotal) * 100));
    const widthSum = rawWidths.reduce((sum, w) => sum + w, 0);
    const hasHidden = !disabled && hiddenBuckets.size > 0;
    const pointHit = point !== null ? hitRatePct(point) : null;
    const pointAuxBadge = point !== null && point.isAux === true
        ? (point.auxKind !== undefined ? auxKindLabel(point.auxKind, t) : t('chart.aux.badge'))
        : null;
    const pointAuxDetails = point !== null && point.isAux !== true ? point.auxDetails : undefined;
    const pointAuxTotalCount = pointAuxDetails?.reduce((sum, item) => sum + item.count, 0) ?? 0;
    const eventChips = [];
    if (embedded) {
        if (point !== null) {
            if ((point.failures ?? 0) > 0) {
                eventChips.push({
                    key: 'failure',
                    cls: styles['tokenMixEventFailure'] ?? '',
                    text: `● ${t('chart.mix.summaryFailures', { count: String(point.failures) })}`,
                });
            }
            if ((point.compactions ?? 0) > 0) {
                eventChips.push({
                    key: 'compaction',
                    cls: styles['tokenMixEventCompaction'] ?? '',
                    text: `▲ ${t('chart.mix.summaryCompactions', { count: String(point.compactions) })}`,
                });
            }
            if (pointAuxDetails !== undefined && pointAuxDetails.length > 0) {
                eventChips.push({
                    key: 'aux',
                    cls: styles['tokenMixEventAux'] ?? '',
                    text: `◆ ${t('chart.tooltip.aux', {
                        count: String(pointAuxTotalCount),
                        detail: formatAuxBreakdown(pointAuxDetails, metric, costAvailable, view, t),
                    })}`,
                });
            }
            if (costAvailable && (point.peakCost ?? 0) > 0 && point.cost !== undefined) {
                const peakVal = Math.min(point.cost, point.peakCost);
                const offPeakVal = Math.max(0, point.cost - peakVal);
                eventChips.push({
                    key: 'peak',
                    cls: styles['tokenMixEventPeak'] ?? '',
                    text: `● ${offPeakVal > 1e-6
                        ? t('chart.tooltip.peakSplit', {
                            peak: formatCost(peakVal, view),
                            offPeak: formatCost(offPeakVal, view),
                        })
                        : t('chart.tooltip.peakOnly')}`,
                });
            }
            if (point.advisories !== undefined && point.advisories.length > 0) {
                for (const adv of point.advisories.slice(0, 2)) {
                    const glyph = adv.outcome === 'accepted' ? '■' : adv.outcome === 'declined' ? '□' : '○';
                    const levelText = t(adv.level === 'critical' ? 'advisory.level.critical' : 'advisory.level.warn');
                    const outcomeText = t(`advisory.outcome.${adv.outcome}`);
                    eventChips.push({
                        key: `adv-${adv.id}`,
                        cls: styles['tokenMixEventAdvisory'] ?? '',
                        text: `${glyph} ${t('chart.tooltip.advisory', { level: levelText, outcome: outcomeText })}`,
                    });
                }
            }
        }
        else if (reserveEventSlot) {
            if ((totals.failures ?? 0) > 0) {
                eventChips.push({
                    key: 'sum-failure',
                    cls: styles['tokenMixEventFailure'] ?? '',
                    text: `● ${t('chart.mix.summaryFailures', { count: String(totals.failures) })}`,
                });
            }
            if ((totals.compactions ?? 0) > 0) {
                eventChips.push({
                    key: 'sum-compaction',
                    cls: styles['tokenMixEventCompaction'] ?? '',
                    text: `▲ ${t('chart.mix.summaryCompactions', { count: String(totals.compactions) })}`,
                });
            }
            if (auxSummaryCount > 0) {
                eventChips.push({
                    key: 'sum-aux',
                    cls: styles['tokenMixEventAux'] ?? '',
                    text: `◆ ${t('chart.mix.summaryAux', { count: String(auxSummaryCount) })}`,
                });
            }
            if (eventChips.length === 0 && costAvailable && hasPeakSummary) {
                eventChips.push({
                    key: 'sum-peak',
                    cls: styles['tokenMixEventPeak'] ?? '',
                    text: `● ${t('chart.mix.summaryPeak')}`,
                });
            }
        }
    }
    const showEventRow = embedded && (reserveEventSlot || eventChips.length > 0);
    const expandPinnedEvents = activePoint?.pinned === true && eventChips.length > 1;
    const showBucketsGrid = point === null || pointHasCostBuckets || pointHasTokenBuckets;
    return (_jsxs("div", { className: embedded ? styles['tokenMixEmbedded'] : `${surface['surface']} ${styles['tokenMixCard']}`, role: "group", "aria-label": t('chart.legend.label'), "data-token-mix": "true", "data-token-mix-embedded": embedded ? 'true' : undefined, "data-token-mix-live": point !== null ? 'true' : undefined, "data-mix-metric": costMode ? 'cost' : 'tokens', children: [embedded
                ? (_jsx("div", { className: styles['tokenMixInspectHead'], "data-token-mix-inspect": "true", children: point !== null && activePoint !== null
                        ? (_jsxs(_Fragment, { children: [_jsxs("span", { className: styles['tokenMixInspectTitle'], children: [_jsx("span", { className: styles['tokenMixInspectLabel'], children: point.full }), point.peak === true ? _jsx("span", { className: styles['tokenMixPeakBadge'], children: t('chart.peak.badge') }) : null, pointAuxBadge !== null ? _jsx("span", { className: styles['tokenMixAuxBadge'], children: pointAuxBadge }) : null, activePoint.pinned && onUnpin !== undefined
                                            ? (_jsxs("button", { type: "button", className: styles['tokenMixPinBtn'], title: t('chart.mix.unpinHint'), "data-token-mix-unpin": "true", onClick: onUnpin, children: [t('chart.mix.pinned'), " \u00D7"] }))
                                            : null] }), _jsxs("span", { className: styles['tokenMixInspectMeta'], children: [point.requests !== undefined
                                            ? (_jsxs("span", { children: [t('chart.tooltip.requests', { count: String(point.requests) }), (point.failures ?? 0) > 0 ? `/${point.failures}` : ''] }))
                                            : null, _jsx("span", { className: styles['tokenMixInspectVal'], children: formatMetricValue(activePoint.activeValue, metric, view) }), pointHit !== null ? _jsx("span", { className: styles['tokenMixInspectHit'], children: pointHit }) : null] })] }))
                        : (_jsxs(_Fragment, { children: [_jsx("span", { className: styles['tokenMixInspectTitle'], children: _jsx("span", { className: styles['tokenMixInspectLabel'], children: t('chart.mix.summary', { count: String(totals.requests) }) }) }), _jsx("span", { className: styles['tokenMixInspectMeta'], children: hasHidden
                                        ? (_jsx("button", { type: "button", className: styles['tokenMixReset'], onClick: onReset, children: t('chart.legend.reset') }))
                                        : disabled
                                            ? _jsx("span", { className: styles['tokenMixHint'], children: t('view.tokenMix.costModeHint') })
                                            : _jsx("span", { className: styles['tokenMixPinHint'], children: t('chart.mix.pinHint') }) })] })) }))
                : null, _jsxs("div", { className: styles['tokenMixBarRow'], children: [_jsx("div", { className: disabled && point === null ? `${styles['tokenMixBar']} ${styles['tokenMixBarDisabled']}` : styles['tokenMixBar'], "data-token-mix-bar": "true", children: activeSegments.map((item, idx) => {
                            const widthPct = widthSum > 0 ? (rawWidths[idx] / widthSum) * 100 : 0;
                            const tip = disabled
                                ? `${item.fullLabel} ${item.valueText} (${item.shareText})`
                                : `${item.fullLabel} ${item.valueText} (${item.shareText}) · ${t('chart.legend.toggleHint')}`;
                            return (_jsx("button", { type: "button", tabIndex: -1, disabled: disabled, "data-mix-seg": item.key, title: tip, className: `${styles['tokenMixSeg']} ${item.colorClass}`, style: { width: `${widthPct.toFixed(1)}%` }, onClick: () => handleClick(item.key), onDoubleClick: () => handleDoubleClick(item.key) }, item.key));
                        }) }), !embedded
                        ? (_jsx("div", { className: hasHidden || disabled ? `${styles['tokenMixSlot']} ${styles['tokenMixSlotOpen']}` : styles['tokenMixSlot'], "data-token-mix-slot": hasHidden || disabled ? 'open' : 'closed', children: hasHidden
                                ? (_jsx("button", { type: "button", className: styles['tokenMixReset'], onClick: onReset, children: t('chart.legend.reset') }))
                                : _jsx("span", { className: styles['tokenMixHint'], children: t('view.tokenMix.costModeHint') }) }))
                        : null] }), showBucketsGrid
                ? (_jsx("div", { className: styles['tokenMixList'], children: items.map(item => {
                        const tip = disabled
                            ? `${item.fullLabel} ${item.valueText} (${item.shareText})`
                            : `${item.fullLabel} ${item.valueText} (${item.shareText}) · ${t('chart.legend.toggleHint')}`;
                        return (_jsx("button", { type: "button", disabled: disabled, "aria-pressed": !item.hidden, "data-bucket": item.key, title: tip, className: item.hidden ? `${styles['tokenMixItem']} ${styles['tokenMixItemHidden']}` : styles['tokenMixItem'], onClick: () => handleClick(item.key), onDoubleClick: () => handleDoubleClick(item.key), children: embedded
                                ? (_jsxs(_Fragment, { children: [_jsxs("span", { className: styles['tokenMixItemLeft'], children: [_jsx("span", { className: `${styles['tokenMixDot']} ${item.colorClass}`, "aria-hidden": "true" }), _jsx("span", { className: styles['tokenMixName'], children: item.shortLabel })] }), _jsxs("span", { className: styles['tokenMixItemRight'], children: [_jsx("b", { className: item.value === 0 ? `${styles['tokenMixVal']} ${styles['tokenMixValZero']}` : styles['tokenMixVal'], children: item.valueText }), _jsx("span", { className: styles['tokenMixPct'], children: item.shareText })] })] }))
                                : (_jsxs(_Fragment, { children: [_jsx("span", { className: `${styles['tokenMixDot']} ${item.colorClass}`, "aria-hidden": "true" }), _jsx("span", { className: styles['tokenMixName'], children: item.shortLabel }), _jsx("b", { className: item.value === 0 ? `${styles['tokenMixVal']} ${styles['tokenMixValZero']}` : styles['tokenMixVal'], children: item.valueText }), _jsx("span", { className: styles['tokenMixPct'], children: item.shareText })] })) }, item.key));
                    }) }))
                : null, showEventRow
                ? (_jsx("div", { className: expandPinnedEvents ? `${styles['tokenMixEvents']} ${styles['tokenMixEventsPinned']}` : styles['tokenMixEvents'], "data-token-mix-events": "true", title: eventChips.map(item => item.text).join(' · ') || undefined, children: eventChips.length > 0
                        ? eventChips.map(item => (_jsx("span", { className: `${styles['tokenMixEventChip']} ${item.cls}`, children: item.text }, item.key)))
                        : _jsx("span", { className: styles['tokenMixEventEmpty'], children: t('chart.mix.eventNone') }) }))
                : null] }));
});
/**
 * Full-width trend chart and embedded model composition band. Owns the
 * ephemeral hover `scrub` headline locally so pointer movement across the
 * chart never re-renders the surrounding KPI cards, request pool, context
 * health card, or subagent table.
 */
const SessionTrendPanel = memo(function SessionTrendPanel({ summary, view, chartMode, chartMetric, chartAxis, includeAux, hiddenBuckets, selectedModel, narrowMode, revealClass, onChartModeChange, onChartMetricChange, onChartAxisChange, onToggleIncludeAux, onToggleBucket, onSoloBucket, onResetBuckets, onToggleModelHighlight, onClearModelHighlight, t, }) {
    const [scrub, setScrub] = useState(null);
    const [activePoint, setActivePoint] = useState(null);
    const [clearPinToken, setClearPinToken] = useState(0);
    const { total } = summary;
    const canPlotCost = costsAvailable(summary.costState);
    const effectiveMetric = chartMetric === 'cost' && canPlotCost ? 'cost' : 'tokens';
    const auxCount = summary.auxSummary?.count ?? 0;
    const canSplitAux = auxCount > 0
        && summary.mainRequestSeries !== undefined
        && summary.mainRequestSeries.length > 0;
    const showMainOnly = canSplitAux && !includeAux;
    const activeRequestSeries = showMainOnly ? summary.mainRequestSeries : summary.requestSeries;
    const activeRequestSequence = showMainOnly
        ? (summary.mainRequestSequence ?? summary.requestSequence)
        : summary.requestSequence;
    const hasSequence = activeRequestSequence !== undefined && activeRequestSequence.length > 0;
    const effectiveAxis = chartAxis === 'sequence' && hasSequence ? 'sequence' : 'time';
    const mainRequests = Math.max(0, total.requests - auxCount);
    const mainTokens = Math.max(0, totalTokens(total) - (summary.auxSummary?.tokens ?? 0));
    const mainCost = Math.max(0, summary.totalCost - (summary.auxSummary?.cost ?? 0));
    const activeSeriesHasBuckets = activeRequestSeries?.some(hasBucketBreakdown) ?? false;
    const activeSeriesHasCostBuckets = activeRequestSeries?.some(hasCostBreakdown) ?? false;
    const scrubTokens = showMainOnly
        ? (hiddenBuckets.size > 0 && activeSeriesHasBuckets && activeRequestSeries !== undefined
            ? activeRequestSeries.reduce((sum, point) => sum + activeTokensOf(point, hiddenBuckets), 0)
            : mainTokens)
        : (hiddenBuckets.size > 0
            ? BUCKET_DISPLAY_ORDER.reduce((sum, key) => hiddenBuckets.has(key) ? sum : sum + total[key], 0)
            : totalTokens(total));
    const scrubCost = showMainOnly
        ? (hiddenBuckets.size > 0 && activeSeriesHasCostBuckets && activeRequestSeries !== undefined
            ? activeRequestSeries.reduce((sum, point) => sum + activeCostOf(point, hiddenBuckets), 0)
            : mainCost)
        : (hiddenBuckets.size > 0 && summary.bucketCosts !== undefined
            ? BUCKET_DISPLAY_ORDER.reduce((sum, key) => hiddenBuckets.has(key) ? sum : sum + summary.bucketCosts[COST_BUCKET_BY_TOKEN[key]], 0)
            : summary.totalCost);
    const defaultScrub = showMainOnly
        ? t('chart.scrub.summaryMain', {
            value: effectiveMetric === 'cost' ? formatCost(scrubCost, view) : formatTokens(scrubTokens),
            count: String(mainRequests),
            aux: String(auxCount),
        })
        : effectiveMetric === 'cost'
            ? t('chart.scrub.summary', { value: formatCost(scrubCost, view), count: String(total.requests) })
            : t('chart.scrub.summary', { value: formatTokens(scrubTokens), count: String(total.requests) });
    const scrubText = scrub !== null
        ? `${scrub.label} · ${scrub.valueText}${scrub.requests !== undefined ? ` · ${t('chart.tooltip.requests', { count: String(scrub.requests) })}` : ''}`
        : defaultScrub;
    const sortedModels = useMemo(() => [...summary.byModel].sort((left, right) => totalTokens(right.totals) - totalTokens(left.totals)
        || right.totals.requests - left.totals.requests
        || left.model.localeCompare(right.model)), [summary.byModel]);
    const shareTotal = useMemo(() => sortedModels.reduce((sum, row) => sum + totalTokens(row.totals), 0), [sortedModels]);
    const activeModelHighlight = sortedModels.length > 1 ? selectedModel : null;
    const modelColorClass = (idx) => styles[`modelColor${idx % 5}`] ?? '';
    const activeSeriesData = effectiveAxis === 'sequence' && activeRequestSequence !== undefined
        ? activeRequestSequence
        : activeRequestSeries;
    const hasPeakSummary = canPlotCost && ((summary.peakBreakdown?.peakCost ?? 0) > 0 || summary.byDay.some(row => (row.peakCost ?? 0) > 0));
    const reserveEventSlot = narrowMode && ((activeSeriesData?.some(point => (point.failures ?? 0) > 0
        || (point.compactions ?? 0) > 0
        || (point.imageCompressions?.length ?? 0) > 0
        || (canPlotCost && (point.peakCost ?? 0) > 0)
        || (point.auxDetails !== undefined && point.auxDetails.length > 0)
        || (point.advisories !== undefined && point.advisories.length > 0)) ?? false)
        || (total.failures ?? 0) > 0
        || (total.compactions ?? 0) > 0
        || hasPeakSummary
        || (canSplitAux && !includeAux));
    return (_jsxs("section", { className: revealClass ? `${surface['surface']} ${styles['trendPanel']} ${revealClass}` : `${surface['surface']} ${styles['trendPanel']}`, children: [_jsxs("div", { className: styles['chartHead'], children: [_jsxs("div", { className: styles['chartHeadLeft'], children: [_jsx("h3", { className: styles['subtitle'], children: t('view.chart.title') }), _jsx("span", { className: styles['chartScrub'], children: scrubText })] }), !narrowMode
                        ? (_jsxs("div", { className: styles['chartHeadRight'], children: [canSplitAux
                                    ? (_jsxs("button", { type: "button", className: includeAux ? `${styles['auxToggle']} ${styles['auxToggleActive']}` : styles['auxToggle'], "aria-pressed": includeAux, title: t('chart.aux.toggleHint'), "data-aux-toggle": "true", onClick: onToggleIncludeAux, children: [_jsx("span", { className: styles['auxToggleDiamond'], "aria-hidden": "true" }), t('chart.aux.toggle', { count: String(auxCount) })] }))
                                    : null, hasSequence
                                    ? (_jsxs("div", { className: `${styles['segmented']} ${styles['segCompact']}`, role: "group", "aria-label": t('chart.axis.label'), children: [_jsx("button", { type: "button", className: effectiveAxis === 'time' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": effectiveAxis === 'time', "data-label": t('chart.axis.time'), onClick: () => onChartAxisChange('time'), children: t('chart.axis.time') }), _jsx("button", { type: "button", className: effectiveAxis === 'sequence' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": effectiveAxis === 'sequence', "data-label": t('chart.axis.sequence'), onClick: () => onChartAxisChange('sequence'), children: t('chart.axis.sequence') })] }))
                                    : null, canPlotCost
                                    ? (_jsxs("div", { className: `${styles['segmented']} ${styles['segCompact']}`, role: "group", "aria-label": t('chart.metric.label'), children: [_jsx("button", { type: "button", className: effectiveMetric === 'tokens' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": effectiveMetric === 'tokens', "data-label": t('chart.metric.tokens'), onClick: () => onChartMetricChange('tokens'), children: t('chart.metric.tokens') }), _jsx("button", { type: "button", className: effectiveMetric === 'cost' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": effectiveMetric === 'cost', "data-label": t('chart.metric.cost'), onClick: () => onChartMetricChange('cost'), children: t('chart.metric.cost') })] }))
                                    : null, _jsxs("div", { className: `${styles['segmented']} ${styles['segCompact']}`, role: "group", "aria-label": t('chart.mode.label'), children: [_jsx("button", { type: "button", className: chartMode === 'interval' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": chartMode === 'interval', "data-label": t('chart.mode.interval'), onClick: () => onChartModeChange('interval'), children: t('chart.mode.interval') }), _jsx("button", { type: "button", className: chartMode === 'cumulative' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": chartMode === 'cumulative', "data-label": t('chart.mode.cumulative'), onClick: () => onChartModeChange('cumulative'), children: t('chart.mode.cumulative') })] })] }))
                        : (_jsxs("div", { className: styles['chartHeadControlsNarrow'], "data-narrow-chart-controls": "true", children: [_jsx("div", { className: styles['cycleGroup'], children: [
                                        ...(hasSequence
                                            ? [{
                                                    key: 'axis',
                                                    attr: 'data-cycle-axis',
                                                    val: effectiveAxis,
                                                    groupLabel: t('chart.axis.label'),
                                                    currentLabel: t(effectiveAxis === 'sequence' ? 'chart.axis.sequence' : 'chart.axis.time'),
                                                    nextLabel: t(effectiveAxis === 'sequence' ? 'chart.axis.time' : 'chart.axis.sequence'),
                                                    onClick: () => onChartAxisChange(effectiveAxis === 'sequence' ? 'time' : 'sequence'),
                                                }]
                                            : []),
                                        ...(canPlotCost
                                            ? [{
                                                    key: 'metric',
                                                    attr: 'data-cycle-metric',
                                                    val: effectiveMetric,
                                                    groupLabel: t('chart.metric.label'),
                                                    currentLabel: t(effectiveMetric === 'cost' ? 'chart.metric.cost' : 'chart.metric.tokens'),
                                                    nextLabel: t(effectiveMetric === 'cost' ? 'chart.metric.tokens' : 'chart.metric.cost'),
                                                    onClick: () => onChartMetricChange(effectiveMetric === 'cost' ? 'tokens' : 'cost'),
                                                }]
                                            : []),
                                        {
                                            key: 'mode',
                                            attr: 'data-cycle-mode',
                                            val: chartMode,
                                            groupLabel: t('chart.mode.label'),
                                            currentLabel: t(chartMode === 'interval' ? 'chart.mode.interval' : 'chart.mode.cumulative'),
                                            nextLabel: t(chartMode === 'interval' ? 'chart.mode.cumulative' : 'chart.mode.interval'),
                                            onClick: () => onChartModeChange(chartMode === 'interval' ? 'cumulative' : 'interval'),
                                        },
                                    ].map(item => {
                                        const hint = t('chart.cycle.switchHint', {
                                            label: item.groupLabel,
                                            current: item.currentLabel,
                                            next: item.nextLabel,
                                        });
                                        return (_jsxs("button", { type: "button", className: styles['cycleBtn'], "aria-label": hint, title: hint, onClick: item.onClick, [item.attr]: item.val, children: [_jsx("span", { className: styles['cycleIcon'], "aria-hidden": "true", children: "\u21C4" }), _jsx("span", { children: item.currentLabel })] }, item.key));
                                    }) }), canSplitAux
                                    ? (_jsxs("button", { type: "button", className: includeAux
                                            ? `${styles['auxToggle']} ${styles['auxToggleCompact']} ${styles['auxToggleActive']}`
                                            : `${styles['auxToggle']} ${styles['auxToggleCompact']}`, "aria-pressed": includeAux, title: t('chart.aux.toggleHint'), "data-aux-toggle": "true", onClick: onToggleIncludeAux, children: [_jsx("span", { className: styles['auxToggleDiamond'], "aria-hidden": "true" }), t('chart.aux.short', { count: String(auxCount) })] }))
                                    : null] }))] }), _jsx(TrendChart, { height: 172, rows: summary.byDay, mode: chartMode, metric: effectiveMetric, view: view, costAvailable: canPlotCost, hiddenBuckets: hiddenBuckets, highlightModel: activeModelHighlight, peakSlots: summary.peakSchedule?.slots, externalTooltip: narrowMode, clearPinToken: clearPinToken, onActiveChange: setScrub, ...narrowMode ? { onActivePointChange: setActivePoint } : {}, t: t, ...(effectiveAxis === 'sequence' && activeRequestSequence !== undefined
                    ? { sequence: activeRequestSequence }
                    : activeRequestSeries !== undefined ? { requests: activeRequestSeries } : {}) }), narrowMode
                ? (_jsx(TokenMixCard, { totals: total, bucketCosts: summary.bucketCosts, metric: effectiveMetric, view: view, hiddenBuckets: hiddenBuckets, disabled: chartMetric === 'cost' && canPlotCost && summary.bucketCosts === undefined, embedded: true, activePoint: activePoint, costAvailable: canPlotCost, reserveEventSlot: reserveEventSlot, auxSummaryCount: auxCount, hasPeakSummary: hasPeakSummary, onUnpin: () => setClearPinToken(token => token + 1), onToggle: onToggleBucket, onSolo: onSoloBucket, onReset: onResetBuckets, t: t }))
                : null, sortedModels.length > 0
                ? (_jsx("div", { className: styles['modelBand'], role: "region", "aria-label": t('byModel.title'), "data-model-band": "true", children: sortedModels.length === 1
                        ? (() => {
                            const row = sortedModels[0];
                            return (_jsxs("div", { className: styles['modelSingleRow'], children: [_jsxs("span", { className: styles['modelSingleLeft'], children: [_jsx("span", { className: styles['modelSingleLabel'], children: t('chart.modelBand.singleLabel') }), _jsxs("span", { className: styles['modelIdentity'], children: [_jsx("span", { className: styles['modelName'], children: row.model }), canPlotCost && summary.unpricedModels.includes(row.model) && _jsx(UnpricedModelTag, { model: row.model, t: t }), _jsx(ModelAssociationBadge, { model: row.model, t: t })] })] }), _jsxs("span", { className: styles['modelSingleRight'], children: [_jsx(RequestsCell, { requests: row.totals.requests, failures: row.totals.failures ?? 0, failuresByCode: row.totals.failuresByCode, t: t }), _jsx(HitRateText, { totals: row.totals }), _jsx("span", { className: styles['modelCost'], children: canPlotCost && row.allCostExcluded === true
                                                    ? _jsx(ExcludedCostValue, { excludedCost: row.excludedCost, view: view, t: t, compact: true })
                                                    : canPlotCost && (!summary.unpricedModels.includes(row.model) || row.cost > 0)
                                                        ? formatCost(row.cost, view)
                                                        : '—' })] })] }));
                        })()
                        : (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['modelBandHead'], children: [_jsxs("span", { children: [_jsx("span", { className: styles['modelBandTitle'], children: t('chart.modelBand.title') }), _jsx("span", { className: styles['modelBandHint'], children: t('chart.modelBand.countHint', { count: String(sortedModels.length) }) })] }), activeModelHighlight !== null
                                            ? (_jsx("button", { type: "button", className: styles['modelBandClear'], onClick: onClearModelHighlight, children: t('chart.modelBand.clear') }))
                                            : null] }), shareTotal > 0
                                    ? (_jsx("div", { className: styles['modelBarTrack'], "aria-hidden": "true", children: sortedModels.map((row, idx) => {
                                            const pct = Math.max(0, Math.min(100, (totalTokens(row.totals) / shareTotal) * 100));
                                            const dimmed = activeModelHighlight !== null && activeModelHighlight !== row.model;
                                            return (_jsx("button", { type: "button", tabIndex: -1, title: `${row.model} · ${t('byModel.share', { pct: String(Math.round(pct)) })}`, className: dimmed
                                                    ? `${styles['modelBarSeg']} ${modelColorClass(idx)} ${styles['modelBarSegDim']}`
                                                    : `${styles['modelBarSeg']} ${modelColorClass(idx)}`, style: { width: `${pct.toFixed(1)}%` }, onClick: () => onToggleModelHighlight(row.model) }, row.model));
                                        }) }))
                                    : null, _jsx("div", { className: styles['modelList'], children: sortedModels.map((row, idx) => {
                                        const tok = totalTokens(row.totals);
                                        const pct = shareTotal > 0 ? Math.round((tok / shareTotal) * 100) : 0;
                                        const isSelected = activeModelHighlight === row.model;
                                        const isDimmed = activeModelHighlight !== null && !isSelected;
                                        const rowClass = [
                                            styles['modelRow'],
                                            isSelected ? styles['modelRowSelected'] : '',
                                            isDimmed ? styles['modelRowDim'] : '',
                                        ].filter(Boolean).join(' ');
                                        return (_jsxs("div", { className: rowClass, "data-model-row": row.model, "data-selected": isSelected ? 'true' : undefined, onClick: event => {
                                                if (event.target.closest('button') !== null)
                                                    return;
                                                onToggleModelHighlight(row.model);
                                            }, children: [_jsxs("span", { className: styles['modelRowLeft'], children: [_jsx("span", { className: `${styles['modelSwatch']} ${modelColorClass(idx)}`, "aria-hidden": "true" }), _jsxs("span", { className: styles['modelIdentity'], children: [_jsx("span", { className: styles['modelName'], children: row.model }), canPlotCost && summary.unpricedModels.includes(row.model) && _jsx(UnpricedModelTag, { model: row.model, t: t }), _jsx(ModelAssociationBadge, { model: row.model, t: t })] })] }), _jsxs("span", { className: styles['modelRowMetrics'], children: [_jsxs("span", { className: styles['modelPct'], title: t('byModel.share', { pct: String(pct) }), children: [pct, "%"] }), _jsx(RequestsCell, { requests: row.totals.requests, failures: row.totals.failures ?? 0, failuresByCode: row.totals.failuresByCode, t: t }), _jsx("span", { className: styles['modelTokens'], children: formatTokens(tok) }), _jsx(HitRateText, { totals: row.totals }), _jsx("span", { className: styles['modelCost'], children: canPlotCost && row.allCostExcluded === true
                                                                ? _jsx(ExcludedCostValue, { excludedCost: row.excludedCost, view: view, t: t, compact: true })
                                                                : canPlotCost && (!summary.unpricedModels.includes(row.model) || row.cost > 0)
                                                                    ? formatCost(row.cost, view)
                                                                    : '—' })] })] }, row.model));
                                    }) })] })) }))
                : null] }));
});
/**
 * Render the Usage view tab for the active conversation.
 * @param props - the framework session kit, the session mirror, and the
 * locale seat (from the registration's `locale:` declaration).
 * @returns the dashboard: header (scope switch, context health pill),
 * the compact single-row KPI band (6 slim stat cards + 4-bucket share/filter tile),
 * the full-width trend/model panel, the request pool, and the subagent table.
 */
export function UsageView({ useSession, useSessions, useProjection, sessionId, inspectCall, ensureHistoryThrough, compactSession, contextHealthEnabled, contextHealthFeature, openView, viewRequest, completeViewRequest, dockMode, canDockToRail, dockAvailableSource, onDockToRail, onExpandToInline, viewStateStore, onInlineMounted, t, }) {
    const rootRef = useRef(null);
    useColorSchemeMirror(rootRef);
    const effectiveDockMode = dockMode ?? 'inline';
    const [dockEnter, setDockEnter] = useState(() => viewStateStore?.consumeDockTransition?.(sessionId, effectiveDockMode) ?? null);
    const pendingDockRefreshDeferRef = useRef(dockEnter !== null);
    useEffect(() => {
        if (dockEnter === null)
            return;
        const timer = window.setTimeout(() => { setDockEnter(null); }, 260);
        return () => window.clearTimeout(timer);
    }, [dockEnter]);
    const [isNarrowTrend, setIsNarrowTrend] = useState(() => effectiveDockMode === 'rail');
    useLayoutEffect(() => {
        const el = rootRef.current;
        if (el === null)
            return;
        const syncWidth = (width) => {
            if (width > 0) {
                const nextNarrow = width < NARROW_TREND_BREAKPOINT;
                setIsNarrowTrend(current => (current === nextNarrow ? current : nextNarrow));
            }
        };
        syncWidth(Math.round(el.getBoundingClientRect().width));
        if (typeof ResizeObserver === 'undefined')
            return;
        let lastEmitAt = 0;
        let trailingTimer;
        let pendingWidth = 0;
        const observer = new ResizeObserver(entries => {
            const nextWidth = Math.round(entries[0]?.contentRect.width ?? 0);
            if (nextWidth <= 0)
                return;
            const now = Date.now();
            const elapsed = now - lastEmitAt;
            if (elapsed >= RESIZE_THROTTLE_MS) {
                if (trailingTimer !== undefined) {
                    window.clearTimeout(trailingTimer);
                    trailingTimer = undefined;
                }
                lastEmitAt = now;
                syncWidth(nextWidth);
                return;
            }
            pendingWidth = nextWidth;
            if (trailingTimer === undefined) {
                trailingTimer = window.setTimeout(() => {
                    trailingTimer = undefined;
                    lastEmitAt = Date.now();
                    syncWidth(pendingWidth);
                }, RESIZE_THROTTLE_MS - elapsed);
            }
        });
        observer.observe(el);
        return () => {
            if (trailingTimer !== undefined)
                window.clearTimeout(trailingTimer);
            observer.disconnect();
        };
    }, []);
    const subscribeAvailable = useCallback((listener) => (dockAvailableSource !== undefined ? dockAvailableSource.subscribe(listener) : () => { }), [dockAvailableSource]);
    const getAvailableSnapshot = useCallback(() => (dockAvailableSource !== undefined ? dockAvailableSource.getSnapshot() : false), [dockAvailableSource]);
    const subscribedDockAvailable = useSyncExternalStore(subscribeAvailable, getAvailableSnapshot, getAvailableSnapshot);
    const effectiveCanDockToRail = canDockToRail ?? subscribedDockAvailable;
    const onInlineMountedRef = useRef(onInlineMounted);
    onInlineMountedRef.current = onInlineMounted;
    useEffect(() => {
        if (effectiveDockMode !== 'rail' && typeof sessionId === 'string' && sessionId.trim() !== '') {
            onInlineMountedRef.current?.(sessionId, openView);
        }
    }, [effectiveDockMode, sessionId, openView]);
    const completeViewRequestRef = useRef(completeViewRequest);
    completeViewRequestRef.current = completeViewRequest;
    useEffect(() => {
        if (viewRequest?.view === 'usage') {
            completeViewRequestRef.current?.();
        }
    }, [viewRequest]);
    const [subscribedContextHealth, setSubscribedContextHealth] = useState(() => contextHealthFeature?.getSnapshot() ?? false);
    useEffect(() => {
        if (contextHealthFeature === undefined) {
            setSubscribedContextHealth(false);
            return;
        }
        setSubscribedContextHealth(contextHealthFeature.getSnapshot());
        return contextHealthFeature.subscribe(() => {
            setSubscribedContextHealth(contextHealthFeature.getSnapshot());
        });
    }, [contextHealthFeature]);
    const effectiveContextHealthEnabled = contextHealthEnabled === true || subscribedContextHealth;
    const [localControl, setLocalControl] = useState(() => ({
        scope: 'session',
        chartMode: 'interval',
        chartMetric: 'tokens',
        chartAxis: 'sequence',
        includeAux: false,
        hiddenBuckets: new Set(),
        selectedModel: null,
        focusId: sessionId,
    }));
    const subscribeStore = useCallback((listener) => (viewStateStore !== undefined ? viewStateStore.subscribe(listener) : () => { }), [viewStateStore]);
    const getStoreSnapshot = useCallback(() => (viewStateStore !== undefined ? viewStateStore.getViewState(sessionId) : localControl), [viewStateStore, sessionId, localControl]);
    const controlState = useSyncExternalStore(subscribeStore, getStoreSnapshot, getStoreSnapshot);
    const updateControl = useCallback((updater) => {
        if (viewStateStore !== undefined) {
            viewStateStore.setViewState(sessionId, updater);
            return;
        }
        setLocalControl(prev => (typeof updater === 'function' ? updater(prev) : { ...prev, ...updater }));
    }, [viewStateStore, sessionId]);
    const prevSessionIdRef = useRef(sessionId);
    const isLocalSessionSwitch = viewStateStore === undefined && prevSessionIdRef.current !== sessionId;
    const { scope, chartMode, chartMetric, chartAxis, includeAux, hiddenBuckets, selectedModel, focusId: controlFocusId, } = controlState;
    const focusId = isLocalSessionSwitch ? sessionId : controlFocusId;
    const setScope = useCallback((next) => {
        updateControl({ scope: next });
    }, [updateControl]);
    const setChartMode = useCallback((next) => {
        updateControl({ chartMode: next });
    }, [updateControl]);
    const setChartMetric = useCallback((next) => {
        updateControl({ chartMetric: next });
    }, [updateControl]);
    const setChartAxis = useCallback((next) => {
        updateControl({ chartAxis: next });
    }, [updateControl]);
    const setFocusId = useCallback((next) => {
        updateControl({ focusId: next });
    }, [updateControl]);
    const handleToggleBucket = useCallback((bucket) => {
        updateControl(current => ({ ...current, hiddenBuckets: toggleHiddenBucket(current.hiddenBuckets, bucket) }));
    }, [updateControl]);
    const handleSoloBucket = useCallback((bucket) => {
        updateControl(current => ({ ...current, hiddenBuckets: soloBucket(current.hiddenBuckets, bucket) }));
    }, [updateControl]);
    const handleResetBuckets = useCallback(() => {
        updateControl({ hiddenBuckets: new Set() });
    }, [updateControl]);
    const handleToggleIncludeAux = useCallback(() => {
        updateControl(current => ({ ...current, includeAux: !current.includeAux }));
    }, [updateControl]);
    const handleToggleModelHighlight = useCallback((model) => {
        updateControl(current => ({ ...current, selectedModel: current.selectedModel === model ? null : model }));
    }, [updateControl]);
    const handleClearModelHighlight = useCallback(() => {
        updateControl({ selectedModel: null });
    }, [updateControl]);
    // Reset local control focus when switching conversations without a lifted store;
    // lifted stores already preserve independent per-session control state.
    useEffect(() => {
        if (prevSessionIdRef.current === sessionId)
            return;
        prevSessionIdRef.current = sessionId;
        if (viewStateStore === undefined) {
            setLocalControl(prev => ({
                ...prev,
                focusId: sessionId,
                selectedModel: null,
            }));
        }
    }, [sessionId, viewStateStore]);
    // Clear highlighted model when drilling into a child or switching scope within
    // the same session (guarded against initial mount so lifted state survives).
    const prevFocusScopeRef = useRef({
        sessionId,
        focusId,
        scope,
    });
    useEffect(() => {
        const prev = prevFocusScopeRef.current;
        prevFocusScopeRef.current = { sessionId, focusId, scope };
        if (prev.sessionId === sessionId && (prev.focusId !== focusId || prev.scope !== scope)) {
            updateControl({ selectedModel: null });
        }
    }, [sessionId, focusId, scope, updateControl]);
    const [retryToken, setRetryToken] = useState(0);
    const retry = () => {
        deleteUsageViewCache(focusId, scope);
        setRetryToken(token => token + 1);
    };
    usePricingAssociationRefresh(() => {
        setRetryToken(token => token + 1);
    });
    const [healthExpandSignal, setHealthExpandSignal] = useState(0);
    const inspectTokenRef = useRef(0);
    const jumpToContextHealth = () => {
        setHealthExpandSignal(n => n + 1);
        const target = rootRef.current?.querySelector(`#${CONTEXT_HEALTH_SECTION_ID}`) ?? document.getElementById(CONTEXT_HEALTH_SECTION_ID);
        if (target !== null && typeof target.scrollIntoView === 'function') {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };
    // The subagent list's fade scrollbar: the list scrolls only once it has
    // the focus (see `.subagentsWrap:focus-within` in the stylesheet — a
    // plain hover must leave the page's wheel alone), and the thumb tints in
    // only while it is actually being scrolled, then fades back 800ms after
    // the last event (the request-pool history table's grammar). Direct
    // classList writes, no re-render.
    const subagentsRef = useRef(null);
    const subagentsTimer = useRef(undefined);
    useEffect(() => () => window.clearTimeout(subagentsTimer.current), []);
    const handleSubagentsScroll = () => {
        const box = subagentsRef.current;
        const cls = styles['scrolling'];
        if (box === null || cls === undefined)
            return;
        if (!box.classList.contains(cls))
            box.classList.add(cls);
        window.clearTimeout(subagentsTimer.current);
        subagentsTimer.current = window.setTimeout(() => {
            box.classList.remove(cls);
        }, 800);
    };
    const hasRuntimeSignal = useSession !== undefined;
    const liveSessionRunning = (useSession ?? USE_SESSION_FALLBACK)(snapshot => snapshot?.running);
    const liveSessionBusy = (useSession ?? USE_SESSION_FALLBACK)((snapshot) => {
        if (snapshot === undefined)
            return false;
        if (snapshot.running === true)
            return true;
        const extra = snapshot;
        return (Array.isArray(extra.pendingSubmissions) && extra.pendingSubmissions.length > 0)
            || extra.awaitingFirstTurn === true
            || extra.removed === true;
    });
    const liveIsSubagent = (useSession ?? USE_SESSION_FALLBACK)((snapshot) => {
        if (snapshot === undefined)
            return false;
        const extra = snapshot;
        return extra.subagent !== undefined && extra.subagent !== null;
    });
    const byId = useSessions(state => state.byId);
    // Build the child index once per mirror churn and share it across the
    // three tree helpers — directSubagentIds / subtreeIds / per-row nested
    // counts — so a heavy subagent subtree doesn't pay O(n) per call.
    const childIndex = useMemo(() => buildChildIndex(byId), [byId]);
    const localSideIds = useMemo(() => directSideIds(byId, focusId), [byId, focusId]);
    // The scoped session ids: the focus alone, or the focus plus its subtree
    // (subagents + direct side conversations).
    const scopeIds = useMemo(() => scope === 'tree' ? subtreeIdsWithSide(byId, focusId, childIndex, localSideIds) : [focusId], [byId, scope, focusId, childIndex, localSideIds]);
    const children = useMemo(() => directSubagentIds(byId, focusId, childIndex), [byId, focusId, childIndex]);
    // The per-child breakdown is derived server-side from the same lineage;
    // the view only needs the child ids to render rows and drill in.
    const mirrorBackParent = derivedParentOf(byId, focusId);
    // Live sessionStats updates every request step; mirror updatedAt alone
    // does not — fold both into the debounce key (same cadence as TTFT).
    const liveStats = useProjection('sessionStats');
    const scopedIds = [...new Set([...scopeIds, ...children, ...localSideIds])];
    const scopedRunning = hasScopedRunningSession(scopeIds, byId, sessionId, liveSessionRunning);
    // Identity of the id SET (not its per-id figures). A late mirror delivery
    // changes this; a real settled request only changes updatedAt / projection
    // fingerprints and must still trigger a refresh.
    const scopeIdsKey = scopedIds.join(',');
    const freshnessKey = buildStatsFreshnessKey(scopedIds, { activeSessionId: sessionId, rows: byId, liveSessionStats: liveStats });
    // Scope changes are immediate; only event freshness is debounced. The
    // request and its cache identity must always describe the same range —
    // a constant-size root + scope, never an enumerated id list. Passing
    // `scopeKey` as the debounce reset key snaps freshness on a range switch
    // instead of letting a stale timer fire a second fetch 250ms later.
    const scopeKey = `${focusId}\t${scope}`;
    const debouncedFreshnessKey = useDebouncedValue(freshnessKey, REFRESH_DEBOUNCE_MS, scopeKey);
    const initialCache = useMemo(() => getUsageViewCache(focusId, scope), [focusId, scope, retryToken]);
    // Serialized live polling for the request pool: settled requests already
    // bump `freshnessKey`, while in-flight WAITING / STREAMING rows emit no
    // session events mid-stream. When the host supplies `useSession`, idle
    // sessions schedule zero timers — a running-state transition wakes the view
    // immediately, then polls serially at 1s while running/waiting and 500ms
    // while streaming. Callers without `useSession` keep the 5s idle fallback.
    const [pollTick, setPollTick] = useState(0);
    const [pollSettle, setPollSettle] = useState(0);
    const [staleAt, setStaleAt] = useState(undefined);
    const lastOkAtRef = useRef(undefined);
    const pollTimerRef = useRef(undefined);
    const fetchingRef = useRef(false);
    const fetchVersionRef = useRef(0);
    const prevRunningStateRef = useRef({
        scopeKey,
        running: scopedRunning,
    });
    const pendingEdgeRefreshRef = useRef(false);
    /** The last successful read. A late session-mirror / sessionStats delivery
     * bumps the freshness key inside the first debounce window and reruns the
     * effect; coalescing that run avoids two identical GETs on opening the tab. */
    const recentRef = useRef(undefined);
    const [summaryState] = useAsyncResource(signal => {
        clearTimeout(pollTimerRef.current);
        fetchingRef.current = true;
        const version = ++fetchVersionRef.current;
        const recent = recentRef.current;
        const requestFocusId = focusId;
        const requestScope = scope;
        const requestScopeKey = scopeKey;
        const pricingRevision = getPricingRevision();
        // Only a mirror delivery coalesces: the id SET changed while the
        // scope / retry / poll intent stayed the same. A projection or
        // updatedAt churn (a real settled request) keeps the same ids and must
        // hit the route. Two debounce windows cover a mirror arriving a little
        // after mount; `coalesced` allows this at most once per range.
        const canReuse = recent !== undefined
            && !recent.coalesced
            && recent.idsKey !== scopeIdsKey
            && recent.scopeKey === requestScopeKey
            && recent.retryToken === retryToken
            && recent.pollTick === pollTick
            && recent.contextHealthEnabled === effectiveContextHealthEnabled
            && Date.now() - recent.at < REFRESH_DEBOUNCE_MS * 2;
        const settle = (value) => {
            if (!signal.aborted && pricingRevision === getPricingRevision()) {
                const now = Date.now();
                recentRef.current = {
                    scopeKey: requestScopeKey,
                    idsKey: scopeIdsKey,
                    retryToken,
                    pollTick,
                    contextHealthEnabled: effectiveContextHealthEnabled,
                    at: now,
                    value,
                    coalesced: canReuse,
                };
                setUsageViewCache(requestFocusId, requestScope, value, now);
                lastOkAtRef.current = now;
                setStaleAt(undefined);
            }
            return { scopeKey: requestScopeKey, summary: value };
        };
        // Stale-snapshot honesty: a failed refresh keeps the previous
        // snapshot on screen (silentAfterFirst) and stamps the failure so the
        // pool shows "数据截至 …" instead of pretending to be live. A new
        // scope's first failure still lands in `error` (no snapshot to keep —
        // the scopeKey switch resets both the kept value and this stamp).
        const deferDockRefresh = pendingDockRefreshDeferRef.current
            && !canReuse
            && getUsageViewCache(requestFocusId, requestScope) !== undefined;
        pendingDockRefreshDeferRef.current = false;
        const request = canReuse && recent !== undefined
            ? Promise.resolve(recent.value)
            : deferDockRefresh
                ? waitAbortable(DOCK_REFRESH_DEFER_MS, signal).then(ready => {
                    if (!ready)
                        throw new Error('aborted');
                    return fetchSessionSummary(requestFocusId, requestScope, signal);
                })
                : fetchSessionSummary(requestFocusId, requestScope, signal);
        return request
            .then(settle)
            .catch((error) => {
            if (!signal.aborted && lastOkAtRef.current !== undefined)
                setStaleAt(lastOkAtRef.current);
            throw error;
        })
            .finally(() => {
            // The scheduler's heartbeat: only a SETTLED fetch schedules the
            // next one (an aborted superseded attempt stays silent).
            if (version === fetchVersionRef.current) {
                fetchingRef.current = false;
                if (!signal.aborted) {
                    if (pendingEdgeRefreshRef.current && document.visibilityState === 'visible') {
                        pendingEdgeRefreshRef.current = false;
                        setPollTick(value => value + 1);
                    }
                    else {
                        setPollSettle(value => value + 1);
                    }
                }
            }
        });
    }, [debouncedFreshnessKey, retryToken, pollTick, effectiveContextHealthEnabled], { silentAfterFirst: true, resetOnScopeChange: true, retryToken, scopeKey });
    // A range switch or cache invalidation seeds freshness from any valid cached
    // snapshot of the target range (so a failed background refresh stamps
    // `cached.fetchedAt`) or clears it when uncached.
    useEffect(() => {
        lastOkAtRef.current = initialCache?.fetchedAt;
        setStaleAt(undefined);
        pendingEdgeRefreshRef.current = false;
    }, [scopeKey, initialCache]);
    const hasLiveForScope = summaryState.status === 'ready' && summaryState.value.scopeKey === scopeKey;
    const liveReadySummary = hasLiveForScope ? summaryState.value.summary : undefined;
    const displaySummary = liveReadySummary ?? initialCache?.summary;
    const hasDisplaySummary = displaySummary !== undefined;
    const isPlaceholder = !hasDisplaySummary && summaryState.status === 'loading';
    const [revealScope, setRevealScope] = useState(null);
    const shouldAnimateReveal = !isPlaceholder && hasDisplaySummary && revealScope === scopeKey;
    useLayoutEffect(() => {
        if (isPlaceholder) {
            if (revealScope !== scopeKey)
                setRevealScope(scopeKey);
            return;
        }
        if (revealScope !== scopeKey) {
            if (revealScope !== null)
                setRevealScope(null);
            return;
        }
        if (!hasDisplaySummary) {
            setRevealScope(null);
            return;
        }
        const timer = window.setTimeout(() => {
            setRevealScope(current => (current === scopeKey ? null : current));
        }, 180);
        return () => window.clearTimeout(timer);
    }, [isPlaceholder, hasDisplaySummary, scopeKey, revealScope]);
    const activeCount = liveReadySummary?.requestDetails?.activeCount ?? 0;
    const hasActive = activeCount > 0;
    const hasStreaming = liveReadySummary?.requestDetails?.items.some(item => item.state === 'streaming') ?? false;
    const isPollActive = hasActive || scopedRunning;
    const canCompactNow = compactSession !== undefined
        && focusId === sessionId
        && !liveIsSubagent
        && !liveSessionBusy
        && !scopedRunning
        && !hasActive;
    const handleCompactNow = useCallback(async () => {
        if (compactSession === undefined)
            return { ok: false };
        const result = await compactSession();
        if (result.ok) {
            deleteUsageViewCache(focusId, scope);
            setRetryToken(token => token + 1);
        }
        return result;
    }, [compactSession, focusId, scope]);
    // The subagent table's rows: the mirror's local children (drillable) with
    // the host roster's names / labels merged in, then the roster's external
    // children. The roster rides the same read as the figures, so a settled
    // refresh repaints names and numbers together.
    const roster = displaySummary?.subagents;
    const subagentRows = useMemo(() => buildSubagentRows(children, byId, roster), [children, byId, roster]);
    const sideRoster = displaySummary?.sideConversations;
    const sideSessionIdSet = useMemo(() => {
        const ids = new Set(localSideIds);
        for (const item of sideRoster ?? [])
            ids.add(item.id);
        return ids;
    }, [localSideIds, sideRoster]);
    const activePoolSessionIds = useMemo(() => {
        const ids = new Set();
        for (const item of displaySummary?.requestDetails?.items ?? []) {
            if (item.state === 'waiting' || item.state === 'streaming')
                ids.add(item.sessionId);
        }
        return ids;
    }, [displaySummary?.requestDetails?.items]);
    const sideRows = useMemo(() => buildSideConversationRows(localSideIds, byId, sideRoster, displaySummary?.children, activePoolSessionIds), [localSideIds, byId, sideRoster, displaySummary?.children, activePoolSessionIds]);
    // Running-state edge trigger: wake immediately when a turn starts (so a
    // `waiting` row lands without waiting for any interval) and perform one
    // closing refresh when it stops (catching cancelled/failed turns that emit
    // no new token usage).
    useEffect(() => {
        const prev = prevRunningStateRef.current;
        prevRunningStateRef.current = { scopeKey, running: scopedRunning };
        if (prev.scopeKey !== scopeKey || prev.running === scopedRunning)
            return;
        if (document.visibilityState !== 'visible')
            return;
        if (fetchingRef.current) {
            pendingEdgeRefreshRef.current = true;
            return;
        }
        clearTimeout(pollTimerRef.current);
        setPollTick(value => value + 1);
    }, [scopeKey, scopedRunning]);
    useEffect(() => {
        if (document.visibilityState !== 'visible' || fetchingRef.current)
            return;
        const intervalMs = hasStreaming
            ? 500
            : isPollActive
                ? 1_000
                : hasRuntimeSignal
                    ? undefined
                    : 5_000;
        if (intervalMs === undefined)
            return;
        const timer = setTimeout(() => {
            if (document.visibilityState === 'visible')
                setPollTick(value => value + 1);
        }, intervalMs);
        pollTimerRef.current = timer;
        return () => { clearTimeout(timer); };
    }, [pollSettle, hasStreaming, isPollActive, hasRuntimeSignal]);
    useEffect(() => {
        const onVisibility = () => {
            if (document.visibilityState === 'visible' && !fetchingRef.current)
                setPollTick(value => value + 1);
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => { document.removeEventListener('visibilitychange', onVisibility); };
    }, []);
    const mirrorStats = useMemo(() => aggregateScopedProjections(scopeIds, byId, sessionId, liveStats), [scopeIds, byId, sessionId, liveStats]);
    const readySummary = displaySummary;
    const hasAnyRequests = readySummary !== undefined
        && (readySummary.total.requests > 0 || (readySummary.total.failures ?? 0) > 0);
    const showContextHealthPill = effectiveContextHealthEnabled
        && hasAnyRequests
        && readySummary?.contextHealth !== undefined;
    const showDockToRail = effectiveDockMode !== 'rail' && effectiveCanDockToRail && onDockToRail !== undefined;
    const showExpandToInline = effectiveDockMode === 'rail' && onExpandToInline !== undefined;
    const sessionScopeLabel = t('view.scope.session');
    const treeScopeLabel = sideRows.length > 0
        ? t(subagentRows.length > 0 ? 'view.scope.treeWithSide' : 'view.scope.treeSideOnly')
        : t('view.scope.tree');
    const header = (_jsxs("header", { className: styles['head'], children: [_jsxs("div", { className: styles['segmented'], role: "group", "aria-label": t('view.scope.label'), children: [_jsx("button", { type: "button", className: scope === 'session' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": scope === 'session', "data-label": sessionScopeLabel, onClick: () => setScope('session'), children: sessionScopeLabel }), _jsx("button", { type: "button", className: scope === 'tree' ? `${styles['segBtn']} ${styles['segActive']}` : styles['segBtn'], "aria-pressed": scope === 'tree', "data-label": treeScopeLabel, onClick: () => setScope('tree'), children: treeScopeLabel })] }), (showContextHealthPill || showDockToRail || showExpandToInline) && (_jsxs("div", { className: styles['headRight'], children: [showContextHealthPill && (_jsx(ContextHealthPill, { snapshot: readySummary?.contextHealth, hasRequests: hasAnyRequests, isTreeScope: scope === 'tree', onJump: jumpToContextHealth, t: t })), showDockToRail && (_jsxs("button", { type: "button", className: styles['dockBtn'], title: t('view.dockToRailHint'), "data-dock-action": "rail", onClick: () => onDockToRail(openView), children: [_jsx(DockToRailIcon, {}), _jsx("span", { children: t('view.dockToRail') })] })), showExpandToInline && (_jsxs("button", { type: "button", className: styles['dockBtn'], title: t('view.expandToInlineHint'), "data-dock-action": "inline", onClick: onExpandToInline, children: [_jsx(ExpandToInlineIcon, {}), _jsx("span", { children: t('view.expandToInline') })] }))] }))] }));
    const summaryCurrency = displaySummary?.currency;
    const summaryFxRate = displaySummary?.usdExchangeRate;
    const view = useMemo(() => (summaryCurrency !== undefined && summaryFxRate !== undefined
        ? currencyViewOf({ currency: summaryCurrency, usdExchangeRate: summaryFxRate })
        : { symbol: '￥', rate: 1 }), [summaryCurrency, summaryFxRate]);
    const canInspectCall = focusId === sessionId && typeof inspectCall === 'function';
    const handleInspectCall = useCallback((callId, seq) => {
        if (typeof inspectCall !== 'function')
            return;
        const token = inspectTokenRef.current + 1;
        inspectTokenRef.current = token;
        if (seq !== undefined && typeof ensureHistoryThrough === 'function') {
            void Promise.resolve(ensureHistoryThrough(seq))
                .catch(() => undefined)
                .finally(() => {
                if (inspectTokenRef.current === token)
                    inspectCall(callId);
            });
        }
        else {
            inspectCall(callId);
        }
    }, [inspectCall, ensureHistoryThrough]);
    const [isStickyComposerHost, setIsStickyComposerHost] = useState(false);
    useLayoutEffect(() => {
        if (effectiveDockMode !== 'inline') {
            setIsStickyComposerHost(false);
            return;
        }
        setIsStickyComposerHost(detectStickyComposerHost(rootRef.current));
    }, [effectiveDockMode, sessionId]);
    const dockEnterClass = dockEnter === 'to-inline'
        ? styles['dockEnterInline']
        : dockEnter === 'to-rail'
            ? styles['dockEnterRail']
            : undefined;
    const rootInnerClass = dockEnterClass !== undefined
        ? `${styles['rootInner']} ${dockEnterClass}`
        : styles['rootInner'];
    const composerHostAttrs = isStickyComposerHost
        ? { 'data-composer-layout': 'sticky' }
        : COMPOSER_OVERLAY;
    if (displaySummary === undefined) {
        if (summaryState.status === 'error') {
            return (_jsx("div", { ref: rootRef, className: styles['root'], "data-dock-mode": effectiveDockMode, "data-usage-view-host": effectiveDockMode, "data-dock-enter": dockEnter ?? undefined, ...composerHostAttrs, children: _jsx("div", { className: styles['scrollBody'], children: _jsx("div", { className: rootInnerClass, children: _jsxs(PricingAssociationProvider, { view: { symbol: '￥', rate: 1 }, t: t, children: [header, _jsx("p", { className: styles['error'], children: t('loadFailed', { message: summaryState.message }) }), _jsx("button", { type: "button", className: styles['button'], onClick: retry, children: t('retry') })] }) }) }) }));
        }
        return (_jsx("div", { ref: rootRef, className: styles['root'], "data-dock-mode": effectiveDockMode, "data-usage-view-host": effectiveDockMode, "data-dock-enter": dockEnter ?? undefined, ...composerHostAttrs, children: _jsx("div", { className: styles['scrollBody'], children: _jsx("div", { className: rootInnerClass, children: _jsxs(PricingAssociationProvider, { view: { symbol: '￥', rate: 1 }, t: t, children: [header, _jsxs("div", { className: styles['kpiBand'], "data-kpi-placeholder": "true", "aria-busy": "true", children: [_jsx("div", { className: styles['cards'], children: Array.from({ length: 6 }, (_, idx) => (_jsxs("div", { className: `${surface['surface']} ${styles['skelCard']}`, "aria-hidden": "true", children: [_jsx("span", { className: styles['skelCardLabel'], children: _jsx("span", { className: `${styles['skelBar']} ${styles['skelBarLabel']}` }) }), _jsx("span", { className: styles['skelCardValue'], children: _jsx("span", { className: `${styles['skelBar']} ${styles['skelBarValue']}` }) })] }, idx))) }), _jsxs("div", { className: `${surface['surface']} ${styles['tokenMixCard']} ${styles['skelMixCard']}`, "aria-hidden": "true", children: [_jsx("div", { className: styles['tokenMixBarRow'], children: _jsx("div", { className: `${styles['skelBar']} ${styles['skelMixBar']}` }) }), _jsx("div", { className: styles['tokenMixList'], children: Array.from({ length: 4 }, (_, idx) => (_jsx("span", { className: `${styles['skelBar']} ${styles['skelMixChip']}` }, idx))) })] })] }), _jsxs("section", { className: `${surface['surface']} ${styles['trendPanel']}`, "data-trend-placeholder": "true", "aria-busy": "true", children: [_jsxs("div", { className: styles['chartHead'], children: [_jsxs("div", { className: styles['chartHeadLeft'], children: [_jsx("span", { className: `${styles['skelBar']} ${styles['skelChartTitle']}` }), _jsx("span", { className: `${styles['skelBar']} ${styles['skelChartSub']}` })] }), _jsx("div", { className: styles['chartHeadRight'], children: _jsx("span", { className: `${styles['skelBar']} ${styles['skelChartCtrl']}` }) })] }), _jsxs("div", { className: styles['skelChartStage'], style: { height: '172px' }, "data-trend-stage-placeholder": "true", "aria-hidden": "true", children: [_jsx("span", { className: styles['skelChartGridLine'] }), _jsx("span", { className: styles['skelChartGridLine'] }), _jsx("span", { className: styles['skelChartGridLine'] })] }), _jsx("div", { className: styles['modelBand'], "aria-hidden": "true", children: _jsxs("div", { className: styles['modelSingleRow'], children: [_jsx("span", { className: styles['modelSingleLeft'], children: _jsx("span", { className: `${styles['skelBar']} ${styles['skelModelName']}` }) }), _jsx("span", { className: styles['modelSingleRight'], children: _jsx("span", { className: `${styles['skelBar']} ${styles['skelModelMeta']}` }) })] }) })] }), _jsxs("section", { className: styles['poolSection'], "data-pool-placeholder": "true", "aria-hidden": "true", children: [_jsxs("div", { className: styles['poolHead'], children: [_jsx("span", { className: `${styles['skelBar']} ${styles['skelPoolTitle']}` }), _jsx("span", { className: `${styles['skelBar']} ${styles['skelPoolMeta']}` })] }), _jsxs("div", { className: `${surface['surface']} ${styles['latestPanel']} ${styles['latestPanelStatic']} ${styles['skelLatestPanel']}`, children: [_jsxs("div", { className: styles['skelLatestTop'], children: [_jsx("span", { className: `${styles['skelBar']} ${styles['skelPoolBadge']}` }), _jsx("span", { className: `${styles['skelBar']} ${styles['skelPoolModel']}` })] }), _jsx("div", { className: styles['skelLatestMetrics'], children: Array.from({ length: 6 }, (_, idx) => (_jsx("span", { className: `${styles['skelBar']} ${styles['skelLatestMetric']}` }, idx))) })] })] }), _jsxs("section", { className: styles['subagents'], "data-subagents-placeholder": "true", "aria-hidden": "true", children: [_jsx("div", { className: styles['subagentsHead'], children: _jsx("span", { className: `${styles['skelBar']} ${styles['skelPoolTitle']}` }) }), _jsx("span", { className: `${styles['skelBar']} ${styles['skelSubagentRow']}` })] })] }) }) }) }));
    }
    const summary = displaySummary;
    const revealClass = shouldAnimateReveal ? styles['revealFade'] : undefined;
    const headerTiming = resolveHeaderTiming({
        isSoloActive: scope === 'session' && focusId === sessionId,
        liveStats,
        mirrorAggregate: mirrorStats,
        serverTiming: summary.timing,
        totalPerf: summary.total,
    });
    const ttftText = headerTiming.ttftMs !== undefined ? formatTtft(headerTiming.ttftMs) : '—';
    const speedText = headerTiming.tokensPerSec !== undefined ? formatSpeed(headerTiming.tokensPerSec) : '—';
    const { total } = summary;
    const hasPeakPill = costsAvailable(summary.costState)
        && summary.peakBreakdown !== undefined
        && summary.peakBreakdown.peakCost > 0
        && summary.totalCost > 0;
    const costDisplay = costCardDisplay({
        totalCost: summary.totalCost,
        excludedCost: summary.excludedCost,
        excludedProviderCount: summary.excludedProviderCount,
        costState: summary.costState,
        view,
    });
    const costSubline = excludedCostSubline(summary.excludedCost, summary.excludedProviderCount, summary.costState, view, t);
    return (_jsx("div", { ref: rootRef, className: styles['root'], "data-dock-mode": effectiveDockMode, "data-usage-view-host": effectiveDockMode, "data-dock-enter": dockEnter ?? undefined, "data-narrow-trend": isNarrowTrend ? 'true' : undefined, ...composerHostAttrs, children: _jsx("div", { className: styles['scrollBody'], children: _jsx("div", { className: rootInnerClass, children: _jsxs(PricingAssociationProvider, { resolutions: summary.modelResolutions, feedVersion: summary.feedVersion, view: view, t: t, children: [header, summary.requestDetails === undefined && staleAt !== undefined && (_jsx("div", { className: styles['poolNotice'], role: "status", children: t('pool.stale', { time: formatTimeOfDay(staleAt) }) })), total.requests === 0 && (total.failures ?? 0) === 0
                            // The session has no recorded requests (successful or failed); the
                            // stat band is skipped but the subagent table below still renders
                            // (children may hold usage even when this session's scoped summary
                            // is empty).
                            ? _jsx("p", { className: revealClass ? `${styles['empty']} ${revealClass}` : styles['empty'], children: t('view.empty') })
                            : (_jsxs(_Fragment, { children: [_jsxs("div", { className: revealClass ? `${styles['kpiBand']} ${revealClass}` : styles['kpiBand'], "data-kpi-band": "true", children: [_jsxs("div", { className: styles['cards'], children: [_jsx(RequestsStatCard, { requests: total.requests, failures: total.failures ?? 0, failuresByCode: total.failuresByCode, icon: KPI_ICONS.requests, t: t }), _jsx("div", { className: hasPeakPill ? styles['costCardWithPeak'] : styles['costCardSlot'], "data-cost-card-with-peak": hasPeakPill ? 'true' : undefined, children: _jsx(StatCard, { label: t('stat.cost'), value: costDisplay.value, valueMuted: costDisplay.valueMuted, subline: costSubline, icon: KPI_ICONS.cost, accent: "cost", ...(hasPeakPill && summary.peakBreakdown !== undefined
                                                                ? { labelExtra: _jsx(PeakCostPill, { breakdown: summary.peakBreakdown, totalCost: summary.totalCost, view: view, t: t }) }
                                                                : {}) }) }), _jsx(StatCard, { label: t('stat.totalTokens'), value: formatTokens(totalTokens(total)), icon: KPI_ICONS.tokens }), _jsx(StatCard, { label: t('stat.hitRate'), value: _jsx(HitRateText, { totals: total }), icon: KPI_ICONS.hit, accent: "hit" }), _jsx(StatCard, { label: t('view.ttft'), value: ttftText, icon: KPI_ICONS.ttft }), _jsx(StatCard, { label: t('view.speed'), value: `${speedText} tok/s`, icon: KPI_ICONS.speed })] }), !isNarrowTrend
                                                ? (_jsx(TokenMixCard, { totals: total, bucketCosts: summary.bucketCosts, metric: chartMetric === 'cost' && costsAvailable(summary.costState) ? 'cost' : 'tokens', view: view, hiddenBuckets: hiddenBuckets, disabled: chartMetric === 'cost' && costsAvailable(summary.costState) && summary.bucketCosts === undefined, onToggle: handleToggleBucket, onSolo: handleSoloBucket, onReset: handleResetBuckets, t: t }))
                                                : null] }), _jsx(PricingStatus, { costState: summary.costState, pricingUnavailableReason: summary.pricingUnavailableReason, associationStorageError: summary.associationStorageError, customPricingStorageError: summary.customPricingStorageError, cloudCoveredCustomPrices: summary.cloudCoveredCustomPrices, t: t }), costsAvailable(summary.costState) && summary.unpricedModels.length > 0
                                        ? (_jsx("p", { className: styles['warning'], role: "status", children: t('unpriced.warning', {
                                                count: String(summary.unpricedModels.length),
                                                models: summary.unpricedModels.join(', '),
                                                zero: formatCost(0, view),
                                            }) }))
                                        : null, _jsx(SessionTrendPanel, { summary: summary, view: view, chartMode: chartMode, chartMetric: chartMetric, chartAxis: chartAxis, includeAux: includeAux, hiddenBuckets: hiddenBuckets, selectedModel: selectedModel, narrowMode: isNarrowTrend, revealClass: revealClass, onChartModeChange: setChartMode, onChartMetricChange: setChartMetric, onChartAxisChange: setChartAxis, onToggleIncludeAux: handleToggleIncludeAux, onToggleBucket: handleToggleBucket, onSoloBucket: handleSoloBucket, onResetBuckets: handleResetBuckets, onToggleModelHighlight: handleToggleModelHighlight, onClearModelHighlight: handleClearModelHighlight, t: t })] })), summary.requestDetails !== undefined && (_jsx(RequestPoolSections, { details: summary.requestDetails, focusId: focusId, ...(sideSessionIdSet.size > 0 ? { sideSessionIds: sideSessionIdSet } : {}), view: view, ...shouldAnimateReveal ? { revealFade: true } : {}, ...staleAt !== undefined ? { staleAt } : {}, ...effectiveContextHealthEnabled && summary.contextHealth !== undefined ? {
                                compactionRois: summary.contextHealth.compactionRois,
                                compactionCurrency: summary.contextHealth.currency,
                            } : {}, t: t })), effectiveContextHealthEnabled && (summary.contextHealth !== undefined || !hasAnyRequests) && (_jsx(ContextHealthCard, { snapshot: summary.contextHealth, hasRequests: hasAnyRequests, isTreeScope: scope === 'tree', expandSignal: healthExpandSignal, ...canInspectCall ? { onInspectCall: handleInspectCall } : {}, ...canCompactNow ? { onCompactNow: handleCompactNow } : {}, t: t })), _jsxs("section", { className: revealClass ? `${styles['subagents']} ${revealClass}` : styles['subagents'], children: [_jsxs("div", { className: styles['subagentsHead'], children: [_jsx("h3", { className: styles['subtitle'], children: t('view.subagents.title', { count: String(subagentRows.length) }) }), roster?.teamMode === true
                                            ? (_jsx("span", { className: styles['teamBadge'], title: t('view.subagents.teamHint'), children: t('view.subagents.team') }))
                                            : null, (() => {
                                            // The up-navigation control sits with the derived-sessions section
                                            // it returns from; fall back to server-supplied parentSession so
                                            // archived side conversations remain navigable back to main.
                                            const backParent = mirrorBackParent ?? summary.parentSession?.id;
                                            if (backParent === undefined)
                                                return null;
                                            const parentSummary = byId[backParent];
                                            const parentTitle = parentSummary?.displayTitle ?? summary.parentSession?.title ?? backParent;
                                            if (parentSummary === undefined && summary.parentSession === undefined)
                                                return null;
                                            const parentId = backParent;
                                            return (_jsx("button", { type: "button", className: styles['back'], onClick: () => setFocusId(parentId), children: t('view.back', { title: parentTitle }) }));
                                        })()] }), subagentRows.length === 0
                                    ? _jsx("p", { className: styles['muted'], children: t('view.subagents.none') })
                                    : (_jsx("div", { ref: subagentsRef, onScroll: handleSubagentsScroll, className: styles['subagentsWrap'], tabIndex: 0, role: "region", "aria-label": t('view.subagents.scroll'), children: _jsxs("table", { className: styles['table'], "aria-label": t('view.subagents.title', { count: String(subagentRows.length) }), children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: styles['modelHead'], children: t('view.subagents.titleCol') }), _jsx("th", { children: t('stat.requests') }), _jsx("th", { children: t('stat.totalTokens') }), _jsx("th", { children: t('stat.cost') }), _jsx("th", { children: t('stat.hitRate') }), _jsx("th", { children: t('view.ttft') }), _jsx("th", { children: t('view.speed') })] }) }), _jsx("tbody", { children: subagentRows.map(row => {
                                                        const rowSummary = byId[row.id];
                                                        const text = subagentRowText(row, rowSummary);
                                                        const identity = (_jsx(SubagentNameCell, { text: text, title: subagentHover(row, t), onDrill: row.external ? undefined : () => setFocusId(row.id) }));
                                                        // An external child runs elsewhere: no local session, so
                                                        // no usage to show. Its figure cells merge into the one
                                                        // sentence that says so — a row of dashes would read as
                                                        // "measured, and zero".
                                                        if (row.external) {
                                                            return (_jsxs("tr", { className: styles['extRow'], children: [_jsx("td", { className: styles['childCell'], children: identity }), _jsx("td", { className: styles['extNote'], colSpan: 6, children: t('view.subagents.externalNote') })] }, row.id));
                                                        }
                                                        const usage = summary.children?.[row.id];
                                                        // TTFT / throughput come from the host's record-derived
                                                        // breakdown, NOT the runtime mirror: finished subagents
                                                        // do not retain a sessionStats projection.
                                                        const timing = usage?.timing;
                                                        // A nested-subagent marker: the count of THIS child's own
                                                        // direct subagents, so the table signals before the
                                                        // drill-in that the row has a subtree of its own.
                                                        const nestedCount = directSubagentIds(byId, row.id, childIndex).length;
                                                        return (_jsxs("tr", { children: [_jsxs("td", { className: styles['childCell'], children: [identity, nestedCount > 0
                                                                            ? (_jsxs("span", { className: styles['nestedBadge'], "aria-label": t('view.subagents.nested', { count: String(nestedCount) }), children: ["(", nestedCount, ")"] }))
                                                                            : null] }), _jsx("td", { children: usage?.total.requests.toLocaleString() ?? '—' }), _jsx("td", { children: usage !== undefined ? formatTokens(totalTokens(usage.total)) : '—' }), _jsx("td", { className: styles['costCol'], children: usage !== undefined && costsAvailable(summary.costState) && costsAvailable(usage.costState) ? formatCost(usage.totalCost, view) : '—' }), _jsx("td", { children: usage !== undefined ? _jsx(HitRateText, { totals: usage.total }) : '—' }), _jsx("td", { children: timing !== undefined && timing.ttftSteps > 0 ? formatTtft(timing.ttftMs / timing.ttftSteps) : '—' }), _jsx("td", { children: timing !== undefined && timing.decodeMs > 0 ? `${formatSpeed(timing.decodeTokens / (timing.decodeMs / 1_000))} tok/s` : '—' })] }, row.id));
                                                    }) })] }) }))] }), sideRows.length > 0 && (_jsxs("section", { className: revealClass ? `${styles['subagents']} ${revealClass}` : styles['subagents'], "data-side-conversations": "true", children: [_jsx("div", { className: styles['subagentsHead'], children: _jsx("h3", { className: styles['subtitle'], children: t('view.side.title', { count: String(sideRows.length) }) }) }), _jsx("div", { className: styles['subagentsWrap'], tabIndex: 0, role: "region", "aria-label": t('view.side.scroll'), children: _jsxs("table", { className: styles['table'], "aria-label": t('view.side.title', { count: String(sideRows.length) }), children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: styles['modelHead'], children: t('view.subagents.titleCol') }), _jsx("th", { children: t('stat.requests') }), _jsx("th", { children: t('stat.totalTokens') }), _jsx("th", { children: t('stat.cost') }), _jsx("th", { children: t('stat.hitRate') }), _jsx("th", { children: t('view.ttft') }), _jsx("th", { children: t('view.speed') })] }) }), _jsx("tbody", { children: sideRows.map(row => {
                                                    const rowSummary = byId[row.id];
                                                    const text = rowSummary?.title
                                                        ?? (rowSummary?.displayTitle !== undefined && rowSummary.displayTitle !== row.id ? rowSummary.displayTitle : undefined)
                                                        ?? row.title
                                                        ?? row.id;
                                                    const usage = summary.children?.[row.id];
                                                    const timing = usage?.timing;
                                                    return (_jsxs("tr", { children: [_jsx("td", { className: styles['childCell'], children: _jsx(SubagentNameCell, { text: text, title: t('view.side.tip', { id: row.id }), onDrill: () => setFocusId(row.id) }) }), _jsx("td", { children: usage?.total.requests.toLocaleString() ?? '—' }), _jsx("td", { children: usage !== undefined ? formatTokens(totalTokens(usage.total)) : '—' }), _jsx("td", { className: styles['costCol'], children: usage !== undefined && costsAvailable(summary.costState) && costsAvailable(usage.costState) ? formatCost(usage.totalCost, view) : '—' }), _jsx("td", { children: usage !== undefined ? _jsx(HitRateText, { totals: usage.total }) : '—' }), _jsx("td", { children: timing !== undefined && timing.ttftSteps > 0 ? formatTtft(timing.ttftMs / timing.ttftSteps) : '—' }), _jsx("td", { children: timing !== undefined && timing.decodeMs > 0 ? `${formatSpeed(timing.decodeTokens / (timing.decodeMs / 1_000))} tok/s` : '—' })] }, row.id));
                                                }) })] }) })] })), (total.requests > 0 || (total.failures ?? 0) > 0) && _jsx("p", { className: styles['note'], children: t('view.note') })] }) }) }) }));
}
//# sourceMappingURL=UsageView.js.map