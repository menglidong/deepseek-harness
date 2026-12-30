import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Activity habits card body (browser half): renders the 3-tile summary strip
 * (global streak, peak hours, off-peak share with weekday-share fallback), the
 * 24-hour distribution micro bar chart with optional peak-hour backdrop bands
 * and hover/focus tooltip, and two compact habit rows (weekday vs weekend
 * split, top model + subagent delegation).
 *
 * @module token-usage/client/ActivityInsightsCard
 */
import { useState } from 'react';
import { formatTokens } from "./format.js";
import styles from './ActivityInsightsCard.module.css';
/** Fixed tick labels beneath the 24-hour micro bar chart. */
const HOUR_TICKS = ['00', '06', '12', '18', '23'];
function padHour(hour) {
    return String(hour).padStart(2, '0');
}
function formatHourRange(startHour, endHour) {
    return `${padHour(startHour)}:00–${padHour(endHour)}:00`;
}
function normalizeHours(hours) {
    const byHour = new Map();
    for (const bucket of hours) {
        byHour.set(bucket.hour, bucket);
    }
    return Array.from({ length: 24 }, (_, hour) => (byHour.get(hour) ?? { hour, requests: 0, tokens: 0, peakRequests: 0 }));
}
function tooltipAlignOf(hour) {
    if (hour <= 5)
        return 'left';
    if (hour >= 18)
        return 'right';
    return 'center';
}
function tooltipAlignClass(align) {
    if (align === 'left')
        return styles['tooltipLeft'] ?? '';
    if (align === 'right')
        return styles['tooltipRight'] ?? '';
    return styles['tooltipCenter'] ?? '';
}
/**
 * Render the Activity Insights card contents inside the dashboard panel shell.
 * @param props - aggregated activity habits and locale translator.
 */
export function ActivityInsightsCard({ activity, t }) {
    const [activeHour, setActiveHour] = useState(null);
    const streakZero = activity.streak.current === 0 && activity.streak.longest === 0;
    const hasPeakWindow = activity.totalRequests > 0
        && activity.peakWindow !== undefined
        && activity.peakWindow.requests > 0;
    const peakWindowPct = hasPeakWindow && activity.peakWindow !== undefined
        ? Math.round((activity.peakWindow.requests / activity.totalRequests) * 100)
        : 0;
    const peakSplit = activity.peakSplit;
    const peakSplitTotal = peakSplit !== undefined
        ? peakSplit.peakRequests + peakSplit.offPeakRequests
        : 0;
    const hasPeakSplit = peakSplit !== undefined && peakSplitTotal > 0;
    const offPeakPct = hasPeakSplit && peakSplit !== undefined
        ? Math.round((peakSplit.offPeakRequests / peakSplitTotal) * 100)
        : 0;
    const peakPct = 100 - offPeakPct;
    const dayKindTotal = activity.dayKind.weekdayRequests + activity.dayKind.weekendRequests;
    const weekdayPct = dayKindTotal > 0
        ? Math.round((activity.dayKind.weekdayRequests / dayKindTotal) * 100)
        : 0;
    const weekendPct = dayKindTotal > 0 ? 100 - weekdayPct : 0;
    const hourBuckets = normalizeHours(activity.hours);
    const peakHours = new Set(activity.peakScheduleHours);
    const maxRequests = hourBuckets.reduce((max, bucket) => Math.max(max, bucket.requests), 0);
    const delegationTotal = activity.delegation.mainRequests + activity.delegation.subagentRequests;
    const subagentPct = delegationTotal > 0
        ? Math.round((activity.delegation.subagentRequests / delegationTotal) * 100)
        : 0;
    const handleBarKeyDown = (event) => {
        if (event.key === 'Escape') {
            setActiveHour(null);
        }
    };
    return (_jsxs("div", { className: styles['root'], children: [_jsxs("div", { className: styles['summaryGrid'], children: [_jsxs("div", { className: styles['summaryTile'], children: [_jsxs("div", { className: styles['tileHead'], children: [_jsx("span", { className: styles['tileLabel'], children: t('activity.streak.label') }), _jsx("span", { className: styles['globalBadge'], children: t('activity.streak.globalBadge') })] }), _jsx("div", { className: styles['tileValue'], children: t('activity.streak.days', { count: activity.streak.current.toLocaleString() }) }), _jsx("div", { className: styles['tileSub'], children: streakZero
                                    ? '—'
                                    : t('activity.streak.longest', { count: activity.streak.longest.toLocaleString() }) })] }), _jsxs("div", { className: styles['summaryTile'], children: [_jsx("div", { className: styles['tileHead'], children: _jsx("span", { className: styles['tileLabel'], children: t('activity.peakWindow.label') }) }), _jsx("div", { className: styles['tileValue'], children: hasPeakWindow && activity.peakWindow !== undefined
                                    ? formatHourRange(activity.peakWindow.startHour, activity.peakWindow.endHour)
                                    : '—' }), _jsx("div", { className: styles['tileSub'], children: hasPeakWindow
                                    ? t('activity.peakWindow.share', { pct: String(peakWindowPct) })
                                    : '—' })] }), _jsxs("div", { className: styles['summaryTile'], children: [_jsx("div", { className: styles['tileHead'], children: _jsx("span", { className: styles['tileLabel'], children: hasPeakSplit ? t('activity.offPeak.label') : t('activity.weekdayShare.label') }) }), _jsx("div", { className: styles['tileValue'], children: hasPeakSplit
                                    ? `${offPeakPct}%`
                                    : dayKindTotal > 0
                                        ? `${weekdayPct}%`
                                        : '—' }), _jsx("div", { className: styles['tileSub'], children: hasPeakSplit
                                    ? t('activity.offPeak.peakSub', { pct: String(peakPct) })
                                    : dayKindTotal > 0
                                        ? t('activity.weekdayShare.weekendSub', { pct: String(weekendPct) })
                                        : '—' })] })] }), activity.totalRequests === 0
                ? (_jsx("div", { className: styles['emptyState'], "data-activity-empty": "true", children: t('activity.empty') }))
                : (_jsxs(_Fragment, { children: [_jsxs("div", { className: styles['chartSection'], children: [_jsxs("div", { className: styles['chartHead'], children: [_jsx("span", { className: styles['chartTitle'], children: t('activity.hourly.title') }), peakHours.size > 0 && (_jsxs("span", { className: styles['peakLegend'], "data-peak-legend": "true", children: [_jsx("span", { className: styles['peakSwatch'], "aria-hidden": "true" }), t('activity.hourly.peakLegend')] }))] }), _jsx("div", { className: styles['barsGrid'], role: "group", "aria-label": t('activity.hourly.aria'), children: hourBuckets.map(bucket => {
                                        const isPeakHour = peakHours.has(bucket.hour);
                                        const heightPct = bucket.requests > 0 && maxRequests > 0
                                            ? Math.max(8, Math.round((bucket.requests / maxRequests) * 100))
                                            : 0;
                                        const range = formatHourRange(bucket.hour, bucket.hour + 1);
                                        const isActive = activeHour === bucket.hour;
                                        const align = tooltipAlignOf(bucket.hour);
                                        const slotClass = isPeakHour
                                            ? `${styles['barSlot']} ${styles['barSlotPeak']}`
                                            : styles['barSlot'];
                                        const barClass = bucket.peakRequests > 0
                                            ? `${styles['bar']} ${styles['barPeak']}`
                                            : styles['bar'];
                                        const ariaLabel = t('activity.hourly.barAria', {
                                            range,
                                            requests: bucket.requests.toLocaleString(),
                                            tokens: t('activity.hourly.tooltipTokens', { tokens: formatTokens(bucket.tokens) }),
                                        });
                                        return (_jsxs("button", { type: "button", tabIndex: 0, className: slotClass, "aria-label": ariaLabel, "data-hour": bucket.hour, "data-peak-band": isPeakHour ? 'true' : undefined, onMouseEnter: () => setActiveHour(bucket.hour), onMouseLeave: () => setActiveHour(prev => (prev === bucket.hour ? null : prev)), onFocus: () => setActiveHour(bucket.hour), onBlur: () => setActiveHour(prev => (prev === bucket.hour ? null : prev)), onKeyDown: handleBarKeyDown, children: [bucket.requests > 0
                                                    ? _jsx("span", { className: barClass, style: { height: `${heightPct}%` }, "aria-hidden": "true" })
                                                    : _jsx("span", { className: styles['barZero'], "aria-hidden": "true" }), isActive && (_jsxs("div", { role: "tooltip", "data-align": align, className: `${styles['tooltip']} ${tooltipAlignClass(align)}`, children: [_jsx("div", { className: styles['tipRange'], children: range }), _jsxs("div", { className: styles['tipMeta'], children: [t('activity.hourly.tooltipRequests', { count: bucket.requests.toLocaleString() }), ' · ', t('activity.hourly.tooltipTokens', { tokens: formatTokens(bucket.tokens) })] }), bucket.peakRequests > 0 && (_jsx("div", { className: styles['tipPeak'], children: t('activity.hourly.tooltipPeak', { count: bucket.peakRequests.toLocaleString() }) }))] }))] }, bucket.hour));
                                    }) }), _jsx("div", { className: styles['ticks'], "aria-hidden": "true", children: HOUR_TICKS.map(tick => (_jsx("span", { children: tick }, tick))) })] }), _jsxs("div", { className: styles['habits'], children: [_jsxs("div", { className: styles['dayKindRow'], children: [_jsxs("div", { className: styles['splitTrack'], role: "img", "aria-label": t('activity.dayKind.aria'), children: [weekdayPct > 0 && (_jsx("span", { className: styles['splitWeekday'], style: { width: `${weekdayPct}%` } })), weekendPct > 0 && (_jsx("span", { className: styles['splitWeekend'], style: { width: `${weekendPct}%` } }))] }), _jsx("span", { className: styles['dayKindText'], children: t('activity.dayKind.summary', {
                                                weekday: String(weekdayPct),
                                                weekend: String(weekendPct),
                                            }) })] }), _jsxs("div", { className: styles['habitMetaRow'], children: [activity.topModel !== undefined && (_jsxs("span", { className: styles['modelWrap'], children: [_jsx("span", { className: styles['modelLabel'], children: t('activity.topModel.label') }), _jsx("span", { className: styles['modelName'], title: activity.topModel.model, children: activity.topModel.model }), _jsxs("span", { className: styles['modelShare'], children: ["(", Math.round(activity.topModel.share * 100), "%)"] })] })), _jsx("span", { className: styles['delegationText'], children: activity.delegation.subagentRequests === 0
                                                ? t('activity.delegation.mainOnly')
                                                : t('activity.delegation.subagentShare', {
                                                    pct: subagentPct === 0 ? '<1' : String(subagentPct),
                                                }) })] })] })] }))] }));
}
//# sourceMappingURL=ActivityInsightsCard.js.map