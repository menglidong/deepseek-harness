import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Global cache-expiry observation dialog opened from the FilterBar tail action
 * next to the pricing table. Shows every `(provider, modelFamily)` observed in
 * the rolling 45-day window, whether a one-way expiry warning threshold is
 * active or still collecting timeout misses, and per-route observation details
 * tucked into HoverHint badges.
 *
 * @module token-usage/client/CacheSurvivalDialog
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAsyncResource } from "./async-resource.js";
import { formatIdleDurationFloor, formatPeakCountdown } from "./CostPill.js";
import { localizedProviderLabel } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import { fetchStats } from "./stats-client.js";
import shared from './PricingDialog.module.css';
import styles from './CacheSurvivalDialog.module.css';
function fetchCacheSurvivalOverview(signal) {
    return fetchStats({ intent: 'cache-survival' }, { signal });
}
function shortModelTail(model) {
    const idx = model.lastIndexOf('/');
    return idx >= 0 && idx < model.length - 1 ? model.slice(idx + 1) : model;
}
function formatObservedTime(ms) {
    if (!Number.isFinite(ms) || ms <= 0)
        return '—';
    const d = new Date(ms);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${min}`;
}
function formatIdleBound(ms) {
    const formatted = formatIdleDurationFloor(ms);
    return formatted.startsWith('<') ? '1m' : formatted;
}
/** Format an idle duration with second precision when minute rounding would invert hit/miss bounds. */
function formatIdleSeconds(ms) {
    if (!Number.isFinite(ms) || ms <= 0)
        return '0s';
    const totalSeconds = Math.max(1, Math.round(ms / 1000));
    if (totalSeconds < 60)
        return `${totalSeconds}s`;
    const totalMinutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (totalMinutes < 60)
        return seconds > 0 ? `${totalMinutes}m ${seconds}s` : `${totalMinutes}m`;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}
function formatObservedBounds(maxHitIdleMs, minExpiredMissIdleMs) {
    if (maxHitIdleMs !== undefined && minExpiredMissIdleMs !== undefined) {
        const ceilHitMin = Math.ceil(maxHitIdleMs / 60_000);
        const floorMissMin = Math.floor(minExpiredMissIdleMs / 60_000);
        if (maxHitIdleMs < minExpiredMissIdleMs && ceilHitMin > floorMissMin) {
            return {
                maxHitText: formatIdleSeconds(maxHitIdleMs),
                minMissText: formatIdleSeconds(minExpiredMissIdleMs),
            };
        }
    }
    return {
        ...(maxHitIdleMs !== undefined ? { maxHitText: formatPeakCountdown(maxHitIdleMs) } : {}),
        ...(minExpiredMissIdleMs !== undefined ? { minMissText: formatIdleDurationFloor(minExpiredMissIdleMs) } : {}),
    };
}
function formatMissRange(row) {
    if (row.minExpiredMissIdleMs === undefined || row.maxExpiredMissIdleMs === undefined)
        return null;
    if (row.maxExpiredMissIdleMs <= row.minExpiredMissIdleMs)
        return null;
    const minText = formatIdleDurationFloor(row.minExpiredMissIdleMs);
    const maxText = formatPeakCountdown(row.maxExpiredMissIdleMs);
    return minText === maxText ? null : `${minText}–${maxText}`;
}
function buildRowHint(row, minMisses, t) {
    const parts = [];
    if (row.status === 'fitted' && row.missFromMs !== undefined) {
        parts.push(t('cacheOverview.rowHint.fitted', {
            threshold: formatIdleBound(row.missFromMs),
            misses: String(row.expiredMissCount),
        }));
    }
    else {
        const remaining = Math.max(0, minMisses - row.expiredMissCount);
        parts.push(t('cacheOverview.rowHint.collecting', {
            current: String(row.expiredMissCount),
            required: String(minMisses),
            remaining: String(remaining),
        }));
    }
    const missRange = formatMissRange(row);
    if (missRange !== null) {
        parts.push(t('cacheOverview.rowHint.missRange', { span: missRange }));
    }
    if (row.absorbedMissCount > 0) {
        parts.push(t('cacheOverview.rowHint.absorbed', { count: String(row.absorbedMissCount) }));
    }
    parts.push(t('cacheOverview.rowHint.lastSample', { time: formatObservedTime(row.lastSampleAt) }));
    return parts.join('\n');
}
export function CacheSurvivalDialog({ onClose, t }) {
    const dialogRef = useRef(null);
    const backdropPress = useRef(false);
    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialog !== null && !dialog.open && typeof dialog.showModal === 'function') {
            dialog.showModal();
            // Move initial focus onto the dialog container itself instead of the
            // first focusable button (the title `?` HoverHint), which would
            // otherwise open the tooltip immediately and cover the top table rows.
            dialog.focus({ preventScroll: true });
        }
    }, []);
    const [state, retry] = useAsyncResource(fetchCacheSurvivalOverview, [], { retryToken: 0 });
    const [filter, setFilter] = useState('all');
    const payload = state.status === 'ready' ? state.value : null;
    const rows = payload?.rows ?? [];
    const fittedCount = useMemo(() => rows.filter(r => r.status === 'fitted').length, [rows]);
    const visibleRows = useMemo(() => (filter === 'all' ? rows : rows.filter(r => r.status === filter)), [rows, filter]);
    // Show the trailing model segment when unique within a provider; keep the
    // full gateway-prefixed id if two paths share the same tail.
    const duplicateTails = useMemo(() => {
        const counts = new Map();
        for (const row of rows) {
            const key = `${row.provider}\0${shortModelTail(row.model)}`;
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        return counts;
    }, [rows]);
    const providerGroups = useMemo(() => {
        const byProvider = new Map();
        for (const row of visibleRows) {
            let group = byProvider.get(row.provider);
            if (group === undefined) {
                group = {
                    provider: row.provider,
                    label: localizedProviderLabel(row.provider, payload?.providerNames?.[row.provider], t),
                    rows: [],
                    fittedCount: 0,
                    totalSamples: 0,
                };
                byProvider.set(row.provider, group);
            }
            group.rows.push(row);
            if (row.status === 'fitted')
                group.fittedCount += 1;
            group.totalSamples += row.sampleCount;
        }
        return [...byProvider.values()].sort((a, b) => {
            if (a.fittedCount !== b.fittedCount)
                return b.fittedCount - a.fittedCount;
            if (a.totalSamples !== b.totalSamples)
                return b.totalSamples - a.totalSamples;
            return a.label.localeCompare(b.label);
        });
    }, [visibleRows, payload?.providerNames, t]);
    return (_jsxs("dialog", { ref: dialogRef, tabIndex: -1, className: `${shared['dialog']} ${styles['dialog']}`, "aria-label": t('cacheOverview.title'), "data-cache-survival-dialog": true, onClose: event => { if (event.target === dialogRef.current)
            onClose(); }, onMouseDown: event => { backdropPress.current = event.target === dialogRef.current; }, onClick: event => {
            if (event.target === dialogRef.current && backdropPress.current)
                dialogRef.current?.close();
        }, onKeyDown: event => { if (event.key === 'Escape')
            event.stopPropagation(); }, children: [_jsxs("div", { className: shared['dialogHead'], children: [_jsxs("div", { className: styles['titleGroup'], children: [_jsx("span", { className: shared['dialogTitle'], children: t('cacheOverview.title') }), _jsx(HoverHint, { label: t('cacheOverview.ruleHint', {
                                    days: String(payload?.windowDays ?? 45),
                                    minMisses: String(payload?.minMisses ?? 2),
                                }), side: "bottom", align: "start", maxWidth: 320, children: _jsx("button", { type: "button", className: styles['helpBadge'], "aria-label": t('card.hintBadgeAria'), children: "?" }) }), payload !== null && (_jsx("span", { className: styles['summaryBadge'], "data-cache-overview-summary": true, children: t('cacheOverview.summary', { fitted: String(fittedCount), total: String(rows.length) }) }))] }), _jsx("button", { type: "button", className: shared['dialogClose'], "aria-label": t('pricing.close'), onClick: () => dialogRef.current?.close(), children: "\u2715" })] }), state.status === 'loading' && (_jsx("p", { className: styles['note'], children: t('loading') })), state.status === 'error' && (_jsxs("div", { className: styles['failRow'], children: [_jsx("p", { className: styles['note'], children: t('cacheOverview.loadFailed') }), _jsx("button", { type: "button", className: styles['retryBtn'], onClick: retry, children: t('retry') })] })), payload !== null && rows.length === 0 && (_jsx("p", { className: styles['note'], children: t('cacheOverview.empty', { days: String(payload.windowDays) }) })), payload !== null && rows.length > 0 && (_jsxs(_Fragment, { children: [_jsx("div", { className: styles['toolbar'], children: _jsx("div", { className: styles['filterGroup'], role: "group", "aria-label": t('cacheOverview.filter.label'), children: ['all', 'fitted', 'collecting'].map(kind => (_jsx("button", { type: "button", className: filter === kind ? `${styles['filterBtn']} ${styles['filterBtnActive']}` : styles['filterBtn'], "aria-pressed": filter === kind, onClick: () => setFilter(kind), children: t(`cacheOverview.filter.${kind}`) }, kind))) }) }), visibleRows.length === 0
                        ? _jsx("p", { className: styles['note'], children: t('cacheOverview.filterEmpty') })
                        : (_jsx("div", { className: shared['tableWrap'], children: _jsxs("table", { className: `${shared['table']} ${styles['table']}`, children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: styles['routeCol'], children: t('cacheOverview.col.route') }), _jsx("th", { className: styles['statusCol'], children: t('cacheOverview.col.status') }), _jsx("th", { children: t('cacheOverview.col.samples') }), _jsx("th", { children: t('cacheOverview.col.observed') })] }) }), _jsx("tbody", { children: providerGroups.flatMap(group => [
                                            _jsx("tr", { className: shared['groupRow'], "data-cache-overview-group": group.provider, children: _jsx("td", { colSpan: 4, children: _jsxs("span", { className: styles['groupHead'], children: [_jsx("span", { children: group.label }), _jsx("span", { className: styles['groupCount'], children: group.rows.length })] }) }) }, `group:${group.provider}`),
                                            ...group.rows.map(row => {
                                                const tail = shortModelTail(row.model);
                                                const displayModel = (duplicateTails.get(`${row.provider}\0${tail}`) ?? 0) > 1
                                                    ? row.model
                                                    : tail;
                                                const obsParts = [];
                                                const bounds = formatObservedBounds(row.maxHitIdleMs, row.minExpiredMissIdleMs);
                                                if (bounds.maxHitText !== undefined) {
                                                    obsParts.push(t('cacheOverview.obs.maxHit', { duration: bounds.maxHitText }));
                                                }
                                                if (bounds.minMissText !== undefined) {
                                                    const missKey = row.expiredMissCount > 1
                                                        ? 'cacheOverview.obs.missFrom'
                                                        : 'cacheOverview.obs.missAt';
                                                    obsParts.push(t(missKey, { duration: bounds.minMissText }));
                                                }
                                                const rowHint = buildRowHint(row, payload.minMisses, t);
                                                return (_jsxs("tr", { "data-cache-overview-row": row.status, children: [_jsx("td", { className: styles['routeCol'], children: _jsx("span", { className: styles['modelName'], title: row.model, children: displayModel }) }), _jsx("td", { className: styles['statusCol'], children: row.status === 'fitted' && row.missFromMs !== undefined
                                                                ? (_jsxs("span", { className: `${styles['statusBadge']} ${styles['statusFitted']}`, children: [_jsx("span", { className: styles['statusDot'], "aria-hidden": "true" }), t('cacheOverview.status.fitted', { threshold: formatIdleBound(row.missFromMs) })] }))
                                                                : (_jsxs("span", { className: `${styles['statusBadge']} ${styles['statusCollecting']}`, children: [_jsx("span", { className: styles['statusDot'], "aria-hidden": "true" }), t('cacheOverview.status.collecting', {
                                                                            current: String(row.expiredMissCount),
                                                                            required: String(payload.minMisses),
                                                                        })] })) }), _jsxs("td", { children: [_jsx("span", { children: row.hitCount }), _jsx("span", { className: styles['countMuted'], children: " / " }), _jsx("span", { className: row.expiredMissCount >= payload.minMisses ? styles['countActive'] : styles['countMuted'], children: row.expiredMissCount })] }), _jsx("td", { children: _jsxs("span", { className: styles['obsCell'], children: [_jsx("span", { children: obsParts.length > 0 ? obsParts.join(' · ') : '—' }), _jsx(HoverHint, { label: rowHint, side: "top", maxWidth: 300, children: _jsx("button", { type: "button", className: styles['rowHintBtn'], "aria-label": t('card.hintBadgeAria'), children: "?" }) })] }) })] }, `${row.provider}\0${row.model}`));
                                            }),
                                        ]) })] }) }))] }))] }));
}
//# sourceMappingURL=CacheSurvivalDialog.js.map