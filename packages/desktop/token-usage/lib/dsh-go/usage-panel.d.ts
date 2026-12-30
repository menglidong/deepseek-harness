/**
 * Pure View v2 builder and data formatter for `usage-panel`:
 * - Inside a conversation (`scope.sessionId` present): renders a focused
 *   "Chat Usage Details" sheet (no today/7d/30d switcher, no provider quotas).
 * - From global "All features" (no `scope.sessionId`): renders a two-tab
 *   global dashboard (`Usage` with Today/7d/30d + dynamic sparkline + `Quotas`
 *   with progress rings & deferred refresh).
 *
 * @module token-usage/dsh-go/usage-panel
 */
import type { CostedSummary, DisplayCurrency, QuotaOverviewPayload, SessionContextHealthSnapshot, UsageTotals } from '../wire.ts';
import type { DshGoCaps, DshGoKeyValueItem, DshGoListItem, DshGoScope, DshGoViewNode } from './types.ts';
export type UsagePanelRange = 'session' | 'today' | '7d' | '30d';
export interface UsagePanelViewOptions {
    includeHealth?: boolean;
    quotaOverview?: QuotaOverviewPayload;
}
export interface UsagePanelTrendBucket {
    key: string;
    costCny: number;
    tokens: number;
}
export interface UsagePanelDataInput {
    range: UsagePanelRange;
    summary: CostedSummary;
    currency: DisplayCurrency;
    usdExchangeRate: number;
    locale?: string;
    now?: () => Date;
    contextHealth?: SessionContextHealthSnapshot;
    /** Live or most recent output speed for session detail display. */
    speedTokensPerSec?: number;
    streaming?: boolean;
    inFlightOutputTokens?: number;
}
export interface UsagePanelData {
    range: UsagePanelRange;
    kpi: {
        cost: string;
        costCaption: string;
        tokens: string;
        requestsCaption: string;
        cacheHit: string;
        cacheTone: 'good' | 'info';
    };
    trendValues: number[];
    health?: {
        text: string;
        tone: 'good' | 'warn' | 'bad';
    };
    breakdown: DshGoKeyValueItem[];
    models: DshGoListItem[];
}
/** Check whether the client advertises a specific View v2 component. */
export declare function supportsComponent(caps: DshGoCaps | undefined, name: string): boolean;
/** Resolve the default range for a scope (`session` inside a chat, else `today`). */
export declare function defaultUsageRange(scope: DshGoScope): UsagePanelRange;
/** Validate and clamp a requested range against the active scope. */
export declare function normalizeUsageRange(raw: unknown, scope: DshGoScope): UsagePanelRange;
/** Sum all token buckets in {@link UsageTotals}. */
export declare function totalTokensOf(totals: UsageTotals): number;
/** Cache hit ratio across total input tokens (`cacheRead / (input + cacheRead + cacheWrite)`). */
export declare function cacheHitRatioOf(totals: UsageTotals): number;
/**
 * Build the usage content nodes bound under `data.usage.*`.
 * - `mode === 'session'`: omits range switcher, keeps view focused on the current chat.
 * - `mode === 'global'`: shows Today / 7d / 30d segmented range switcher.
 */
export declare function buildUsageTabChildren(scope: DshGoScope, caps?: DshGoCaps, options?: {
    includeHealth?: boolean;
}): DshGoViewNode[];
/**
 * Build the View v2 tree for `usage-panel`:
 * - Session scope (`scope.sessionId` set): clean single-purpose chat usage details.
 * - Global scope (no `scope.sessionId`): two-tab global usage + provider quotas.
 */
export declare function buildUsagePanelView(scope: DshGoScope, caps?: DshGoCaps, options?: UsagePanelViewOptions): DshGoViewNode;
/**
 * Build range-matched trend buckets (2..30 points) so `metric.trend` updates
 * dynamically across `session`, `today`, `7d`, and `30d`.
 */
export declare function buildRangeTrendBuckets(range: UsagePanelRange, summary: Pick<CostedSummary, 'byDay' | 'byHour'>, now?: () => Date): UsagePanelTrendBucket[];
/** Build the data payload bound into `data.usage.*`. */
export declare function buildUsagePanelData(input: UsagePanelDataInput): UsagePanelData;
/** Format a clean plain-text summary for the `copy` panel action. */
export declare function buildUsageCopySummary(input: UsagePanelDataInput): string;
//# sourceMappingURL=usage-panel.d.ts.map