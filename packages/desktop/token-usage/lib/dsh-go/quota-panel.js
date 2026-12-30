/**
 * Pure View v2 builder, structure signature, and data binder for the
 * "Provider Quotas" tab inside `usage-panel`.
 *
 * Uses native View v2 rings (`progress` with `shape: 'ring'`), badges,
 * compact key-value details for balances/resets, and `emptyState` with its
 * single built-in refresh button so the panel stays clean and well within the
 * 120-node / 8-depth / 32 KiB budget.
 *
 * @module token-usage/dsh-go/quota-panel
 */
import { formatBalanceAmount, formatClockHm, formatResetRemaining, getDshGoStrings, quotaErrorText, quotaWindowLabel, } from "./i18n.js";
/** Hard caps keeping combined tabs well within the 120-node panel budget. */
export const MAX_QUOTA_PROVIDERS = 6;
export const MAX_WINDOWS_PER_PROVIDER = 6;
/** Resolve integer remaining percentage (0..100) for a quota window, if any. */
export function remainingPercentOfWindow(window) {
    if (typeof window.remainingPercent === 'number' && Number.isFinite(window.remainingPercent)) {
        return Math.min(100, Math.max(0, Math.round(window.remainingPercent)));
    }
    if (typeof window.usedPercent === 'number' && Number.isFinite(window.usedPercent)) {
        return Math.min(100, Math.max(0, Math.round(100 - window.usedPercent)));
    }
    if (typeof window.remainingValue === 'number' && Number.isFinite(window.remainingValue)
        && typeof window.maxValue === 'number' && Number.isFinite(window.maxValue) && window.maxValue > 0) {
        return Math.min(100, Math.max(0, Math.round((window.remainingValue / window.maxValue) * 100)));
    }
    return undefined;
}
/** Semantic tone for a remaining percentage (`<= 10%` bad, `<= 25%` warn). */
export function quotaToneOfRemaining(remainingPct) {
    if (remainingPct === undefined)
        return undefined;
    if (remainingPct <= 10)
        return 'bad';
    if (remainingPct <= 25)
        return 'warn';
    return undefined;
}
/** Whether the client explicitly advertises support for View v2 `emptyState`. */
export function supportsEmptyState(caps) {
    if (caps?.components === undefined)
        return true;
    return caps.components.includes('emptyState');
}
function supportsBadge(caps) {
    if (caps?.components === undefined)
        return true;
    return caps.components.includes('badge');
}
function visibleItemsOf(overview) {
    if (overview === undefined || overview.status !== 'ok') {
        return { items: [], omitted: 0 };
    }
    const items = overview.items.slice(0, MAX_QUOTA_PROVIDERS);
    const omitted = Math.max(0, overview.items.length - items.length);
    return { items, omitted };
}
function partitionItemWindows(item) {
    const capped = item.windows.slice(0, MAX_WINDOWS_PER_PROVIDER);
    const ringWindows = [];
    let hasDetails = false;
    for (const win of capped) {
        const remPct = remainingPercentOfWindow(win);
        if (remPct !== undefined) {
            ringWindows.push(win);
            if ((typeof win.remainingValue === 'number' && Number.isFinite(win.remainingValue))
                || (typeof win.resetAt === 'number' && Number.isFinite(win.resetAt))) {
                hasDetails = true;
            }
        }
        else if ((typeof win.remainingValue === 'number' && Number.isFinite(win.remainingValue))
            || (typeof win.resetAt === 'number' && Number.isFinite(win.resetAt))) {
            hasDetails = true;
        }
    }
    return { ringWindows, hasDetails };
}
/**
 * Compute a deterministic structural signature of the quota view subtree.
 * When this signature changes between snapshots, the host triggers
 * `ctx.dshGo.refresh('usage-panel')` so the client re-fetches the matching
 * view structure before applying new bound data.
 */
export function quotaViewSignature(overview, caps) {
    const emptyCap = supportsEmptyState(caps) ? 'es1' : 'es0';
    const badgeCap = supportsBadge(caps) ? 'b1' : 'b0';
    if (overview === undefined) {
        return `loading:${emptyCap}:${badgeCap}`;
    }
    if (overview.status === 'disabled') {
        return `disabled:${emptyCap}:${badgeCap}`;
    }
    const { items, omitted } = visibleItemsOf(overview);
    if (items.length === 0) {
        return `empty:${emptyCap}:${badgeCap}`;
    }
    const shape = items.map((item) => {
        if (item.status === 'error')
            return 'err';
        const hasPlan = typeof item.planTier === 'string' && item.planTier.trim() !== '' ? 'p1' : 'p0';
        const { ringWindows, hasDetails } = partitionItemWindows(item);
        return `ok:${hasPlan}:r${String(ringWindows.length)}:d${hasDetails ? '1' : '0'}`;
    }).join(',');
    return `ok:${emptyCap}:${badgeCap}:${shape}:+${String(omitted)}`;
}
/** Build the children for the "Provider Quotas" tab, bound under `data.quota.*`. */
export function buildQuotaTabChildren(overview, caps = {}) {
    const s = getDshGoStrings(caps.locale);
    const isLoading = overview === undefined;
    const isDisabled = overview?.status === 'disabled';
    const { items, omitted } = visibleItemsOf(overview);
    if (isLoading || isDisabled || items.length === 0) {
        const title = isLoading
            ? s.quotaLoadingTitle
            : isDisabled
                ? s.quotaDisabledTitle
                : s.quotaEmptyTitle;
        const message = isLoading
            ? s.quotaLoadingMessage
            : isDisabled
                ? s.quotaDisabledMessage
                : s.quotaEmptyMessage;
        if (supportsEmptyState(caps)) {
            return [
                {
                    type: 'emptyState',
                    title,
                    message,
                    icon: 'wallet',
                    ...(!isDisabled
                        ? {
                            action: {
                                label: s.actionRefreshQuota,
                                action: 'refresh',
                                icon: 'refresh',
                            },
                        }
                        : {}),
                },
            ];
        }
        const fallback = [
            {
                type: 'callout',
                text: `${title}：${message}`,
                tone: 'info',
            },
        ];
        if (!isDisabled) {
            fallback.push({
                type: 'actions',
                items: [{ label: s.actionRefreshQuota, action: 'refresh', icon: 'refresh' }],
            });
        }
        return fallback;
    }
    const children = [];
    const canBadge = supportsBadge(caps);
    for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const headerChildren = [
            {
                type: 'text',
                text: { $: `data.quota.providers[${String(i)}].name` },
                style: { size: 'body', weight: 'semibold' },
            },
        ];
        if (canBadge) {
            if (item.status === 'error') {
                headerChildren.push({
                    type: 'badge',
                    text: s.quotaBadgeError,
                    tone: 'bad',
                });
            }
            else if (typeof item.planTier === 'string' && item.planTier.trim() !== '') {
                headerChildren.push({
                    type: 'badge',
                    text: { $: `data.quota.providers[${String(i)}].plan` },
                    tone: 'info',
                });
            }
        }
        const cardChildren = [
            {
                type: 'row',
                style: { gap: 'S', align: 'center' },
                children: headerChildren,
            },
        ];
        if (item.status === 'error') {
            cardChildren.push({
                type: 'callout',
                text: { $: `data.quota.providers[${String(i)}].error` },
                tone: 'bad',
            });
        }
        else {
            const { ringWindows, hasDetails } = partitionItemWindows(item);
            if (ringWindows.length === 0 && !hasDetails) {
                cardChildren.push({
                    type: 'text',
                    text: s.quotaNoWindows,
                    tone: 'muted',
                });
            }
            else {
                if (ringWindows.length > 0) {
                    const ringNodes = ringWindows.map((_win, r) => {
                        const base = `data.quota.providers[${String(i)}].rings[${String(r)}]`;
                        return {
                            type: 'progress',
                            shape: 'ring',
                            label: { $: `${base}.label` },
                            value: { $: `${base}.remainingPct` },
                            max: 100,
                            caption: { $: `${base}.caption` },
                            tone: { $: `${base}.tone` },
                        };
                    });
                    cardChildren.push({
                        type: 'row',
                        style: { gap: 'M' },
                        children: ringNodes,
                    });
                }
                if (hasDetails) {
                    cardChildren.push({
                        type: 'keyValue',
                        items: { $: `data.quota.providers[${String(i)}].details` },
                    });
                }
            }
        }
        children.push({
            type: 'stack',
            style: { card: 'surface', padding: 'M', gap: 'S' },
            children: cardChildren,
        });
    }
    if (omitted > 0) {
        children.push({
            type: 'text',
            text: s.quotaMoreProviders(omitted),
            tone: 'muted',
            style: { size: 'caption', align: 'center' },
        });
    }
    children.push({
        type: 'text',
        text: { $: 'data.quota.updatedAt' },
        tone: 'muted',
        style: { size: 'caption', align: 'center' },
    }, {
        type: 'actions',
        items: [
            { label: s.actionRefreshQuota, action: 'refresh', icon: 'refresh' },
        ],
    });
    return children;
}
/** Standalone wrapper kept for unit testing and backwards-compatible inspection. */
export function buildQuotaPanelView(overview, caps = {}) {
    const s = getDshGoStrings(caps.locale);
    return {
        type: 'stack',
        v: 2,
        accent: 'app',
        title: s.quotaTitle,
        style: { gap: 'M' },
        children: buildQuotaTabChildren(overview, caps),
    };
}
function formatMoneyPair(win) {
    if (typeof win.remainingValue !== 'number' || !Number.isFinite(win.remainingValue))
        return undefined;
    const remStr = formatBalanceAmount(win.remainingValue, win.unit);
    if (typeof win.maxValue === 'number' && Number.isFinite(win.maxValue) && win.maxValue > 0) {
        return `${remStr} / ${formatBalanceAmount(win.maxValue, win.unit)}`;
    }
    return remStr;
}
/** Build the bound data payload matching {@link buildQuotaTabChildren} under `data.quota.*`. */
export function buildQuotaPanelData(overview, locale, nowMs = Date.now()) {
    const s = getDshGoStrings(locale);
    if (overview === undefined || overview.status !== 'ok') {
        return {
            updatedAt: s.quotaUpdatedAt(formatClockHm(nowMs)),
            providers: [],
        };
    }
    const { items } = visibleItemsOf(overview);
    const providers = items.map((item) => {
        const displayName = (item.providerName !== undefined && item.providerName.trim() !== '')
            ? item.providerName.trim()
            : item.provider;
        const name = `**${displayName}**`;
        if (item.status === 'error') {
            return {
                name,
                error: quotaErrorText(item.error, locale),
            };
        }
        const plan = typeof item.planTier === 'string' && item.planTier.trim() !== ''
            ? item.planTier.trim()
            : undefined;
        const capped = item.windows.slice(0, MAX_WINDOWS_PER_PROVIDER);
        const rings = [];
        const details = [];
        for (const win of capped) {
            const label = quotaWindowLabel(win, locale);
            const remPct = remainingPercentOfWindow(win);
            const money = formatMoneyPair(win);
            const countdown = typeof win.resetAt === 'number' && Number.isFinite(win.resetAt)
                ? formatResetRemaining(win.resetAt, nowMs, locale)
                : undefined;
            if (remPct !== undefined) {
                const toneRaw = quotaToneOfRemaining(remPct);
                const tone = toneRaw === 'bad'
                    ? 'bad'
                    : toneRaw === 'warn'
                        ? 'warn'
                        : 'good';
                rings.push({
                    label,
                    remainingPct: remPct,
                    caption: `${String(remPct)}%`,
                    tone,
                });
                if (money !== undefined) {
                    details.push({
                        label,
                        value: countdown !== undefined ? `${money} · ${s.quotaResetIn(countdown)}` : money,
                    });
                }
                else if (countdown !== undefined) {
                    details.push({
                        label: s.quotaResetLabel(label),
                        value: s.quotaResetIn(countdown),
                    });
                }
            }
            else if (money !== undefined) {
                details.push({
                    label,
                    value: countdown !== undefined ? `${money} · ${s.quotaResetIn(countdown)}` : money,
                });
            }
            else if (countdown !== undefined) {
                details.push({
                    label: s.quotaResetLabel(label),
                    value: s.quotaResetIn(countdown),
                });
            }
        }
        return {
            name,
            ...(plan !== undefined ? { plan } : {}),
            ...(rings.length > 0 ? { rings } : {}),
            ...(details.length > 0 ? { details } : {}),
        };
    });
    return {
        updatedAt: s.quotaUpdatedAt(formatClockHm(overview.fetchedAt || nowMs)),
        providers,
    };
}
//# sourceMappingURL=quota-panel.js.map