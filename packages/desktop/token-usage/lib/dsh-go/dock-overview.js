/**
 * Pure View v2 builder and data formatter for `overview.cards`
 * (`session-overview`), mounted inside Session Details → Overview.
 *
 * Strictly budgeted: <= 16 KiB / <= 40 nodes / depth <= 6 (currently 7 nodes,
 * depth 3).
 *
 * @module token-usage/dsh-go/dock-overview
 */
import { formatCnyCost, formatCompactTokens, formatPercentRatio, formatTokenSpeed, getDshGoStrings, } from "./i18n.js";
import { cacheHitRatioOf, totalTokensOf } from "./usage-panel.js";
/** Build the compact View v2 tree for `overview.cards` (`session-overview`). */
export function buildSessionOverviewCardView(caps = {}) {
    const s = getDshGoStrings(caps.locale);
    return {
        type: 'stack',
        v: 2,
        accent: 'app',
        title: s.usageTitle,
        style: { gap: 'S' },
        children: [
            {
                type: 'row',
                style: { gap: 'S', columns: 'equal' },
                children: [
                    {
                        type: 'metric',
                        label: s.dockSessionCost,
                        value: { $: 'data.cost' },
                    },
                    {
                        type: 'metric',
                        label: s.dockTotalTokens,
                        value: { $: 'data.tokens' },
                    },
                    {
                        type: 'metric',
                        label: s.kpiCacheHit,
                        value: { $: 'data.cacheHit' },
                        tone: { $: 'data.cacheTone' },
                    },
                ],
            },
            {
                type: 'keyValue',
                items: { $: 'data.meta' },
            },
            {
                type: 'actions',
                items: [
                    { label: s.overviewOpenDetail, action: 'openDetail', icon: 'chart' },
                ],
            },
        ],
    };
}
/** Build the bound data payload for `overview.cards` (`session-overview`). */
export function buildSessionOverviewCardData(input) {
    const s = getDshGoStrings(input.locale);
    const { summary, currency, usdExchangeRate, live } = input;
    const costReady = summary.costState === 'ready';
    const totalTokens = totalTokensOf(summary.total) + (live?.streaming === true ? live.inFlightOutputTokens : 0);
    const cacheRatio = cacheHitRatioOf(summary.total);
    const cost = costReady
        ? formatCnyCost(summary.totalCost, currency, usdExchangeRate, false)
        : formatCompactTokens(totalTokens);
    const topModel = [...summary.byModel].sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || totalTokensOf(b.totals) - totalTokensOf(a.totals))[0];
    const meta = [
        {
            label: s.overviewTopModel,
            value: topModel !== undefined ? (topModel.model || 'unknown') : '—',
        },
        {
            label: s.overviewCalls,
            value: String(summary.total.requests),
        },
    ];
    if (typeof live?.tokensPerSec === 'number' && live.tokensPerSec > 0) {
        meta.push({
            label: live.streaming ? s.kpiLiveSpeed : s.overviewSpeed,
            value: formatTokenSpeed(live.tokensPerSec),
            ...(live.streaming ? { tone: 'good' } : {}),
        });
    }
    return {
        cost,
        tokens: formatCompactTokens(totalTokens),
        cacheHit: formatPercentRatio(cacheRatio),
        cacheTone: cacheRatio >= 0.5 ? 'good' : 'info',
        meta,
    };
}
//# sourceMappingURL=dock-overview.js.map