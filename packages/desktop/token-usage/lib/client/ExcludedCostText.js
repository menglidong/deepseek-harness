import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { formatCost, formatCostExact, isSubCentCost } from "./format.js";
import { HoverHint } from "./HoverHint.js";
import { costsAvailable } from "./PricingStatus.js";
import styles from './ExcludedCostText.module.css';
/**
 * Format the muted KPI / CostPill subline when at least one excluded-cost
 * provider contributed requests in the active window. Returns `undefined`
 * when pricing is unavailable or no provider was excluded.
 */
export function excludedCostSubline(excludedCost, excludedProviderCount, costState, view, t) {
    if (!costsAvailable(costState) || excludedProviderCount === undefined || excludedProviderCount <= 0) {
        return undefined;
    }
    if (excludedCost !== undefined && excludedCost > 0) {
        return t('providerCost.excludedCostSubline', { cost: formatCost(excludedCost, view) });
    }
    return t('providerCost.excludedCountSubline', { count: String(excludedProviderCount) });
}
/**
 * Derive the cost KPI card's main value and muted state: when every route in
 * the window is excluded (`totalCost === 0 && excludedProviderCount > 0`),
 * dims the `0.00` figure and appends the muted strikethrough catalog cost.
 */
export function costCardDisplay({ totalCost, excludedCost, excludedProviderCount, costState, view, }) {
    if (!costsAvailable(costState)) {
        return { value: '—', valueMuted: false };
    }
    if (totalCost === 0 && excludedProviderCount !== undefined && excludedProviderCount > 0) {
        const refSpan = excludedCost !== undefined && excludedCost > 0
            ? (_jsx("span", { className: styles['heroStrike'], "data-excluded-hero-ref": "true", children: formatCost(excludedCost, view) }))
            : null;
        return {
            valueMuted: true,
            value: (_jsxs(_Fragment, { children: [_jsx("span", { children: formatCost(0, view) }), refSpan !== null && excludedCost !== undefined && isSubCentCost(excludedCost, view)
                        ? _jsx(HoverHint, { label: formatCostExact(excludedCost, view), side: "bottom", nowrap: true, children: refSpan })
                        : refSpan] })),
        };
    }
    const text = formatCost(totalCost, view);
    if (isSubCentCost(totalCost, view)) {
        return {
            value: _jsx(HoverHint, { label: formatCostExact(totalCost, view), side: "bottom", nowrap: true, children: _jsx("span", { children: text }) }),
            valueMuted: false,
        };
    }
    return { value: text, valueMuted: false };
}
/**
 * Render a muted strikethrough reference cost (or `—` when unpriced /
 * unavailable) paired with the quiet 「不计入」 badge.
 */
export function ExcludedCostValue({ excludedCost, available = true, view, t, compact = false, }) {
    const hasRef = available && excludedCost !== undefined;
    const refText = hasRef ? formatCost(excludedCost, view) : '—';
    const refSpan = (_jsx("span", { className: hasRef ? styles['strike'] : styles['dash'], children: refText }));
    return (_jsxs("span", { className: compact ? `${styles['wrap']} ${styles['compact']}` : styles['wrap'], "data-excluded-cost": "true", children: [hasRef && isSubCentCost(excludedCost, view)
                ? _jsx(HoverHint, { label: formatCostExact(excludedCost, view), side: "top", nowrap: true, children: refSpan })
                : refSpan, _jsx("span", { className: styles['badge'], "data-excluded-badge": "true", children: t('providerCost.excludedBadge') })] }));
}
//# sourceMappingURL=ExcludedCostText.js.map