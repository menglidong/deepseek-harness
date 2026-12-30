/**
 * Synchronous spending-budget hard-block guard backed by an asynchronously
 * refreshed global monthly snapshot cache. Keeps `llm/stream` waterfall checks
 * strictly synchronous (zero file I/O on the hot path) so exceeded calls throw
 * `LlmError` before `agent-loop` marks the attempt `started`.
 *
 * @module token-usage/budget-guard
 */
import { LlmError } from '@deepseek-ai/dsh-llm';
import { type LoggerLike } from './log.ts';
import { type PricingContext } from './pricing.ts';
import { type BudgetConfig, type BudgetSnapshot, type DisplayCurrency, type PeakRuleOverride, type ProviderBudgetStatus } from './wire.ts';
/** Dependencies injected into {@link BudgetGuard}. */
export interface BudgetGuardDeps {
    /** Reads the data directory currently in force. */
    dir: () => string;
    /** Reads the live effective budget config. */
    config: () => BudgetConfig | undefined;
    /** Reads the active display currency. */
    currency: () => DisplayCurrency;
    /** Reads the active set of provider route keys excluded from billing. */
    excludedCostProviders?: () => ReadonlySet<string>;
    /** Reads the active map of custom provider billing multipliers. */
    providerCostMultipliers?: () => ReadonlyMap<string, number>;
    /** Reads the active user peak-pricing overrides. */
    peakRules?: () => readonly PeakRuleOverride[];
    /** Reads runtime routeKey → canonicalProviderId aliases inferred from provider base URLs. */
    providerPricingAliases?: () => Readonly<Record<string, string>>;
    /** Reads the route key → display name mapping for friendly block messages. */
    providerNames?: () => Promise<Readonly<Record<string, string>>>;
    /** Diagnostic sink; defaults to console. */
    logger?: LoggerLike;
    /** Wall-clock source; defaults to `Date.now`. */
    now?: () => number;
    /** Optional evaluation override for unit tests. */
    evaluate?: () => Promise<BudgetSnapshot | undefined>;
}
/** Verdict returned when a request is synchronously blocked by budget limits. */
export interface BudgetBlockVerdict {
    snapshot: BudgetSnapshot;
    /** Present when the block was triggered by a per-provider cap. */
    provider?: ProviderBudgetStatus;
    message: string;
}
/**
 * Construct a `BUDGET_EXCEEDED` `LlmError` via `LlmError.fromFailure`.
 * @param message - non-empty human-readable block summary.
 */
export declare function createBudgetExceededError(message: string): LlmError;
/**
 * In-memory cache + coalesced asynchronous refresher for the global spending
 * budget snapshot.
 */
export declare class BudgetGuard {
    private readonly deps;
    private readonly logger;
    private readonly now;
    private cached;
    private evaluatingPricing;
    private inflight;
    private rerunRequested;
    private generation;
    constructor(deps: BudgetGuardDeps);
    /** Return the latest cached snapshot (primarily for diagnostics and tests). */
    getSnapshot(): BudgetSnapshot | undefined;
    /** Drop the cached snapshot and invalidate any in-flight refresh result. */
    clear(): void;
    invalidateChangedPricing(context: PricingContext): void;
    /** Wait until any active refresh cycle settles. */
    waitForIdle(): Promise<void>;
    /**
     * Schedule an asynchronous refresh of the cached global budget snapshot.
     * Concurrent calls coalesce into a serialized single-flight loop; errors
     * are logged via `logger.warn` and never thrown.
     */
    scheduleRefresh(): void;
    private runLoop;
    private computeSnapshot;
    /**
     * Synchronously decide whether an outgoing conversation request should be
     * blocked. Always allows providers excluded from cost billing
     * (`excludedCostProviders`), and fails open (`undefined`) when hard-block is
     * disabled, no limit is configured, the cache is missing/stale/cross-day/cross-month,
     * or pricing is unavailable.
     * @param config - latest budget config.
     * @param currency - active display currency.
     * @param nowMs - wall-clock timestamp (defaults to injected `now()`).
     * @param provider - outgoing request provider route key (`options.provider`).
     */
    checkBlock(config: BudgetConfig | undefined, currency: DisplayCurrency, nowMs?: number, provider?: string): BudgetBlockVerdict | undefined;
}
//# sourceMappingURL=budget-guard.d.ts.map