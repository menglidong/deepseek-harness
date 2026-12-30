import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Resident left-sidebar mini summary card (browser half): registered into
 * `sidebar.footer.action` while `sidebarSummaryEnabled` is on. Renders a
 * restrained two-row summary when the sidebar is expanded (`wide === true`)
 * and degrades cleanly to a 36×36 status-ring icon on the 56px collapsed rail
 * (`wide === false`). Clicking opens the Token Usage main panel; hovering
 * reuses the shared `HoverHint` to show today's cache hit rate, next peak
 * transition countdown, budget progress, and top providers.
 *
 * @module token-usage/client/SidebarSummaryCard
 */
import { useSyncExternalStore } from 'react';
import { IconGaugeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { formatUtcOffset, localDayKey, localWeekday, peakScheduleStatus, SLOT_TZ_OFFSET_HOURS, slotTzOffsetHours, } from "../wire.js";
import { formatPeakCountdown } from "./CostPill.js";
import { totalTokens } from "./day.js";
import { costCardDisplay } from "./ExcludedCostText.js";
import { currencyViewOf, formatBudgetPair, formatCost, formatTokens, hitRateDisplay, localizedProviderLabel, } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import { costsAvailable } from "./PricingStatus.js";
import css from './SidebarSummaryCard.module.css';
const WEEKDAY_KEYS = [
    'pricing.weekday.1',
    'pricing.weekday.2',
    'pricing.weekday.3',
    'pricing.weekday.4',
    'pricing.weekday.5',
    'pricing.weekday.6',
    'pricing.weekday.7',
];
function formatSlotMinute(minute) {
    const h = Math.floor(minute / 60);
    const m = minute % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
function formatTransitionClock(transition, nowMs, t, tzOffsetHours) {
    const clock = formatSlotMinute(transition.minuteOfDay);
    const tzSuffix = tzOffsetHours !== SLOT_TZ_OFFSET_HOURS ? ` (${formatUtcOffset(tzOffsetHours)})` : '';
    if (transition.deltaMs >= 6 * 86_400_000) {
        const md = localDayKey(Math.floor(transition.atMs / 1000), tzOffsetHours).slice(5);
        return `${md} ${clock}${tzSuffix}`;
    }
    const todayWeekday = localWeekday(Math.floor(nowMs / 1000), tzOffsetHours);
    if (transition.weekday !== todayWeekday || transition.deltaMs >= 20 * 3_600_000) {
        const dayKey = WEEKDAY_KEYS[transition.weekday - 1];
        if (dayKey !== undefined)
            return `${t(dayKey)} ${clock}${tzSuffix}`;
    }
    return `${clock}${tzSuffix}`;
}
function formatPeakNextText(next, nowMs, tzOffsetHours, t) {
    const time = formatTransitionClock(next, nowMs, t, tzOffsetHours);
    const transHead = next.toPeak ? t('panel.peak.toPeak', { time }) : t('panel.peak.toOffPeak', { time });
    if (next.deltaMs < 24 * 3_600_000) {
        return `${transHead} · ${t('panel.peak.remaining', { duration: formatPeakCountdown(next.deltaMs) })}`;
    }
    return transHead;
}
function formatSharePct(part, whole) {
    if (whole <= 0 || part <= 0)
        return '0%';
    const pct = (part / whole) * 100;
    if (pct < 1)
        return `${pct.toFixed(1)}%`;
    return `${Math.round(pct)}%`;
}
function resolveBudgetAlertLevel(data, selectedProvider) {
    const budget = data?.budget;
    if (budget === undefined)
        return null;
    const providerItem = selectedProvider !== undefined
        ? budget.providers?.find(item => item.provider === selectedProvider)
        : undefined;
    if (budget.overall === 'exceeded' || providerItem?.overall === 'exceeded')
        return 'exceeded';
    if (budget.overall === 'warn' || providerItem?.overall === 'warn')
        return 'warn';
    return budget.overall;
}
/**
 * Resolve the single visual status slot using strict urgency precedence:
 * `budget exceeded > budget warn > peak > off-peak > none`.
 */
export function resolveSidebarSummarySignal(data, peakStatus, selectedProvider, t) {
    const budgetLevel = resolveBudgetAlertLevel(data, selectedProvider);
    if (budgetLevel === 'exceeded') {
        return { tone: 'exceeded', shortLabel: t('sidebarSummary.status.exceeded'), hintTone: 'error' };
    }
    if (budgetLevel === 'warn') {
        return { tone: 'warn', shortLabel: t('sidebarSummary.status.warn'), hintTone: 'amber' };
    }
    if (peakStatus !== undefined) {
        return peakStatus.isPeak
            ? { tone: 'peak', shortLabel: t('sidebarSummary.status.peak'), hintTone: 'amber' }
            : { tone: 'offpeak', shortLabel: t('sidebarSummary.status.offPeak'), hintTone: 'neutral' };
    }
    return { tone: 'none', shortLabel: '', hintTone: 'neutral' };
}
function toneClassOf(tone) {
    switch (tone) {
        case 'exceeded': return css.toneExceeded;
        case 'warn': return css.toneWarn;
        case 'peak': return css.tonePeak;
        case 'offpeak': return css.toneOffPeak;
        case 'none': return css.toneNone;
    }
}
const NOOP_SUBSCRIBE = () => () => { };
/**
 * Render the dual-state resident left-sidebar mini summary card.
 */
export function SidebarSummaryCard({ wide, controller, openPanel, isPanelActive, subscribePanelActive, t, }) {
    const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
    const active = useSyncExternalStore(subscribePanelActive ?? NOOP_SUBSCRIBE, isPanelActive ?? (() => false), () => false);
    const data = snap.data;
    const nowMs = snap.clockMs;
    const peakSchedule = data?.peakSchedule;
    const peakTz = peakSchedule !== undefined
        ? (peakSchedule.tzOffsetHours ?? slotTzOffsetHours(peakSchedule.slots[0], SLOT_TZ_OFFSET_HOURS))
        : SLOT_TZ_OFFSET_HOURS;
    const peakStatus = data !== null && peakSchedule !== undefined && costsAvailable(data.costState)
        ? peakScheduleStatus(peakSchedule, nowMs)
        : undefined;
    const signal = resolveSidebarSummarySignal(data, peakStatus, snap.selectedProvider, t);
    const toneClass = toneClassOf(signal.tone);
    const view = currencyViewOf(data ?? { currency: 'CNY', usdExchangeRate: 1 });
    const costDisplay = data !== null
        ? costCardDisplay({
            totalCost: data.totalCost,
            excludedCost: data.excludedCost,
            excludedProviderCount: data.excludedProviderCount,
            costState: data.costState,
            view,
        })
        : { value: '—', valueMuted: true };
    // 按钮内与 aria-label 仅用纯文本：costDisplay.value 可能是 HoverHint/Fragment，
    // 插值会变成 [object Object]，且 <button> 内不应嵌套可聚焦的 HoverHint。
    const costPlainText = data !== null && costsAvailable(data.costState)
        ? formatCost(data.totalCost, view)
        : '—';
    const tokensCount = data !== null ? totalTokens(data.total) : 0;
    const tokensText = data !== null ? formatTokens(tokensCount) : '—';
    const dailyBudget = data?.budget?.periods.find(item => item.period === 'daily');
    const monthlyBudget = data?.budget?.periods.find(item => item.period === 'monthly');
    const showDailyBar = dailyBudget !== undefined && dailyBudget.ratio !== null;
    const dailyPct = dailyBudget !== undefined && dailyBudget.ratio !== null
        ? Math.round(dailyBudget.ratio * 100)
        : null;
    const dailyBarWidth = dailyBudget !== undefined && dailyBudget.ratio !== null
        ? (dailyBudget.ratio > 0 ? Math.max(2, Math.min(100, dailyBudget.ratio * 100)) : 0)
        : 0;
    const dailyBarHasFill = dailyBudget !== undefined && dailyBudget.ratio !== null && dailyBudget.ratio > 0;
    const barToneClass = dailyBudget?.level === 'exceeded'
        ? css.toneExceeded
        : dailyBudget?.level === 'warn'
            ? css.toneWarn
            : css.toneOffPeak;
    const activeBudget = dailyBudget ?? monthlyBudget;
    const activeBudgetLabel = dailyBudget !== undefined
        ? t('sidebarSummary.popover.dailyBudget')
        : t('sidebarSummary.popover.monthlyBudget');
    const activeBudgetToneClass = activeBudget?.level === 'exceeded'
        ? css.toneExceeded
        : activeBudget?.level === 'warn'
            ? css.toneWarn
            : css.toneOffPeak;
    const hitRate = data !== null && data.total.requests > 0 ? hitRateDisplay(data.total) : null;
    const hitRateRatio = data !== null && (data.total.inputTokens + data.total.cacheReadTokens) > 0
        ? data.total.cacheReadTokens / (data.total.inputTokens + data.total.cacheReadTokens)
        : 0;
    const hitRateText = hitRate !== null ? hitRate.text : '—';
    // Token composition breakdown (cache = cacheRead + cacheWrite, input, output).
    const cacheTokens = data !== null ? data.total.cacheReadTokens + data.total.cacheWriteTokens : 0;
    const inputTokens = data !== null ? data.total.inputTokens : 0;
    const outputTokens = data !== null ? data.total.outputTokens : 0;
    const compositionTotal = cacheTokens + inputTokens + outputTokens;
    const topProvider = data !== null && data.topProviders.length > 0 ? data.topProviders[0] : undefined;
    const topProviderLabel = topProvider !== undefined
        ? localizedProviderLabel(topProvider.provider, topProvider.displayName, t)
        : undefined;
    const topProviderUseCost = topProvider !== undefined
        && topProvider.excluded !== true
        && data !== null
        && costsAvailable(data.costState);
    const topProviderMetric = topProvider !== undefined
        ? (topProviderUseCost ? formatCost(topProvider.cost, view) : formatTokens(topProvider.tokens))
        : undefined;
    const topProviderShare = topProvider !== undefined && data !== null
        ? (data.totalProviderCount <= 1
            ? 100
            : topProviderUseCost && data.totalCost > 0
                ? Math.max(4, Math.min(100, (topProvider.cost / data.totalCost) * 100))
                : tokensCount > 0
                    ? Math.max(4, Math.min(100, (topProvider.tokens / tokensCount) * 100))
                    : 100)
        : 0;
    const popoverContent = data === null
        ? (_jsxs("div", { className: css.popoverFallback, children: [_jsx("div", { className: css.popoverTitle, children: t('sidebarSummary.popover.fallbackTitle') }), _jsx("div", { className: css.popoverFallbackSub, children: t('sidebarSummary.popover.clickAction') })] }))
        : (_jsxs("div", { className: css.popoverCard, "data-sidebar-summary-popover": true, "data-popover-mode": wide ? 'wide' : 'rail', children: [_jsxs("div", { className: css.popoverHeader, children: [_jsxs("div", { className: css.popoverTitleGroup, children: [_jsx("span", { className: css.popoverTitle, children: t('sidebarSummary.popover.title') }), _jsx("span", { className: css.popoverReqs, children: t('sidebarSummary.popover.requests', { count: String(data.total.requests) }) })] }), peakStatus !== undefined && (_jsxs("span", { className: css.popoverPeakBadge, "data-peak": peakStatus.isPeak ? 'peak' : 'offpeak', children: [_jsx("span", { className: css.popoverPeakDot, "aria-hidden": "true" }), _jsxs("span", { children: [t(peakStatus.isPeak ? 'sidebarSummary.popover.peakBadge' : 'sidebarSummary.popover.offPeakBadge'), peakStatus.isPeak && peakStatus.multiplier !== undefined ? ` ×${peakStatus.multiplier}` : ''] })] }))] }), _jsxs("div", { className: css.popoverKpiGrid, children: [_jsxs("div", { className: css.popoverKpiBox, children: [_jsx("span", { className: css.popoverKpiLabel, children: t('sidebarSummary.popover.cost') }), _jsx("span", { className: costDisplay.valueMuted ? `${css.popoverKpiValue} ${css.costMuted}` : css.popoverKpiValue, children: costDisplay.value })] }), _jsxs("div", { className: css.popoverKpiBox, children: [_jsx("span", { className: css.popoverKpiLabel, children: t('sidebarSummary.popover.tokens') }), _jsx("span", { className: css.popoverKpiValue, children: tokensText })] }), _jsxs("div", { className: css.popoverKpiBox, children: [_jsx("span", { className: css.popoverKpiLabel, children: t('sidebarSummary.popover.hitRate') }), _jsx("span", { className: css.popoverKpiValue, "data-hit-high": hitRate !== null && hitRateRatio >= 0.7 ? 'true' : undefined, children: hitRateText })] })] }), compositionTotal > 0 && (_jsxs("div", { className: css.popoverComposition, "data-sidebar-summary-composition": true, children: [_jsxs("div", { className: css.compositionTrack, "aria-hidden": "true", children: [cacheTokens > 0 && (_jsx("span", { className: `${css.compositionSeg} ${css.compositionCache}`, style: { width: `${String((cacheTokens / compositionTotal) * 100)}%` } })), inputTokens > 0 && (_jsx("span", { className: `${css.compositionSeg} ${css.compositionInput}`, style: { width: `${String((inputTokens / compositionTotal) * 100)}%` } })), outputTokens > 0 && (_jsx("span", { className: `${css.compositionSeg} ${css.compositionOutput}`, style: { width: `${String((outputTokens / compositionTotal) * 100)}%` } }))] }), _jsxs("div", { className: css.compositionLegend, children: [_jsxs("span", { className: css.compositionItem, children: [_jsx("span", { className: `${css.compositionDot} ${css.compositionCache}`, "aria-hidden": "true" }), _jsx("span", { children: t('sidebarSummary.popover.cache') }), _jsx("span", { className: css.compositionPct, children: formatSharePct(cacheTokens, compositionTotal) })] }), _jsxs("span", { className: css.compositionItem, children: [_jsx("span", { className: `${css.compositionDot} ${css.compositionInput}`, "aria-hidden": "true" }), _jsx("span", { children: t('sidebarSummary.popover.input') }), _jsx("span", { className: css.compositionPct, children: formatSharePct(inputTokens, compositionTotal) })] }), _jsxs("span", { className: css.compositionItem, children: [_jsx("span", { className: `${css.compositionDot} ${css.compositionOutput}`, "aria-hidden": "true" }), _jsx("span", { children: t('sidebarSummary.popover.output') }), _jsx("span", { className: css.compositionPct, children: formatSharePct(outputTokens, compositionTotal) })] })] })] })), peakStatus?.nextTransition !== undefined && (_jsxs("div", { className: css.popoverPeakShift, children: [_jsx("span", { className: css.popoverMuted, children: t('sidebarSummary.popover.nextSwitch') }), _jsx("span", { className: css.popoverPeakShiftValue, children: formatPeakNextText(peakStatus.nextTransition, nowMs, peakTz, t) })] })), activeBudget !== undefined && (_jsxs("div", { className: `${css.popoverSection} ${activeBudgetToneClass}`, children: [_jsxs("div", { className: css.popoverSectionRow, children: [_jsx("span", { className: css.popoverMuted, children: activeBudgetLabel }), _jsxs("span", { className: css.popoverBudgetPair, children: [_jsx("span", { children: formatBudgetPair(activeBudget.spent, activeBudget.limit, data.budget.currency) }), activeBudget.ratio !== null && (_jsx("span", { className: css.popoverBudgetBadge, "data-level": activeBudget.level, children: `${String(Math.round(activeBudget.ratio * 100))}%` }))] })] }), activeBudget.ratio !== null && (_jsx("div", { className: css.popoverBarTrack, "aria-hidden": "true", children: _jsx("div", { className: css.popoverBarFill, style: {
                                    width: `${String(activeBudget.ratio > 0 ? Math.max(3, Math.min(100, activeBudget.ratio * 100)) : 0)}%`,
                                } }) }))] })), topProvider !== undefined && topProviderLabel !== undefined && topProviderMetric !== undefined && (_jsxs("div", { className: css.popoverSection, "data-sidebar-summary-top-provider": true, children: [_jsxs("div", { className: css.popoverSectionRow, children: [_jsx("span", { className: css.popoverMuted, children: t('sidebarSummary.popover.topProvider') }), data.totalProviderCount > 1 && (_jsx("span", { className: css.popoverMuted, children: t('sidebarSummary.popover.providerCount', { count: String(data.totalProviderCount) }) }))] }), _jsxs("div", { className: css.popoverProviderRow, children: [_jsx("span", { className: css.popoverProviderName, children: topProviderLabel }), _jsx("span", { className: css.popoverProviderMetric, children: topProviderMetric })] }), _jsx("div", { className: css.popoverProviderTrack, "aria-hidden": "true", children: _jsx("div", { className: css.popoverProviderFill, style: { width: `${String(topProviderShare)}%` } }) })] })), _jsxs("button", { type: "button", className: css.popoverFooterButton, "data-sidebar-summary-popover-open": true, onClick: openPanel, children: [_jsx("span", { children: t('sidebarSummary.popover.clickAction') }), _jsx("span", { "aria-hidden": "true", children: "\u2192" })] })] }));
    const ariaLabel = data !== null
        ? t('sidebarSummary.ariaWithData', {
            cost: costPlainText,
            tokens: tokensText,
            ...(signal.shortLabel !== '' ? { status: ` · ${signal.shortLabel}` } : { status: '' }),
        })
        : t('sidebarSummary.ariaFallback');
    const handleClockSync = () => {
        controller.refreshClock();
    };
    if (!wide) {
        return (_jsx("div", { className: `${css.rootRail} ${toneClass}`, "data-sidebar-summary-mode": "rail", children: _jsx(HoverHint, { content: popoverContent, side: "right", align: "center", tone: signal.hintTone, maxWidth: 280, interactive: true, children: _jsxs("button", { type: "button", className: css.railButton, "data-sidebar-summary-trigger": "rail", "data-tone": signal.tone, "data-active": active ? 'true' : undefined, "aria-label": ariaLabel, "aria-current": active ? 'page' : undefined, onMouseEnter: handleClockSync, onFocus: handleClockSync, onClick: openPanel, children: [_jsx("span", { className: css.railRing, "aria-hidden": "true" }), _jsx(IconGaugeOutlineRegular, { size: 18 })] }) }) }));
    }
    return (_jsx("div", { className: `${css.root} ${toneClass}`, "data-sidebar-summary-mode": "wide", children: _jsx(HoverHint, { content: popoverContent, side: "top", align: "start", tone: signal.hintTone, matchAnchorWidth: true, minWidth: 160, maxWidth: 520, interactive: true, children: _jsxs("button", { type: "button", className: css.card, "data-sidebar-summary-trigger": "wide", "data-tone": signal.tone, "data-active": active ? 'true' : undefined, "aria-label": ariaLabel, "aria-current": active ? 'page' : undefined, onMouseEnter: handleClockSync, onFocus: handleClockSync, onClick: openPanel, children: [_jsxs("span", { className: css.topRow, children: [_jsxs("span", { className: css.costGroup, children: [_jsx("span", { className: css.glyph, "aria-hidden": "true", children: _jsx(IconGaugeOutlineRegular, { size: 15 }) }), _jsx("span", { className: costDisplay.valueMuted ? `${css.cost} ${css.costMuted}` : css.cost, "data-sidebar-summary-cost": true, children: costPlainText })] }), signal.tone !== 'none' && (_jsxs("span", { className: css.status, "data-tone": signal.tone, "data-sidebar-summary-status": signal.tone, children: [_jsx("span", { className: css.dot, "aria-hidden": "true" }), _jsx("span", { className: css.statusLabel, children: signal.shortLabel })] }))] }), _jsxs("span", { className: css.bottomRow, children: [_jsxs("span", { className: css.tokens, "data-sidebar-summary-tokens": true, children: [tokensText, data !== null && _jsx("span", { className: css.tokensUnit, children: " tokens" })] }), dailyPct !== null && (_jsx("span", { className: css.budgetPct, "data-sidebar-summary-budget-pct": true, children: `${String(dailyPct)}%` }))] }), showDailyBar && (_jsx("span", { className: `${css.progressTrack} ${barToneClass}`, "aria-hidden": "true", "data-sidebar-summary-progress": true, children: _jsx("span", { className: css.progressFill, "data-has-fill": dailyBarHasFill ? 'true' : undefined, style: { width: `${String(dailyBarWidth)}%` } }) }))] }) }) }));
}
//# sourceMappingURL=SidebarSummaryCard.js.map