/**
 * Bilingual copy, numeric formatting, and quota error localization for the
 * `dsh-go` native UI surfaces.
 *
 * Pure and zero-dependency; safe for both runtime and offline `check.mjs`.
 *
 * @module token-usage/dsh-go/i18n
 */
import type { DisplayCurrency, HealthLevel, QuotaError, QuotaWindow } from '../wire.ts';
export type DshGoLocale = 'zh' | 'en';
export interface DshGoStrings {
    usageTitle: string;
    sessionDetailTitle: string;
    quotaTitle: string;
    tabUsage: string;
    tabQuota: string;
    rangeLabel: string;
    rangeSession: string;
    rangeToday: string;
    range7d: string;
    range30d: string;
    kpiCost: string;
    kpiTokens: string;
    kpiCacheHit: string;
    kpiLiveSpeed: string;
    kpiLastSpeed: string;
    kpiUnpricedHint: string;
    kpiPricingUnavailableHint: string;
    requestsCaption: (count: number) => string;
    dockSessionCost: string;
    dockTodayCost: string;
    dockWeekCost: string;
    dockTotalTokens: string;
    dockOpenSessionDetail: string;
    dockOpenGlobalDetail: string;
    dockDetailTrailing: string;
    overviewTopModel: string;
    overviewCalls: string;
    overviewSpeed: string;
    overviewOpenDetail: string;
    sectionBreakdownTitle: string;
    breakdownInput: string;
    breakdownCacheRead: string;
    breakdownCacheWrite: string;
    breakdownOutput: string;
    breakdownRequests: string;
    breakdownRegion: string;
    regionDomestic: string;
    regionOverseas: string;
    modelsHeading: string;
    modelSubtitle: (tokens: string, requests: number) => string;
    noModelsTitle: string;
    noModelsSubtitle: string;
    actionCopySummary: string;
    actionRefreshQuota: string;
    toastCopied: string;
    toastRefreshed: string;
    toastRefreshFailed: string;
    pendingRefreshing: string;
    healthSummary: (pressurePct: number, level: HealthLevel) => string;
    quotaEmptyTitle: string;
    quotaEmptyMessage: string;
    quotaLoadingTitle: string;
    quotaLoadingMessage: string;
    quotaDisabledTitle: string;
    quotaDisabledMessage: string;
    quotaNoWindows: string;
    quotaBadgeError: string;
    quotaMoreProviders: (omitted: number) => string;
    quotaUpdatedAt: (hhmm: string) => string;
    quotaRemainingPct: (pct: number) => string;
    quotaResetIn: (duration: string) => string;
    quotaResetLabel: (windowLabel: string) => string;
    copyHeader: (rangeLabel: string) => string;
    copyCostLine: (cost: string) => string;
    copyTokensLine: (tokens: string, requests: number, cacheHit: string) => string;
    copyTopModelLine: (model: string, cost: string) => string;
}
/** Resolve a BCP-47 locale tag from `dsh-go` onto `'zh'` or `'en'`. */
export declare function resolveDshGoLocale(locale?: string): DshGoLocale;
/** Fetch the localized string table for `locale`. */
export declare function getDshGoStrings(locale?: string): DshGoStrings;
/** Convert an internal CNY amount to the active display currency. */
export declare function convertCnyToCurrency(cnyAmount: number, currency: DisplayCurrency, usdExchangeRate: number): number;
/** Currency symbol for CNY or USD. */
export declare function currencySymbol(currency: DisplayCurrency): string;
/**
 * Format a monetary value preserving sub-cent precision when positive and tiny
 * (aligned with the web UI's sub-cent precision rules).
 */
export declare function formatDisplayMoney(amount: number, currency: DisplayCurrency, compact?: boolean): string;
/** Format a CNY-denominated cost directly in the active display currency. */
export declare function formatCnyCost(cnyAmount: number, currency: DisplayCurrency, usdExchangeRate: number, compact?: boolean): string;
/** Format a raw balance amount in its own unit (`cny` / `usd`). */
export declare function formatBalanceAmount(value: number, unit?: 'usd' | 'cny'): string;
/** Compact token formatting (`980`, `12.4K`, `2.31M`, `1.05B`). */
export declare function formatCompactTokens(tokens: number): string;
/** Format output throughput (`109 tok/s`, `4.2 tok/s`). */
export declare function formatTokenSpeed(tokensPerSec: number): string;
/** Format a 0..1 ratio as an integer percentage (`74%`). */
export declare function formatPercentRatio(ratio: number): string;
/** Format local `HH:mm` clock timestamp. */
export declare function formatClockHm(ts: number): string;
/** Format a reset timestamp as a compact countdown (`1h 20m` / `3 小时`). */
export declare function formatResetRemaining(resetAt: number, nowMs: number, locale?: string): string | undefined;
/** Human-readable quota window label. */
export declare function quotaWindowLabel(window: QuotaWindow, locale?: string): string;
/**
 * Localized, safe error message for a failed provider quota lookup.
 * Never exposes raw credentials or internal stack traces.
 */
export declare function quotaErrorText(error: QuotaError, locale?: string): string;
//# sourceMappingURL=i18n.d.ts.map