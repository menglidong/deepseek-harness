import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { formatResetCountdown } from "./quota-format.js";
import css from './GlmResetCardsRow.module.css';
function formatExpiryDateTime(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function beforeLabel(before, t) {
    switch (before) {
        case '5m': return t('quota.resetCards.before.5m');
        case '1h': return t('quota.resetCards.before.1h');
        case '6h': return t('quota.resetCards.before.6h');
        case '24h': return t('quota.resetCards.before.24h');
        case '72h': return t('quota.resetCards.before.72h');
    }
}
function kindLabel(kind, t) {
    return kind === 'week' ? t('quota.resetCards.kind.week') : t('quota.resetCards.kind.fiveHour');
}
export function GlmResetCardsRow({ resetCards, t, compact = false, nowMs }) {
    if (resetCards === undefined)
        return null;
    const hasInventory = resetCards.fiveHourCount > 0 || resetCards.weekCount > 0;
    const auto = resetCards.autoRedeem;
    const hasUsed = auto?.used !== null && auto?.used !== undefined;
    const hasError = auto?.error !== null && auto?.error !== undefined;
    if (!hasInventory && !hasUsed && !hasError)
        return null;
    const now = nowMs ?? Date.now();
    const countParts = [];
    if (resetCards.fiveHourCount > 0) {
        countParts.push(t('quota.resetCards.fiveHourCount', { count: String(resetCards.fiveHourCount) }));
    }
    if (resetCards.weekCount > 0) {
        countParts.push(t('quota.resetCards.weekCount', { count: String(resetCards.weekCount) }));
    }
    let expiryText;
    if (hasInventory) {
        if (auto?.enabled === true && resetCards.earliestExpireAt !== undefined) {
            expiryText = t('quota.resetCards.expireCountdown', {
                time: formatResetCountdown(resetCards.earliestExpireAt, now),
            });
        }
        else if (resetCards.earliestExpireAt !== undefined) {
            expiryText = t('quota.resetCards.expireAt', {
                time: formatExpiryDateTime(resetCards.earliestExpireAt),
            });
        }
        else if (resetCards.earliestExpireTime !== undefined && resetCards.earliestExpireTime !== '') {
            expiryText = t('quota.resetCards.expireAt', { time: resetCards.earliestExpireTime });
        }
    }
    const autoBadgeText = hasInventory && auto?.enabled === true
        ? (auto.next !== null
            ? t('quota.resetCards.autoDue', {
                time: formatResetCountdown(auto.next.expireAt, now),
            })
            : t('quota.resetCards.autoOn', { before: beforeLabel(auto.before, t) }))
        : undefined;
    return (_jsxs("div", { className: compact ? `${css.wrap} ${css.compact}` : css.wrap, "data-glm-reset-cards": "true", children: [hasInventory && (_jsxs("div", { className: css.summaryRow, children: [_jsx("span", { className: css.inventory, children: t('quota.resetCards.label', { counts: countParts.join(' · ') }) }), expiryText !== undefined && (_jsx("span", { className: css.expiry, children: expiryText })), autoBadgeText !== undefined && (_jsx("span", { className: auto?.next !== null ? `${css.autoBadge} ${css.autoBadgeDue}` : css.autoBadge, children: autoBadgeText }))] })), hasUsed && auto?.used !== null && auto?.used !== undefined && (_jsx("div", { className: css.statusUsed, "data-glm-auto-redeem-used": "true", children: t('quota.resetCards.recentUsed', {
                    count: String(auto.used.count),
                    kind: kindLabel(auto.used.last.kind, t),
                }) })), hasError && auto?.error !== null && auto?.error !== undefined && (_jsx("div", { className: css.statusError, role: "alert", "data-glm-auto-redeem-error": "true", children: t('quota.resetCards.recentError', { message: auto.error.message }) }))] }));
}
//# sourceMappingURL=GlmResetCardsRow.js.map