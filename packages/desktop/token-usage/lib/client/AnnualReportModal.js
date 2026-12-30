import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Fullscreen immersive Annual Report modal featuring a 4-card circular fanned
 * deck stage with pointer-drag, side-card click, and keyboard navigation,
 * real-time privacy redaction, and 2x Retina PNG share controls.
 *
 * @module token-usage/client/AnnualReportModal
 */
import { useCallback, useEffect, useMemo, useRef, useState, } from 'react';
import { createPortal } from 'react-dom';
import { applyAnnualReportPrivacy, } from "../wire.js";
import { copyAnnualPng, downloadAnnualPng, resolveAnnualShareTheme } from "./annual-share-svg.js";
import { currencyViewOf, formatCost, formatSpeed, formatTokens, formatTtft } from "./format.js";
import { useColorSchemeMirror } from "./use-color-scheme.js";
import { registerOverlayEscape } from "./use-floating-overlay.js";
import surfaceCss from './surface.module.css';
import css from './AnnualReportModal.module.css';
const DRAG_THRESHOLD_PX = 60;
const CLICK_JITTER_PX = 8;
const MODEL_BAR_COLORS = ['#4A65E8', '#8b5cf6', '#38bdf8', '#34d399', '#94a3b8'];
const BUCKET_COLORS = {
    input: '#4A65E8',
    output: '#8b5cf6',
    cacheRead: '#16a34a',
    cacheWrite: '#d97706',
};
const MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EXPORT_LAYOUTS = ['grid2x2', 'vertical', 'single'];
const LAYOUT_KEYS = {
    grid2x2: 'annual.export.layout.grid2x2',
    vertical: 'annual.export.layout.vertical',
    single: 'annual.export.layout.single',
};
const CARD_META = [
    { num: '01', titleKey: 'annual.card.01.title' },
    { num: '02', titleKey: 'annual.card.02.title' },
    { num: '03', titleKey: 'annual.card.03.title' },
    { num: '04', titleKey: 'annual.card.04.title' },
];
function pad2(value) {
    return String(Math.max(0, Math.floor(value))).padStart(2, '0');
}
function fmtPercent(fraction) {
    if (!Number.isFinite(fraction) || fraction <= 0)
        return '0%';
    const pct = Math.min(100, Math.max(0, fraction * 100));
    const fixed = pct.toFixed(1);
    return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}%`;
}
function fmtPercentPlain(fraction) {
    if (!Number.isFinite(fraction) || fraction <= 0)
        return '0';
    const pct = Math.min(100, Math.max(0, fraction * 100));
    const fixed = pct.toFixed(1);
    return fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed;
}
function fmtMoney(amount, view, hideCost) {
    if (hideCost) {
        return view.symbol === '$' ? '$***' : '￥***';
    }
    const safe = Number.isFinite(amount) && amount > 0 ? amount : 0;
    const raw = formatCost(safe, view);
    // Add thousands grouping to the integer part so spend matches comma-grouped request counts.
    return raw.replace(/(\d+)(?=\.\d+|\s*[￥$¥]|$)/u, (digits) => Number(digits).toLocaleString('en-US'));
}
function fmtTotalDuration(ms) {
    if (!Number.isFinite(ms) || ms <= 0)
        return '0s';
    if (ms >= 3_600_000)
        return `${(ms / 3_600_000).toFixed(1)}h`;
    if (ms >= 60_000)
        return `${Math.round(ms / 60_000)}m`;
    return `${(ms / 1000).toFixed(1)}s`;
}
function fmtSingleDuration(ms) {
    if (!Number.isFinite(ms) || ms <= 0)
        return '0s';
    if (ms >= 60_000)
        return `${(ms / 60_000).toFixed(1)}m`;
    return `${(ms / 1000).toFixed(1)}s`;
}
function fmtPeakDurationParts(ms, lang) {
    if (!Number.isFinite(ms) || ms <= 0) {
        return { num: '0', unit: lang === 'zh' ? '分钟' : 'mins' };
    }
    if (ms >= 3_600_000) {
        return { num: (ms / 3_600_000).toFixed(1), unit: lang === 'zh' ? '小时' : 'hrs' };
    }
    if (ms >= 60_000) {
        return { num: String(Math.round(ms / 60_000)), unit: lang === 'zh' ? '分钟' : 'mins' };
    }
    return { num: (ms / 1000).toFixed(1), unit: lang === 'zh' ? '秒' : 's' };
}
function fmtMonthLabel(month, lang, t) {
    const m = Math.max(1, Math.min(12, Math.round(month)));
    if (lang === 'zh') {
        return t('annual.metric.monthLabel', { month: String(m) });
    }
    return MONTH_EN[m - 1] ?? `M${m}`;
}
function fmtTitleBadge(title, t) {
    if (title.gettingStarted) {
        return t('annual.title.gettingStarted');
    }
    const rhythm = title.rhythmId !== undefined
        ? t(`annual.title.rhythm.${title.rhythmId}`)
        : '';
    const compute = title.computeId !== undefined
        ? t(`annual.title.compute.${title.computeId}`)
        : '';
    if (rhythm !== '' && compute !== '')
        return `${rhythm} · ${compute}`;
    return rhythm || compute || t('annual.title.gettingStarted');
}
function buildHeatmapYearCells(year, heatmap) {
    const byDay = new Map();
    for (const item of heatmap) {
        byDay.set(item.day, item);
    }
    const jan1 = new Date(Date.UTC(year, 0, 1));
    const leadingEmpty = jan1.getUTCDay();
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const totalDays = isLeap ? 366 : 365;
    const days = [];
    const monthFirstCol = new Map();
    for (let i = 0; i < totalDays; i += 1) {
        const dt = new Date(Date.UTC(year, 0, 1 + i));
        const month = dt.getUTCMonth() + 1;
        const col = Math.floor((leadingEmpty + i) / 7);
        if (!monthFirstCol.has(month)) {
            monthFirstCol.set(month, col);
        }
        const key = `${dt.getUTCFullYear()}-${pad2(month)}-${pad2(dt.getUTCDate())}`;
        const existing = byDay.get(key);
        days.push(existing ?? {
            day: key,
            tokens: 0,
            requests: 0,
            cost: 0,
            level: 0,
        });
    }
    const totalCols = Math.ceil((leadingEmpty + totalDays) / 7);
    const monthColumns = [];
    for (let m = 1; m <= 12; m += 1) {
        const col = monthFirstCol.get(m);
        if (col === undefined)
            continue;
        if (m === 12 && col >= 51)
            continue;
        monthColumns.push({ month: m, col });
    }
    return { leadingEmpty, totalCols, monthColumns, days };
}
function isInteractiveTarget(target) {
    if (!(target instanceof Element))
        return false;
    return target.closest('button, a, input, select, textarea, label, [role="button"], [data-interactive="true"]') !== null;
}
/**
 * Map a 4-card deck index to a symmetric circular offset around `activeIndex`:
 * `0` (center), `+1` (right neighbor), `-1` (left neighbor), `+2` (back card).
 */
function circularOffset(index, activeIndex) {
    const diff = (index - activeIndex + 4) % 4;
    if (diff === 3)
        return -1;
    return diff;
}
function fanCardStyle(offset, dragDx) {
    if (offset === 0) {
        const shiftX = dragDx * 0.72;
        const shiftY = Math.abs(dragDx) * 0.04;
        const rot = dragDx * 0.025;
        return {
            style: {
                transform: `translate3d(${shiftX.toFixed(1)}px, ${shiftY.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(1)`,
                opacity: 1,
                zIndex: 20,
                pointerEvents: 'auto',
            },
            side: 'center',
        };
    }
    if (offset === 1 || offset === -1) {
        const dir = offset;
        const shiftX = dragDx * 0.36;
        const rot = dir * 6.5 + dragDx * 0.012;
        return {
            style: {
                transform: `translate3d(calc(${dir * 62}% + ${shiftX.toFixed(1)}px), 24px, 0) rotate(${rot.toFixed(2)}deg) scale(0.87)`,
                opacity: 0.76,
                zIndex: 10,
                pointerEvents: 'auto',
            },
            side: 'side',
        };
    }
    return {
        style: {
            transform: `translate3d(0px, 46px, 0) scale(0.76)`,
            opacity: 0,
            zIndex: 1,
            pointerEvents: 'none',
        },
        side: 'hidden',
    };
}
// ---------------------------------------------------------------------------
// Thin-line SVG icons (zero emojis)
// ---------------------------------------------------------------------------
function DshGaugeIcon({ size = 28 }) {
    return (_jsxs("svg", { width: size, height: size, viewBox: "0 0 36 36", fill: "none", "aria-hidden": "true", style: { flex: 'none' }, children: [_jsx("circle", { cx: "18", cy: "18", r: "15", fill: "color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent)", stroke: "var(--dsw-alias-border-l2)", strokeWidth: "1.4" }), _jsx("path", { d: "M10 23.2A9.5 9.5 0 1 1 26 23.2", stroke: "currentColor", strokeOpacity: "0.24", strokeWidth: "2.2", strokeLinecap: "round" }), _jsx("path", { d: "M10 23.2A9.5 9.5 0 0 1 25 13", stroke: "light-dark(#10b981, #34d399)", strokeWidth: "2.2", strokeLinecap: "round" }), _jsx("path", { d: "M18 19.3L22.4 14.9", stroke: "currentColor", strokeWidth: "2.2", strokeLinecap: "round" }), _jsx("circle", { cx: "18", cy: "19.3", r: "1.9", fill: "currentColor" })] }));
}
function CloseIcon() {
    return (_jsx("svg", { width: "15", height: "15", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round", "aria-hidden": "true", children: _jsx("path", { d: "M4 4l8 8M12 4l-8 8" }) }));
}
function ChevronIcon({ dir }) {
    return (_jsx("svg", { width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: dir === 'left' ? _jsx("path", { d: "M9.8 3.5L5.3 8l4.5 4.5" }) : _jsx("path", { d: "M6.2 3.5L10.7 8l-4.5 4.5" }) }));
}
function ClockIcon() {
    return (_jsxs("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("circle", { cx: "8", cy: "8", r: "6" }), _jsx("path", { d: "M8 4.8V8l2.2 1.4" })] }));
}
function SpendIcon() {
    return (_jsxs("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("path", { d: "M2.5 11.5l3.5-3.5 2.5 2.5 5-6" }), _jsx("path", { d: "M10.5 4.5h3v3" })] }));
}
function MoonIcon() {
    return (_jsx("svg", { width: "12.5", height: "12.5", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.65", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: _jsx("path", { d: "M13 9.8A5.5 5.5 0 0 1 6.2 3a5.5 5.5 0 1 0 6.8 6.8z" }) }));
}
function PulseIcon() {
    return (_jsx("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: _jsx("path", { d: "M1.5 8.5h3l2-5 3 9 2-4h3" }) }));
}
function SwarmIcon() {
    return (_jsxs("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("circle", { cx: "8", cy: "3.5", r: "1.8" }), _jsx("circle", { cx: "3.5", cy: "11.5", r: "1.8" }), _jsx("circle", { cx: "12.5", cy: "11.5", r: "1.8" }), _jsx("path", { d: "M6.9 5L4.5 9.8M9.1 5l2.4 4.8M5.3 11.5h5.4" })] }));
}
function ShieldIcon() {
    return (_jsxs("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("path", { d: "M8 2l5.5 2.5v3.8c0 3.2-2.3 5.3-5.5 6.2-3.2-.9-5.5-3-5.5-6.2V4.5L8 2z" }), _jsx("path", { d: "M8 5.5v3.2" }), _jsx("circle", { cx: "8", cy: "10.9", r: "0.7", fill: "currentColor", stroke: "none" })] }));
}
function CopyIcon() {
    return (_jsxs("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("rect", { x: "5.5", y: "5.5", width: "8", height: "8", rx: "1.5" }), _jsx("path", { d: "M10.5 5.5V3.8A1.3 1.3 0 0 0 9.2 2.5H3.8A1.3 1.3 0 0 0 2.5 3.8v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7" })] }));
}
function DownloadIcon() {
    return (_jsx("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: _jsx("path", { d: "M8 2.5v7.5M5 7.5L8 10.5l3-3M2.5 12.8h11" }) }));
}
// ---------------------------------------------------------------------------
// Card components
// ---------------------------------------------------------------------------
function CardStepHeader({ step, title, period, }) {
    return (_jsxs("div", { className: css.cardHeader, children: [_jsxs("div", { className: css.cardHeaderLeft, children: [_jsx(DshGaugeIcon, { size: 28 }), _jsxs("div", { style: { minWidth: 0 }, children: [_jsx("div", { className: css.cardTitleText, children: title }), _jsx("div", { className: css.cardPeriod, children: period })] })] }), _jsxs("span", { className: css.stepPill, children: [step, " / 04"] })] }));
}
function Card01Overview({ payload, lang, view, t, }) {
    const { overview, spend, workflow, privacy } = payload;
    const period = `${payload.from} — ${payload.to}`;
    const titleBadge = fmtTitleBadge(payload.title, t);
    const costLabel = overview.isSubscriptionOnly
        ? t('annual.metric.referenceCost')
        : t('annual.metric.billedCost');
    const costValue = fmtMoney(overview.isSubscriptionOnly ? overview.referenceCost : overview.billedCost, view, privacy.hideCost);
    const { leadingEmpty, totalCols, monthColumns, days } = useMemo(() => buildHeatmapYearCells(payload.year, overview.heatmap), [payload.year, overview.heatmap]);
    const peakUsageDay = workflow.peakUsageDay?.day;
    const peakSpendDay = spend.peakSpendDay?.day;
    const heatLevelClasses = [css.heatLv0, css.heatLv1, css.heatLv2, css.heatLv3, css.heatLv4];
    const firstDay = overview.firstRecord?.day ?? '—';
    const firstModel = overview.firstRecord !== null
        ? overview.firstRecord.model
        : (lang === 'zh' ? '暂无记录' : 'No records');
    const busiestTitle = overview.busiestMonth !== null
        ? fmtMonthLabel(overview.busiestMonth.month, lang, t)
        : '—';
    const busiestSub = overview.busiestMonth !== null
        ? `${formatTokens(Math.round(overview.busiestMonth.tokens))} · ${t('annual.metric.requestsCount', {
            count: overview.busiestMonth.requests.toLocaleString('en-US'),
        })}`
        : '—';
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: css.cardHeader, children: [_jsxs("div", { className: css.cardHeaderLeft, children: [_jsx(DshGaugeIcon, { size: 30 }), _jsxs("div", { style: { minWidth: 0 }, children: [_jsxs("div", { className: css.cardTitleText, children: [t('annual.card.01.title'), " / ", _jsx("span", { className: `${css.cardTitleMono} ${css.cardTitleYear}`, children: payload.year })] }), _jsx("div", { className: css.cardPeriod, children: period })] })] }), _jsx("span", { className: css.personaPill, children: titleBadge })] }), _jsxs("div", { className: css.kpiGrid4, children: [_jsxs("div", { className: css.tile, children: [_jsx("div", { className: css.metricLabel, children: t('annual.metric.totalTokens') }), _jsx("div", { className: css.metricValue, children: formatTokens(Math.round(overview.totalTokens)) })] }), _jsxs("div", { className: css.tile, children: [_jsx("div", { className: css.metricLabel, children: t('annual.metric.requests') }), _jsx("div", { className: css.metricValue, children: overview.requests.toLocaleString('en-US') })] }), _jsxs("div", { className: css.tile, children: [_jsx("div", { className: css.metricLabel, children: costLabel }), _jsx("div", { className: `${css.metricValue} ${css.metricValueGold}`, "aria-label": privacy.hideCost ? t('annual.metric.costHidden') : undefined, children: costValue })] }), _jsxs("div", { className: css.tile, children: [_jsx("div", { className: css.metricLabel, children: t('annual.metric.activeDays') }), _jsx("div", { className: `${css.metricValue} ${css.metricValueGreen}`, children: t('annual.metric.daysUnit', { count: String(overview.activeDays) }) })] })] }), _jsxs("div", { className: `${css.tile} ${css.heatmapCard}`, children: [_jsxs("div", { className: css.heatmapHead, children: [_jsx("span", { children: t('annual.metric.heatmapTitle') }), _jsx("span", { className: css.heatmapStreak, children: t('annual.metric.longestStreak', { count: String(overview.longestStreak) }) })] }), _jsx("div", { className: css.heatmapMonths, style: { gridTemplateColumns: `repeat(${totalCols}, minmax(0, 1fr))` }, "aria-hidden": "true", children: monthColumns.map(({ month, col }) => (_jsx("span", { className: css.heatmapMonthLabel, style: { gridColumnStart: col + 1 }, children: lang === 'zh' ? `${month}月` : (MONTH_EN[month - 1] ?? '') }, month))) }), _jsxs("div", { className: css.heatmapGrid, role: "img", "aria-label": t('annual.metric.heatmapTitle'), children: [Array.from({ length: leadingEmpty }, (_, i) => (_jsx("span", { className: css.heatPad, "aria-hidden": "true" }, `pad-${i}`))), days.map(cell => {
                                const isUsage = peakUsageDay !== undefined && cell.day === peakUsageDay;
                                const isSpend = peakSpendDay !== undefined && cell.day === peakSpendDay;
                                const peakClass = isUsage && isSpend
                                    ? css.heatPeakBoth
                                    : isUsage
                                        ? css.heatPeakUsage
                                        : isSpend
                                            ? css.heatPeakSpend
                                            : '';
                                const levelClass = heatLevelClasses[cell.level] ?? css.heatLv0;
                                const tip = cell.requests > 0
                                    ? `${cell.day} · ${formatTokens(Math.round(cell.tokens))} tok (${t('annual.metric.requestsCount', { count: cell.requests.toLocaleString('en-US') })})`
                                    : `${cell.day} · 0 tok`;
                                return (_jsx("span", { className: `${css.heatCell} ${levelClass} ${peakClass}`, title: tip }, cell.day));
                            })] }), _jsxs("div", { className: css.heatmapLegend, children: [_jsxs("span", { className: css.legendPeakGroup, children: [_jsxs("span", { className: css.legendItem, children: [_jsx("span", { className: `${css.legendSwatch} ${css.heatLv4} ${css.heatPeakUsage}` }), _jsx("span", { children: t('annual.metric.heatmapLegendUsagePeak') })] }), _jsxs("span", { className: css.legendItem, children: [_jsx("span", { className: `${css.legendSwatch} ${css.heatLv4} ${css.heatPeakSpend}` }), _jsx("span", { children: t('annual.metric.heatmapLegendSpendPeak') })] })] }), _jsxs("span", { className: css.legendScaleGroup, children: [_jsx("span", { children: t('annual.metric.heatmapLegendLess') }), heatLevelClasses.map((lvClass, idx) => (_jsx("span", { className: `${css.legendSwatch} ${lvClass}` }, idx))), _jsx("span", { children: t('annual.metric.heatmapLegendMore') })] })] })] }), _jsxs("div", { className: css.grid2, children: [_jsxs("div", { className: css.tile, children: [_jsx("div", { className: css.metricLabel, children: t('annual.metric.firstRecord') }), _jsx("div", { className: css.metricValue, children: firstDay }), _jsx("div", { className: css.subLine, title: firstModel, children: firstModel })] }), _jsxs("div", { className: css.tile, children: [_jsx("div", { className: css.metricLabel, children: t('annual.metric.busiestMonth') }), _jsx("div", { className: css.metricValue, children: busiestTitle }), _jsx("div", { className: css.subLine, children: busiestSub })] })] })] }));
}
function Card02Habits({ payload, lang, t, }) {
    const { habits } = payload;
    const period = `${payload.from} — ${payload.to}`;
    const peakWindowVal = habits.peakWindow !== null
        ? `${pad2(habits.peakWindow.startHour)}:00–${pad2(habits.peakWindow.endHour)}:00`
        : '—';
    const peakWindowSub = habits.peakWindow !== null
        ? fmtPercent(habits.peakWindow.share)
        : '—';
    const weekdayVal = habits.busiestWeekday !== null
        ? t(`annual.weekday.${habits.busiestWeekday.weekday}`)
        : '—';
    const weekdaySub = t('annual.metric.weekdayShare', { pct: fmtPercentPlain(habits.weekdayShare) });
    const latestVal = habits.latestActive !== null
        ? `${pad2(habits.latestActive.hour)}:${pad2(habits.latestActive.minute)}`
        : '—';
    const latestSub = habits.latestActive !== null
        ? habits.latestActive.day.slice(5)
        : t('annual.metric.latestActiveNone');
    const rawModels = habits.topModels.slice(0, 4);
    const shownShare = rawModels.reduce((sum, item) => sum + Math.max(0, item.share), 0);
    const remainderShare = Math.max(0, 1 - shownShare);
    const remainderCount = Math.max(0, habits.totalModels - rawModels.length);
    const segments = rawModels.map((m, idx) => ({
        label: m.model,
        share: Math.max(0, m.share),
        color: MODEL_BAR_COLORS[idx] ?? '#94a3b8',
        tokens: m.tokens,
    }));
    if (remainderCount > 0 && remainderShare > 0.005) {
        segments.push({
            label: t('annual.metric.otherModels'),
            share: remainderShare,
            color: MODEL_BAR_COLORS[4],
        });
    }
    const totalShare = segments.reduce((sum, s) => sum + s.share, 0);
    return (_jsxs(_Fragment, { children: [_jsx(CardStepHeader, { step: "02", title: t('annual.card.02.title'), period: period }), habits.hasLatency ? (_jsxs("div", { className: css.boxBlue, children: [_jsxs("div", { className: css.heroTop, children: [_jsxs("span", { className: `${css.heroTag} ${css.metricValueBlue}`, children: [_jsx(ClockIcon, {}), _jsx("span", { children: t('annual.metric.peakDurationDay') })] }), _jsx("span", { className: css.heroDate, children: habits.peakDurationDay?.day ?? '—' })] }), habits.peakDurationDay !== null ? (() => {
                        const parts = fmtPeakDurationParts(habits.peakDurationDay.totalMs, lang);
                        const maxSingle = fmtSingleDuration(habits.peakDurationDay.maxSingleMs);
                        return (_jsxs("div", { className: css.heroBody, children: [_jsxs("div", { className: css.heroNumber, children: [parts.num, _jsx("span", { className: css.heroUnit, children: parts.unit })] }), _jsxs("div", { className: css.heroMetaRight, children: [t('annual.metric.maxSingleDuration', { duration: maxSingle }), " \u00B7", ' ', t('annual.metric.requestsCount', { count: habits.peakDurationDay.requests.toLocaleString('en-US') })] })] }));
                    })() : null, _jsxs("div", { className: css.latencyStatsRow, children: [_jsxs("div", { children: [_jsx("div", { className: css.microLabel, children: t('annual.metric.totalDuration') }), _jsx("div", { className: css.microVal, children: fmtTotalDuration(habits.totalLatencyMs) })] }), _jsxs("div", { children: [_jsx("div", { className: css.microLabel, children: t('annual.metric.avgSpeed') }), _jsx("div", { className: css.microVal, children: habits.avgOutputTokPerSec !== null ? `${formatSpeed(habits.avgOutputTokPerSec)} tok/s` : '—' })] }), _jsxs("div", { children: [_jsx("div", { className: css.microLabel, children: t('annual.metric.avgTtft') }), _jsx("div", { className: css.microVal, children: habits.avgTtftMs !== null ? formatTtft(habits.avgTtftMs) : '—' })] })] })] })) : null, _jsxs("div", { className: css.grid3, children: [_jsxs("div", { className: css.tile, children: [_jsx("div", { className: css.metricLabel, children: t('annual.metric.peakWindow') }), _jsx("div", { className: css.metricValue, children: peakWindowVal }), _jsx("div", { className: css.subLine, children: peakWindowSub })] }), _jsxs("div", { className: css.tile, children: [_jsx("div", { className: css.metricLabel, children: t('annual.metric.busiestWeekday') }), _jsx("div", { className: css.metricValue, children: weekdayVal }), _jsx("div", { className: css.subLine, children: weekdaySub })] }), _jsxs("div", { className: css.tile, children: [_jsx("div", { className: css.metricLabel, children: t('annual.metric.latestActive') }), _jsx("div", { className: css.metricValue, children: latestVal }), _jsx("div", { className: css.subLine, title: latestSub, children: latestSub })] })] }), _jsxs("div", { className: css.tile, children: [_jsxs("div", { className: css.barHead, children: [_jsx("span", { className: css.metricLabel, children: t('annual.metric.topModels') }), _jsx("span", { className: css.subLine, style: { marginTop: 0 }, children: t('annual.metric.totalModels', { count: String(habits.totalModels) }) })] }), _jsx("div", { className: css.modelRankList, children: segments.map((seg, idx) => {
                            const pctWidth = totalShare > 0 ? Math.max(2, (seg.share / totalShare) * 100) : 0;
                            return (_jsxs("div", { className: css.modelRankRow, title: seg.label, children: [_jsxs("div", { className: css.modelRankTop, children: [_jsxs("span", { className: css.legendNameWrap, children: [_jsx("span", { className: css.modelRankIndex, children: idx + 1 }), _jsx("span", { className: css.legendName, children: seg.label })] }), _jsxs("span", { className: css.legendPct, children: [fmtPercent(seg.share), seg.tokens !== undefined ? ` · ${formatTokens(Math.round(seg.tokens))}` : ''] })] }), _jsx("div", { className: css.modelRankBarTrack, children: _jsx("span", { className: css.modelRankBarFill, style: {
                                                width: `${pctWidth.toFixed(2)}%`,
                                                backgroundColor: seg.color,
                                            } }) })] }, `${seg.label}-${idx}`));
                        }) })] })] }));
}
function Card03Spend({ payload, lang, view, t, }) {
    const { spend, overview, privacy } = payload;
    const period = `${payload.from} — ${payload.to}`;
    const peak = spend.peakSpendDay;
    const peakTitle = spend.peakSpendIsReference
        ? t('annual.metric.peakReferenceDay')
        : t('annual.metric.peakSpendDay');
    const peakCostVal = peak !== null ? fmtMoney(peak.cost, view, privacy.hideCost) : '—';
    const peakMeta = peak !== null
        ? `${t('annual.metric.requestsCount', { count: peak.requests.toLocaleString('en-US') })} · ${peak.topModel}`
        : '—';
    let spendFootnote;
    if (overview.isSubscriptionOnly) {
        spendFootnote = `${t('annual.metric.billedCost')} ${fmtMoney(0, view, privacy.hideCost)} · ${t('annual.metric.referenceCost')} ${fmtMoney(overview.referenceCost, view, privacy.hideCost)}`;
    }
    else if (overview.referenceCost > 0) {
        spendFootnote = `${t('annual.metric.billedCost')} ${fmtMoney(overview.billedCost, view, privacy.hideCost)} · ${t('annual.metric.referenceCost')} ${fmtMoney(overview.referenceCost, view, privacy.hideCost)}`;
    }
    else {
        spendFootnote = `${t('annual.metric.billedCost')} ${fmtMoney(overview.billedCost, view, privacy.hideCost)}`;
    }
    const hasOffPeak = spend.hasPeakRules && spend.offPeakShare !== null;
    const offPeakVal = hasOffPeak ? fmtPercent(spend.offPeakShare ?? 0) : '—';
    const offPeakSub = hasOffPeak
        ? t('annual.metric.offPeakSaved', { amount: fmtMoney(spend.offPeakSavedCost, view, privacy.hideCost) })
        : t('annual.metric.offPeakNoRules');
    const b = spend.buckets;
    const totalBucket = Math.max(0, b.inputTokens + b.outputTokens + b.cacheReadTokens + b.cacheWriteTokens);
    const bucketRows = [
        { key: 'input', label: t('annual.metric.bucketInput'), tokens: b.inputTokens, color: BUCKET_COLORS.input },
        { key: 'output', label: t('annual.metric.bucketOutput'), tokens: b.outputTokens, color: BUCKET_COLORS.output },
        { key: 'cacheRead', label: t('annual.metric.bucketCacheRead'), tokens: b.cacheReadTokens, color: BUCKET_COLORS.cacheRead },
        { key: 'cacheWrite', label: t('annual.metric.bucketCacheWrite'), tokens: b.cacheWriteTokens, color: BUCKET_COLORS.cacheWrite },
    ];
    return (_jsxs(_Fragment, { children: [_jsx(CardStepHeader, { step: "03", title: t('annual.card.03.title'), period: period }), _jsxs("div", { className: css.boxAmber, children: [_jsxs("div", { className: css.heroTop, children: [_jsxs("span", { className: css.heroTag, children: [_jsx(SpendIcon, {}), _jsx("span", { children: peakTitle }), peak?.sameAsOtherPeak ? (_jsx("span", { className: `${css.dualPeakBadge} ${css.dualPeakAmber}`, children: t('annual.metric.sameDayPeak') })) : null] }), _jsx("span", { className: css.heroDate, children: peak?.day ?? '—' })] }), _jsxs("div", { className: css.heroBody, children: [_jsx("div", { className: `${css.heroNumber} ${css.metricValueGold}`, "aria-label": privacy.hideCost ? t('annual.metric.costHidden') : undefined, children: peakCostVal }), _jsx("div", { className: css.heroMetaRight, title: peakMeta, children: peakMeta })] }), _jsx("div", { className: css.heroFooter, children: spendFootnote })] }), _jsxs("div", { className: css.grid2, children: [_jsxs("div", { className: css.boxGreen, children: [_jsx("div", { className: css.metricLabel, children: t('annual.metric.cacheHitRate') }), _jsx("div", { className: `${css.metricValue} ${css.metricValueLg} ${css.metricValueGreen}`, children: fmtPercent(spend.cacheHitRate) }), _jsx("div", { className: css.subLine, children: t('annual.metric.cacheSaved', { amount: fmtMoney(spend.cacheSavedCost, view, privacy.hideCost) }) })] }), _jsxs("div", { className: css.boxBlue, children: [_jsxs("div", { className: `${css.metricLabel} ${css.metricLabelWithIcon}`, children: [_jsx(MoonIcon, {}), _jsx("span", { children: t('annual.metric.offPeakShare') })] }), _jsx("div", { className: `${css.metricValue} ${css.metricValueLg} ${hasOffPeak ? css.metricValueBlue : css.metricValueMuted}`, children: offPeakVal }), _jsx("div", { className: css.subLine, title: offPeakSub, children: hasOffPeak && spend.offPeakSavedCost <= 0 && overview.isSubscriptionOnly
                                    ? (lang === 'zh' ? '全订阅错峰' : 'Off-peak')
                                    : offPeakSub })] })] }), _jsxs("div", { className: css.tile, children: [_jsxs("div", { className: css.barHead, children: [_jsx("span", { className: css.metricLabel, children: t('annual.metric.tokenBuckets') }), _jsxs("span", { className: css.subLine, style: { marginTop: 0 }, children: [t('annual.metric.maxContext'), ' ', _jsx("strong", { style: { color: 'var(--dsw-alias-label-primary)' }, children: formatTokens(Math.round(spend.maxContextTokens)) })] })] }), _jsx("div", { className: css.barTrack, children: totalBucket > 0 ? bucketRows.map(row => (row.tokens > 0 ? (_jsx("span", { className: css.barSegment, style: {
                                width: `${((row.tokens / totalBucket) * 100).toFixed(2)}%`,
                                backgroundColor: row.color,
                            }, title: `${row.label} ${fmtPercent(row.tokens / totalBucket)}` }, row.key)) : null)) : null }), _jsx("div", { className: css.barLegend, children: bucketRows.map(row => {
                            const share = totalBucket > 0 ? fmtPercent(row.tokens / totalBucket) : '0%';
                            return (_jsxs("div", { className: css.legendRow, children: [_jsxs("span", { className: css.legendNameWrap, children: [_jsx("span", { className: css.legendDot, style: { backgroundColor: row.color } }), _jsx("span", { className: css.legendName, children: row.label })] }), _jsxs("span", { className: css.legendPct, children: [share, " \u00B7 ", formatTokens(Math.round(row.tokens))] })] }, row.key));
                        }) })] })] }));
}
function Card04Workflow({ payload, t, }) {
    const { workflow } = payload;
    const period = `${payload.from} — ${payload.to}`;
    const peakUsage = workflow.peakUsageDay;
    const swarm = workflow.peakSwarmSession;
    const peakUsageVal = peakUsage !== null ? formatTokens(Math.round(peakUsage.tokens)) : '—';
    const peakUsageRight = peakUsage !== null
        ? `${t('annual.metric.requestsCount', { count: peakUsage.requests.toLocaleString('en-US') })} · ${peakUsage.topModel}`
        : '—';
    const swarmProject = swarm !== null && swarm.project !== ''
        ? swarm.project
        : t('annual.metric.topProjectNone');
    const hasLimits = workflow.rateLimitTotal > 0 && workflow.peakRateLimitDay !== null;
    const topProj = workflow.topProject;
    const hasTopProj = topProj !== null && topProj.name !== '';
    return (_jsxs(_Fragment, { children: [_jsx(CardStepHeader, { step: "04", title: t('annual.card.04.title'), period: period }), _jsxs("div", { className: css.boxBlue, children: [_jsxs("div", { className: css.heroTop, children: [_jsxs("span", { className: `${css.heroTag} ${css.metricValueBlue}`, children: [_jsx(PulseIcon, {}), _jsx("span", { children: t('annual.metric.peakUsageDay') }), peakUsage?.sameAsOtherPeak ? (_jsx("span", { className: `${css.dualPeakBadge} ${css.dualPeakBlue}`, children: t('annual.metric.sameDayPeak') })) : null] }), _jsx("span", { className: css.heroDate, children: peakUsage?.day ?? '—' })] }), _jsxs("div", { className: css.heroBody, children: [_jsx("div", { className: css.heroNumber, children: peakUsageVal }), _jsx("div", { className: css.heroMetaRight, title: peakUsageRight, children: peakUsageRight })] })] }), _jsxs("div", { className: css.boxPurple, children: [_jsxs("div", { className: css.heroTop, children: [_jsxs("span", { className: `${css.heroTag} ${css.metricValuePurple}`, children: [_jsx(SwarmIcon, {}), _jsx("span", { children: t('annual.metric.peakSwarm') })] }), _jsx("span", { className: css.heroDate, children: swarm?.day ?? '—' })] }), swarm !== null ? (_jsxs("div", { className: css.heroBody, children: [_jsx("div", { className: `${css.heroNumber} ${css.heroNumberCompact} ${css.metricValuePurple}`, children: t('annual.metric.swarmSubagents', { count: String(swarm.subagentCount) }) }), _jsxs("div", { className: css.heroMetaRight, title: `${formatTokens(Math.round(swarm.tokens))} · ${swarmProject}`, children: [formatTokens(Math.round(swarm.tokens)), " \u00B7 ", swarmProject] })] })) : (_jsx("div", { className: css.heroFooter, children: t('annual.metric.swarmNone') })), _jsxs("div", { className: css.swarmMicroGrid, children: [_jsxs("div", { children: [_jsx("div", { className: css.microLabel, children: t('annual.metric.subagents') }), _jsxs("div", { className: css.microVal, children: [workflow.subagentRequests.toLocaleString('en-US'), " (", fmtPercent(workflow.subagentShare), ")"] })] }), _jsxs("div", { children: [_jsx("div", { className: css.microLabel, children: t('annual.metric.compactions') }), _jsx("div", { className: css.microVal, children: workflow.compactionCount.toLocaleString('en-US') })] }), _jsxs("div", { children: [_jsx("div", { className: css.microLabel, children: t('annual.metric.webSearches') }), _jsx("div", { className: css.microVal, children: workflow.webSearchCount.toLocaleString('en-US') })] })] })] }), _jsxs("div", { className: css.grid2, children: [_jsxs("div", { className: hasLimits ? css.boxRose : css.boxGreen, children: [_jsxs("div", { className: `${css.heroTag} ${css.heroTagSmall} ${hasLimits ? css.metricValueRose : css.metricValueGreen}`, children: [_jsx(ShieldIcon, {}), _jsx("span", { children: t('annual.metric.peakRateLimit') })] }), hasLimits ? (_jsxs(_Fragment, { children: [_jsx("div", { className: `${css.metricValue} ${css.metricValueRose} ${css.metricValueSpaced}`, children: workflow.peakRateLimitDay.count.toLocaleString('en-US') }), _jsxs("div", { className: css.subLine, children: [workflow.peakRateLimitDay.day, " \u00B7", ' ', t('annual.metric.rateLimitTotal', {
                                                total: String(workflow.rateLimitTotal),
                                            })] })] })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: `${css.metricValue} ${css.metricValueGreen} ${css.metricValueSpaced}`, children: "0" }), _jsx("div", { className: `${css.subLine} ${css.metricValueGreen}`, children: t('annual.metric.rateLimitZero') })] }))] }), _jsxs("div", { className: css.tile, children: [_jsx("div", { className: css.metricLabel, children: t('annual.metric.topProject') }), hasTopProj ? (_jsxs(_Fragment, { children: [_jsx("div", { className: css.metricValue, title: topProj.name, children: topProj.name }), _jsxs("div", { className: css.subLine, children: [formatTokens(Math.round(topProj.tokens)), " \u00B7", ' ', t('annual.metric.topProjectShare', {
                                                pct: fmtPercentPlain(topProj.share),
                                                count: String(workflow.totalProjects),
                                            })] })] })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: css.metricValue, children: "\u2014" }), _jsx("div", { className: css.subLine, children: t('annual.metric.topProjectNone') })] }))] })] })] }));
}
// ---------------------------------------------------------------------------
// Main modal component
// ---------------------------------------------------------------------------
export function AnnualReportModal({ year, payload, loading, refreshing = false, includeExcluded = false, onToggleIncludeExcluded, error, onRetry, onClose, onNotice, onError, t, }) {
    const lang = t('export.lang') === 'en' ? 'en' : 'zh';
    const backdropRef = useRef(null);
    const modalRef = useRef(null);
    const backdropPressRef = useRef(false);
    const [activeIndex, setActiveIndex] = useState(0);
    const [layout, setLayout] = useState('grid2x2');
    const [privacy, setPrivacy] = useState(() => ({
        anonProject: payload?.privacy.anonProject ?? false,
        hideCost: payload?.privacy.hideCost ?? false,
    }));
    const [exporting, setExporting] = useState(null);
    const [statusBanner, setStatusBanner] = useState(null);
    const [dragDx, setDragDx] = useState(0);
    const [dragging, setDragging] = useState(false);
    const dragStateRef = useRef({
        active: false,
        pointerId: null,
        startX: 0,
        moved: false,
    });
    useColorSchemeMirror(backdropRef);
    // Synchronize privacy defaults once when payload first resolves if user hasn't toggled yet.
    const privacyTouchedRef = useRef(false);
    useEffect(() => {
        if (payload !== null && !privacyTouchedRef.current) {
            setPrivacy({
                anonProject: payload.privacy.anonProject,
                hideCost: payload.privacy.hideCost,
            });
        }
    }, [payload]);
    const effectivePayload = useMemo(() => (payload !== null ? applyAnnualReportPrivacy(payload, privacy) : null), [payload, privacy]);
    const showBanner = useCallback((kind, text) => {
        setStatusBanner({ kind, text });
        if (kind === 'notice') {
            onNotice?.(text);
        }
        else {
            onError?.(text);
        }
    }, [onNotice, onError]);
    useEffect(() => {
        if (statusBanner === null)
            return;
        const timer = window.setTimeout(() => setStatusBanner(null), 3200);
        return () => window.clearTimeout(timer);
    }, [statusBanner]);
    // Lock background document scrolling & restore focus on unmount.
    useEffect(() => {
        if (typeof document === 'undefined')
            return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        modalRef.current?.focus({ preventScroll: true });
        return () => {
            document.body.style.overflow = prevOverflow;
            if (opener?.isConnected)
                opener.focus();
        };
    }, []);
    // LIFO Escape stack registration.
    useEffect(() => {
        return registerOverlayEscape({
            panelRef: modalRef,
            onEscape: onClose,
        });
    }, [onClose]);
    // Keyboard ArrowLeft / ArrowRight navigation.
    useEffect(() => {
        if (typeof window === 'undefined')
            return;
        const onKeyDown = (event) => {
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey)
                return;
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
                return;
            const target = event.target;
            if (target instanceof HTMLElement) {
                const tag = target.tagName;
                if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
                    return;
                }
                const activeDialog = target.closest('dialog[open]');
                if (activeDialog !== null && (modalRef.current === null || !activeDialog.contains(modalRef.current))) {
                    return;
                }
            }
            if (effectivePayload === null || !effectivePayload.hasData)
                return;
            event.preventDefault();
            if (event.key === 'ArrowLeft') {
                setActiveIndex(prev => ((prev + 3) % 4));
            }
            else {
                setActiveIndex(prev => ((prev + 1) % 4));
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [effectivePayload]);
    const handlePointerDown = (event) => {
        if (event.button !== 0 || effectivePayload === null || !effectivePayload.hasData)
            return;
        if (isInteractiveTarget(event.target))
            return;
        dragStateRef.current = {
            active: true,
            pointerId: event.pointerId,
            startX: event.clientX,
            moved: false,
        };
        setDragDx(0);
    };
    const handlePointerMove = (event) => {
        const state = dragStateRef.current;
        if (!state.active || state.pointerId !== event.pointerId)
            return;
        const dx = event.clientX - state.startX;
        if (!state.moved && Math.abs(dx) > CLICK_JITTER_PX) {
            state.moved = true;
            setDragging(true);
            try {
                event.currentTarget.setPointerCapture(event.pointerId);
            }
            catch {
                // Ignore if pointer capture is unsupported on synthetic events.
            }
        }
        if (state.moved) {
            setDragDx(dx);
        }
    };
    const finishDrag = (event) => {
        const state = dragStateRef.current;
        if (!state.active || state.pointerId !== event.pointerId)
            return;
        const dx = event.clientX - state.startX;
        state.active = false;
        state.pointerId = null;
        setDragging(false);
        setDragDx(0);
        if (dx < -DRAG_THRESHOLD_PX) {
            setActiveIndex(prev => ((prev + 1) % 4));
        }
        else if (dx > DRAG_THRESHOLD_PX) {
            setActiveIndex(prev => ((prev + 3) % 4));
        }
        try {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
            }
        }
        catch {
            // Ignore release errors.
        }
    };
    const handleCardClick = (index) => {
        if (dragStateRef.current.moved) {
            dragStateRef.current.moved = false;
            return;
        }
        if (index !== activeIndex) {
            setActiveIndex(index);
        }
    };
    const handleCopyPng = async () => {
        if (effectivePayload === null || exporting !== null)
            return;
        setExporting('copy');
        try {
            const theme = resolveAnnualShareTheme(backdropRef.current);
            const outcome = await copyAnnualPng(effectivePayload, {
                layout,
                cardIndex: activeIndex,
                lang,
                theme,
            });
            showBanner('notice', outcome === 'copied'
                ? t('annual.export.copied')
                : t('annual.export.downloadedFallback'));
        }
        catch {
            showBanner('error', t('annual.export.failed'));
        }
        finally {
            setExporting(null);
        }
    };
    const handleDownloadPng = async () => {
        if (effectivePayload === null || exporting !== null)
            return;
        setExporting('png');
        try {
            const theme = resolveAnnualShareTheme(backdropRef.current);
            await downloadAnnualPng(effectivePayload, {
                layout,
                cardIndex: activeIndex,
                lang,
                theme,
            });
            showBanner('notice', t('annual.export.downloadedPng'));
        }
        catch {
            showBanner('error', t('annual.export.failed'));
        }
        finally {
            setExporting(null);
        }
    };
    const togglePrivacy = (key, checked) => {
        privacyTouchedRef.current = true;
        setPrivacy(prev => ({ ...prev, [key]: checked }));
    };
    const view = effectivePayload !== null ? currencyViewOf(effectivePayload) : null;
    const cards = effectivePayload !== null && view !== null && effectivePayload.hasData
        ? [
            _jsx(Card01Overview, { payload: effectivePayload, lang: lang, view: view, t: t }, "01"),
            _jsx(Card02Habits, { payload: effectivePayload, lang: lang, t: t }, "02"),
            _jsx(Card03Spend, { payload: effectivePayload, lang: lang, view: view, t: t }, "03"),
            _jsx(Card04Workflow, { payload: effectivePayload, t: t }, "04"),
        ]
        : [];
    const activeCardNum = CARD_META[activeIndex]?.num ?? '01';
    const modalContent = (_jsx("div", { ref: backdropRef, className: css.backdrop, "data-card": activeCardNum, onMouseDown: event => {
            backdropPressRef.current = event.target === backdropRef.current;
        }, onClick: event => {
            if (backdropPressRef.current && event.target === backdropRef.current) {
                onClose();
            }
        }, children: _jsxs("div", { ref: modalRef, className: css.modalShell, role: "dialog", "aria-modal": "true", "aria-label": t('annual.modal.title', { year: String(year) }), tabIndex: -1, children: [_jsxs("header", { className: css.topBar, children: [_jsxs("div", { className: css.brandGroup, children: [_jsx(DshGaugeIcon, { size: 26 }), _jsx("h2", { className: css.topTitle, children: t('annual.modal.title', { year: String(year) }) }), effectivePayload?.isYtd ? (_jsx("span", { className: css.ytdBadge, children: t('annual.modal.ytdBadge', { to: effectivePayload.to }) })) : null] }), _jsxs("div", { className: css.topRight, children: [statusBanner !== null ? (_jsx("span", { className: statusBanner.kind === 'error'
                                        ? `${css.statusToast} ${css.statusToastError}`
                                        : css.statusToast, role: "status", children: statusBanner.text })) : null, _jsx("button", { type: "button", className: css.closeBtn, "aria-label": t('annual.modal.close'), title: t('annual.modal.close'), onClick: onClose, children: _jsx(CloseIcon, {}) })] })] }), _jsx("main", { className: css.stageArea, children: loading && payload === null ? (_jsxs("div", { className: `${surfaceCss.surface} ${css.stateCard}`, role: "status", children: [_jsx("span", { className: css.spinner, "aria-hidden": "true" }), _jsx("div", { className: css.stateTitle, children: t('annual.modal.loading') })] })) : error !== null && payload === null ? (_jsxs("div", { className: `${surfaceCss.surface} ${css.stateCard}`, role: "alert", children: [_jsx("div", { className: css.stateTitle, children: t('annual.modal.loadFailed') }), error !== '' ? _jsx("div", { className: css.stateSub, children: error }) : null, _jsx("button", { type: "button", className: css.retryBtn, onClick: onRetry, children: t('annual.modal.retry') })] })) : effectivePayload !== null && !effectivePayload.hasData ? (_jsxs("div", { className: `${surfaceCss.surface} ${css.stateCard}`, role: "status", children: [_jsx(DshGaugeIcon, { size: 34 }), _jsx("div", { className: css.stateTitle, children: t('annual.modal.empty', { year: String(year) }) })] })) : effectivePayload !== null && effectivePayload.hasData ? (_jsx("div", { className: dragging ? `${css.fanStage} ${css.fanStageDragging}` : css.fanStage, onPointerDown: handlePointerDown, onPointerMove: handlePointerMove, onPointerUp: finishDrag, onPointerCancel: finishDrag, children: cards.map((cardContent, idx) => {
                            const index = idx;
                            const offset = circularOffset(index, activeIndex);
                            const { style, side } = fanCardStyle(offset, dragging ? dragDx : 0);
                            const cardNum = CARD_META[index]?.num ?? '01';
                            return (_jsx("article", { className: dragging ? `${css.fanCard} ${css.fanCardDragging}` : css.fanCard, style: style, "data-side": side, "data-distance": Math.abs(offset), "aria-hidden": side === 'hidden' || undefined, onClick: () => handleCardClick(index), children: _jsx("div", { className: `${surfaceCss.surface} ${css.fanCardInner}`, "data-accent": cardNum, children: cardContent }) }, cardNum));
                        }) })) : null }), effectivePayload !== null && effectivePayload.hasData ? (_jsxs("footer", { className: css.bottomBar, children: [_jsxs("div", { className: css.navRow, children: [_jsx("button", { type: "button", className: css.navArrowBtn, "aria-label": t('annual.modal.prev'), title: t('annual.modal.prev'), onClick: () => setActiveIndex(prev => ((prev + 3) % 4)), children: _jsx(ChevronIcon, { dir: "left" }) }), _jsx("div", { className: css.deckPills, role: "tablist", "aria-label": t('annual.modal.title', { year: String(year) }), children: CARD_META.map((meta, idx) => {
                                        const index = idx;
                                        const active = index === activeIndex;
                                        return (_jsxs("button", { type: "button", role: "tab", "aria-selected": active, className: active ? `${css.deckPill} ${css.deckPillActive}` : css.deckPill, onClick: () => setActiveIndex(index), children: [_jsx("span", { className: css.deckPillNum, children: meta.num }), _jsx("span", { className: css.deckPillText, children: t(meta.titleKey) })] }, meta.num));
                                    }) }), _jsx("button", { type: "button", className: css.navArrowBtn, "aria-label": t('annual.modal.next'), title: t('annual.modal.next'), onClick: () => setActiveIndex(prev => ((prev + 1) % 4)), children: _jsx(ChevronIcon, { dir: "right" }) })] }), _jsxs("div", { className: css.toolsRow, children: [_jsxs("div", { className: css.privacyGroup, children: [_jsxs("label", { className: css.checkChip, children: [_jsx("input", { type: "checkbox", checked: privacy.anonProject, onChange: event => togglePrivacy('anonProject', event.target.checked) }), _jsx("span", { className: css.checkBox, "aria-hidden": "true" }), _jsx("span", { children: t('annual.privacy.anonProject') })] }), _jsxs("label", { className: css.checkChip, children: [_jsx("input", { type: "checkbox", checked: privacy.hideCost, onChange: event => togglePrivacy('hideCost', event.target.checked) }), _jsx("span", { className: css.checkBox, "aria-hidden": "true" }), _jsx("span", { children: t('annual.privacy.hideCost') })] }), onToggleIncludeExcluded !== undefined ? (_jsxs("label", { className: css.checkChip, title: t('annual.privacy.includeExcludedTooltip'), children: [_jsx("input", { type: "checkbox", checked: includeExcluded, disabled: refreshing, onChange: event => onToggleIncludeExcluded(event.target.checked) }), _jsx("span", { className: css.checkBox, "aria-hidden": "true" }), _jsx("span", { children: t('annual.privacy.includeExcluded') })] })) : null] }), _jsxs("div", { className: css.exportGroup, children: [_jsx("div", { className: css.layoutSegment, role: "radiogroup", "aria-label": t('annual.export.label'), children: EXPORT_LAYOUTS.map(option => {
                                                const active = layout === option;
                                                return (_jsx("button", { type: "button", role: "radio", "aria-checked": active, className: active ? `${css.layoutBtn} ${css.layoutBtnActive}` : css.layoutBtn, onClick: () => setLayout(option), children: t(LAYOUT_KEYS[option]) }, option));
                                            }) }), _jsxs("div", { className: css.actionBtns, children: [_jsxs("button", { type: "button", className: css.actionBtnPrimary, disabled: exporting !== null, onClick: () => { void handleCopyPng(); }, children: [_jsx(CopyIcon, {}), _jsx("span", { children: exporting === 'copy' ? t('annual.export.working') : t('annual.export.copyPng') })] }), _jsxs("button", { type: "button", className: css.actionBtn, disabled: exporting !== null, onClick: () => { void handleDownloadPng(); }, children: [_jsx(DownloadIcon, {}), _jsx("span", { children: exporting === 'png' ? t('annual.export.working') : t('annual.export.downloadPng') })] })] })] })] })] })) : null] }) }));
    if (typeof document !== 'undefined') {
        return createPortal(modalContent, document.body);
    }
    return modalContent;
}
//# sourceMappingURL=AnnualReportModal.js.map