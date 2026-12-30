import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { formatQuotaMoney, formatQuotaPercent, formatResetCountdown, quotaRemainingPercent, quotaSeverityOf, } from "./quota-format.js";
const TIER_LABEL_KEYS = {
    five_hour: 'quota.tier.fiveHour',
    weekly: 'quota.tier.weekly',
    monthly: 'quota.tier.monthly',
    other: 'quota.tier.other',
    balance: 'quota.tier.balance',
};
export function QuotaWindowColumn({ window, t, styles }) {
    const remaining = quotaRemainingPercent(window);
    const severity = quotaSeverityOf(window);
    const label = window.balanceKind === 'recharge'
        ? t('quota.tier.recharge')
        : window.balanceKind === 'bonus'
            ? t('quota.tier.bonus')
            : window.name !== undefined && window.tier === 'other'
                ? window.name
                : t(TIER_LABEL_KEYS[window.tier]);
    let value;
    let meta;
    if (window.tier === 'balance' && window.remainingValue !== undefined) {
        const unit = window.unit ?? 'cny';
        value = formatQuotaMoney(window.remainingValue, unit);
        if (window.maxValue !== undefined)
            meta = `/ ${formatQuotaMoney(window.maxValue, unit)}`;
    }
    else {
        value = remaining !== undefined ? formatQuotaPercent(remaining) : '—';
    }
    const aux = window.resetAt !== undefined
        ? t('quota.resetIn', { time: formatResetCountdown(window.resetAt, Date.now()) })
        : undefined;
    return (_jsxs("div", { className: styles['col'], children: [_jsx("div", { className: styles['label'], children: label }), _jsxs("div", { className: styles['value'], children: [value, meta !== undefined ? _jsxs("span", { className: styles['meta'], children: [" ", meta] }) : null] }), remaining !== undefined && (_jsx("div", { className: styles['bar'], children: _jsx("div", { className: `${styles['fill']} ${styles[severity]}`, style: { width: `${String(Math.round(remaining))}%` } }) })), aux !== undefined && (_jsxs("div", { className: styles['aux'], children: [_jsx("span", { className: `${styles['dot']} ${styles[severity]}` }), aux] }))] }));
}
//# sourceMappingURL=QuotaWindowColumn.js.map