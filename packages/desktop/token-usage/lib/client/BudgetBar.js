import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Compact global spending budget status strip mounted below the KPI grid on
 * both the full Usage Analytics page and the Settings section. Self-gates to
 * `null` when no limit is configured for the active currency.
 *
 * @module token-usage/client/BudgetBar
 */
import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatBudgetAmount, formatBudgetPair, localizedProviderLabel } from "./format.js";
import { useFloatingOverlay } from "./use-floating-overlay.js";
import styles from './BudgetBar.module.css';
import surface from './surface.module.css';
/** Maximum provider budget pills shown inline before folding the rest into `+N`. */
const MAX_VISIBLE_PROVIDER_PILLS = 3;
/** Hover leave grace period (ms) so the pointer can cross into the popover list. */
const OVERFLOW_HOVER_CLOSE_MS = 120;
/**
 * Linearly extrapolate month-end spending from month-to-date spent and local
 * calendar day (`spent / elapsedDays * totalDaysInMonth`). Returns `null` when
 * pricing is unready, the period is not monthly, spent is non-positive, or
 * inputs are non-finite.
 */
export function projectMonthlyBudget(item, costReady, now = () => new Date()) {
    if (!costReady
        || item.period !== 'monthly'
        || item.spent === null
        || !Number.isFinite(item.spent)
        || item.spent <= 0
        || !Number.isFinite(item.limit)
        || item.limit <= 0) {
        return null;
    }
    const today = now();
    const elapsedDays = today.getDate();
    const totalDaysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    if (!Number.isFinite(elapsedDays) || elapsedDays <= 0 || !Number.isFinite(totalDaysInMonth) || totalDaysInMonth <= 0) {
        return null;
    }
    const projected = (item.spent / elapsedDays) * totalDaysInMonth;
    if (!Number.isFinite(projected) || projected <= 0)
        return null;
    return { projected, overLimit: projected > item.limit };
}
/**
 * Compute progress bar fill percentage in `[0, 100]`: unavailable or zero
 * spent stays `0%`; any positive spent clamps into `[2%, 100%]` so tiny
 * positive progress remains perceptible.
 * @param item - evaluated period status.
 * @param costReady - whether pricing is ready for cost calculation.
 */
export function budgetFillPercent(item, costReady) {
    if (!costReady || item.spent === null || item.ratio === null || item.spent <= 0)
        return 0;
    const pct = item.ratio * 100;
    if (!Number.isFinite(pct) || pct <= 0)
        return 0;
    return Math.max(2, Math.min(100, pct));
}
function periodClasses(level, ready) {
    if (!ready || level === null) {
        return { dot: styles['dotUnavailable'], fill: styles['fillUnavailable'], pct: styles['pctOk'] };
    }
    switch (level) {
        case 'exceeded':
            return { dot: styles['dotExceeded'], fill: styles['fillExceeded'], pct: styles['pctExceeded'] };
        case 'warn':
            return { dot: styles['dotWarn'], fill: styles['fillWarn'], pct: styles['pctWarn'] };
        case 'ok':
            return { dot: styles['dotOk'], fill: styles['fillOk'], pct: styles['pctOk'] };
    }
}
function pickMostUrgentPeriod(periods) {
    let chosen = periods[0];
    for (const period of periods) {
        if (period.ratio !== null && (chosen?.ratio === null || chosen?.ratio === undefined || period.ratio > chosen.ratio)) {
            chosen = period;
        }
    }
    return chosen;
}
function providerPriorityRank(status) {
    if (status.overall === 'exceeded' || status.blocked)
        return 0;
    if (status.overall === 'warn')
        return 1;
    return 2;
}
function providerRatioOf(status) {
    const focus = pickMostUrgentPeriod(status.periods);
    return focus?.ratio !== null && focus?.ratio !== undefined && Number.isFinite(focus.ratio)
        ? focus.ratio
        : -1;
}
function providerSpentOf(status) {
    const focus = pickMostUrgentPeriod(status.periods);
    return focus?.spent !== null && focus?.spent !== undefined && Number.isFinite(focus.spent)
        ? focus.spent
        : -1;
}
/**
 * Sort provider budgets for compact strip display:
 * `exceeded` / `blocked` first, then `warn`, then non-excluded items ordered
 * by usage ratio descending and spent amount descending.
 */
function sortProviderBudgetsByPriority(providers) {
    return providers
        .map((item, index) => ({ item, index }))
        .sort((a, b) => {
        const rankDiff = providerPriorityRank(a.item) - providerPriorityRank(b.item);
        if (rankDiff !== 0)
            return rankDiff;
        const excludedDiff = Number(a.item.excludedFromCost) - Number(b.item.excludedFromCost);
        if (excludedDiff !== 0)
            return excludedDiff;
        const ratioDiff = providerRatioOf(b.item) - providerRatioOf(a.item);
        if (ratioDiff !== 0)
            return ratioDiff;
        const spentDiff = providerSpentOf(b.item) - providerSpentOf(a.item);
        if (spentDiff !== 0)
            return spentDiff;
        return a.index - b.index;
    })
        .map(entry => entry.item);
}
function providerPillClass(status) {
    const base = styles['providerPill'] ?? '';
    if (status.overall === 'exceeded')
        return `${base} ${styles['providerPillExceeded'] ?? ''}`;
    if (status.overall === 'warn')
        return `${base} ${styles['providerPillWarn'] ?? ''}`;
    return base;
}
function overflowPillClass(hiddenProviders) {
    const base = `${styles['providerPill'] ?? ''} ${styles['providerMorePill'] ?? ''}`;
    if (hiddenProviders.some(p => p.overall === 'exceeded' || p.blocked)) {
        return `${base} ${styles['providerPillExceeded'] ?? ''}`;
    }
    if (hiddenProviders.some(p => p.overall === 'warn')) {
        return `${base} ${styles['providerPillWarn'] ?? ''}`;
    }
    return base;
}
function ProviderBudgetOverflowPill({ providers, currency, costReady, onOpenSettings, t, }) {
    const triggerRef = useRef(null);
    const panelRef = useRef(null);
    const closeTimerRef = useRef(null);
    const [open, setOpen] = useState(false);
    const [pinned, setPinned] = useState(false);
    const clearCloseTimer = () => {
        if (closeTimerRef.current !== null) {
            clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    };
    useEffect(() => () => { clearCloseTimer(); }, []);
    const closeAll = () => {
        clearCloseTimer();
        setPinned(false);
        setOpen(false);
    };
    const scheduleHoverClose = () => {
        if (pinned)
            return;
        clearCloseTimer();
        closeTimerRef.current = setTimeout(() => {
            closeTimerRef.current = null;
            setOpen(false);
        }, OVERFLOW_HOVER_CLOSE_MS);
    };
    const openByHover = () => {
        clearCloseTimer();
        setOpen(true);
    };
    const togglePinned = () => {
        clearCloseTimer();
        if (open && pinned) {
            setPinned(false);
            setOpen(false);
        }
        else {
            setPinned(true);
            setOpen(true);
        }
    };
    const overlay = useFloatingOverlay({
        open,
        anchor: triggerRef,
        panelRef,
        preferredSide: 'bottom',
        align: 'center',
        gap: 6,
        margin: 12,
        estimatedWidth: 260,
        estimatedHeight: Math.min(320, 44 + providers.length * 34),
        constrainHeight: true,
        maxHeightCap: 320,
        onOutsideScroll: 'reposition',
        dismissOnOutsidePointer: true,
        restoreFocusOnDismiss: true,
        onDismiss: closeAll,
        layoutDeps: [providers.length],
    });
    const countText = String(providers.length);
    const panel = open && overlay.portalTarget !== null
        ? createPortal(_jsxs("div", { ref: panelRef, className: styles['overflowPanel'], role: "dialog", "aria-label": t('budget.providersMoreTitle', { count: countText }), "data-budget-providers-overflow-panel": true, style: {
                left: `${String(overlay.left)}px`,
                top: `${String(overlay.top)}px`,
                ...(overlay.maxHeight !== undefined ? { maxHeight: `${String(overlay.maxHeight)}px` } : {}),
            }, onMouseEnter: clearCloseTimer, onMouseLeave: scheduleHoverClose, children: [_jsx("div", { className: styles['overflowTitle'], children: t('budget.providersMoreTitle', { count: countText }) }), _jsx("div", { className: styles['overflowList'], children: providers.map(item => {
                        const label = localizedProviderLabel(item.provider, item.displayName, t);
                        const focus = pickMostUrgentPeriod(item.periods);
                        const ready = costReady && focus !== undefined && focus.spent !== null;
                        const cls = periodClasses(item.overall, ready);
                        const metric = item.excludedFromCost
                            ? t('budget.providerExcluded')
                            : focus !== undefined
                                ? formatBudgetPair(ready ? focus.spent : null, focus.limit, currency, false)
                                : '';
                        const pctText = !item.excludedFromCost && ready && focus?.ratio !== null && focus?.ratio !== undefined
                            ? `${String(Math.round(focus.ratio * 100))}%`
                            : null;
                        return (_jsxs("button", { type: "button", className: styles['overflowRow'], "data-budget-provider-overflow-item": item.provider, "data-budget-provider-overall": item.overall ?? 'unavailable', onClick: () => {
                                closeAll();
                                onOpenSettings?.();
                            }, children: [_jsx("span", { className: `${styles['dot']} ${cls.dot}`, "aria-hidden": "true" }), _jsx("span", { className: styles['overflowRowName'], title: label, children: label }), metric !== '' ? _jsx("span", { className: styles['overflowRowMeta'], children: metric }) : null, pctText !== null ? _jsx("span", { className: `${styles['pct']} ${cls.pct}`, children: pctText }) : null] }, item.provider));
                    }) })] }), overlay.portalTarget)
        : null;
    return (_jsxs(_Fragment, { children: [_jsx("button", { ref: triggerRef, type: "button", className: overflowPillClass(providers), "data-budget-providers-more": true, "aria-haspopup": "dialog", "aria-expanded": open, "aria-label": t('budget.providersMoreAria', { count: countText }), onClick: togglePinned, onMouseEnter: openByHover, onMouseLeave: scheduleHoverClose, children: `+${countText}` }), panel] }));
}
/**
 * Render the single-line compact global spending budget bar, or `null` when
 * neither global nor per-provider budget periods are configured for the active
 * display currency.
 */
export function BudgetBar({ budget, onOpenSettings, now, t }) {
    const providerBudgets = budget?.providers ?? [];
    if (budget === undefined || (budget.periods.length === 0 && providerBudgets.length === 0))
        return null;
    const worstProviderLevel = providerBudgets.some(p => p.overall === 'exceeded')
        ? 'exceeded'
        : providerBudgets.some(p => p.overall === 'warn')
            ? 'warn'
            : null;
    const effectiveOverall = budget.overall === 'exceeded' || worstProviderLevel === 'exceeded'
        ? 'exceeded'
        : budget.overall === 'warn' || worstProviderLevel === 'warn'
            ? 'warn'
            : budget.overall;
    const surfaceTone = effectiveOverall === 'exceeded'
        ? styles['barExceeded']
        : effectiveOverall === 'warn'
            ? styles['barWarn']
            : '';
    const barClass = surfaceTone !== ''
        ? `${surface['surface']} ${styles['bar']} ${surfaceTone}`
        : `${surface['surface']} ${styles['bar']}`;
    return (_jsxs("div", { className: barClass, "data-budget-bar": true, "data-budget-overall": effectiveOverall ?? 'unavailable', children: [_jsx("span", { className: styles['title'], children: t(budget.periods.length > 0 ? 'budget.title' : 'budget.providersTitle') }), _jsxs("div", { className: styles['periods'], children: [budget.periods.map((item, index) => {
                        const ready = budget.costReady && item.spent !== null && item.ratio !== null;
                        const cls = periodClasses(item.level, ready);
                        const isExceeded = ready && item.level === 'exceeded';
                        const labelKey = item.period === 'daily'
                            ? (isExceeded ? 'budget.dailyExceeded' : 'budget.daily')
                            : (isExceeded ? 'budget.monthlyExceeded' : 'budget.monthly');
                        const fillPct = budgetFillPercent(item, budget.costReady);
                        const amountsText = formatBudgetPair(ready ? item.spent : null, item.limit, budget.currency, false);
                        const projection = projectMonthlyBudget(item, budget.costReady, now);
                        const projectedClass = projection?.overLimit === true
                            ? (isExceeded ? `${styles['projected']} ${styles['projectedExceeded']}` : `${styles['projected']} ${styles['projectedWarn']}`)
                            : styles['projected'];
                        return (_jsxs(Fragment, { children: [index > 0 ? _jsx("span", { className: styles['divider'], "aria-hidden": "true" }) : null, _jsxs("div", { className: styles['periodItem'], "data-budget-period": item.period, children: [_jsx("span", { className: `${styles['dot']} ${cls.dot}`, "aria-hidden": "true" }), _jsx("span", { className: isExceeded ? `${styles['periodLabel']} ${styles['periodLabelExceeded']}` : styles['periodLabel'], children: t(labelKey) }), _jsx("span", { className: styles['track'], "aria-hidden": "true", children: _jsx("span", { className: `${styles['fill']} ${cls.fill}`, style: { width: `${String(fillPct)}%` } }) }), _jsx("span", { className: styles['amounts'], children: amountsText }), ready && item.ratio !== null
                                            ? _jsx("span", { className: `${styles['pct']} ${cls.pct}`, children: `${String(Math.round(item.ratio * 100))}%` })
                                            : null, projection !== null
                                            ? (_jsx("span", { className: projectedClass, "data-budget-projected": projection.overLimit ? 'over' : 'ok', children: t('budget.projected', { amount: formatBudgetAmount(projection.projected, budget.currency) }) }))
                                            : null] })] }, item.period));
                    }), budget.blocked === true
                        ? _jsx("span", { className: styles['pausedPill'], children: t('budget.paused') })
                        : null, providerBudgets.length > 0
                        ? (() => {
                            const shouldCollapse = providerBudgets.length > MAX_VISIBLE_PROVIDER_PILLS;
                            const ordered = shouldCollapse ? sortProviderBudgetsByPriority(providerBudgets) : providerBudgets;
                            const visible = shouldCollapse ? ordered.slice(0, MAX_VISIBLE_PROVIDER_PILLS) : ordered;
                            const hidden = shouldCollapse ? ordered.slice(MAX_VISIBLE_PROVIDER_PILLS) : [];
                            return (_jsxs("div", { className: styles['providerPills'], "data-budget-providers": true, children: [visible.map((item) => {
                                        const label = localizedProviderLabel(item.provider, item.displayName, t);
                                        const focus = pickMostUrgentPeriod(item.periods);
                                        const ready = budget.costReady && focus !== undefined && focus.spent !== null;
                                        const metric = item.excludedFromCost
                                            ? t('budget.providerExcluded')
                                            : focus !== undefined
                                                ? formatBudgetPair(ready ? focus.spent : null, focus.limit, budget.currency, false)
                                                : '';
                                        return (_jsxs("button", { type: "button", className: providerPillClass(item), "data-budget-provider": item.provider, "data-budget-provider-overall": item.overall ?? 'unavailable', onClick: onOpenSettings, children: [_jsx("span", { className: styles['providerPillName'], children: label }), metric !== '' ? _jsx("span", { className: styles['providerPillMeta'], children: metric }) : null] }, item.provider));
                                    }), hidden.length > 0
                                        ? (_jsx(ProviderBudgetOverflowPill, { providers: hidden, currency: budget.currency, costReady: budget.costReady, onOpenSettings: onOpenSettings, t: t }))
                                        : null] }));
                        })()
                        : null] }), onOpenSettings !== undefined
                ? (_jsx("button", { type: "button", className: styles['adjustBtn'], onClick: onOpenSettings, children: t('budget.adjust') }))
                : null] }));
}
//# sourceMappingURL=BudgetBar.js.map