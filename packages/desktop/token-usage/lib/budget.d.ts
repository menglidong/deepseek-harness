/**
 * Pure spending-budget validation, period evaluation, and synchronous
 * reconfiguration helpers. Zero Node I/O so both host routes/guards and
 * tests share one deterministic implementation.
 *
 * @module token-usage/budget
 */
import { type BudgetConfig, type BudgetPeriodKind, type BudgetSnapshot, type CostState, type DisplayCurrency, type ProviderBudgetConfig, type UsageDayRow } from './wire.ts';
/** One same-period, same-currency conflict where a provider limit exceeds the global limit. */
export interface ProviderLimitConflict {
    provider: string;
    period: BudgetPeriodKind;
    currency: DisplayCurrency;
    providerLimit: number;
    globalLimit: number;
}
/**
 * Find all same-period, same-currency limits in `config.providers` that exceed
 * the configured global limit (`0` or omitted global limit imposes no cap).
 */
export declare function findProviderBudgetExceedances(config: BudgetConfig | undefined): readonly ProviderLimitConflict[];
/**
 * Validate a raw `budget` config object, rejecting unknown keys, out-of-range
 * or wrongly typed fields, and per-provider limits exceeding the global limit
 * of the same period and currency. `0` is valid for limits and disables the cap.
 * @param value - raw config value (after volatile unwrap).
 */
export declare function validateBudgetConfig(value: unknown): void;
/**
 * Resolve the configured positive limit for `(period, currency)`.
 * Returns `undefined` when absent, `0`, or non-positive/non-finite.
 * @param budget - optional budget configuration.
 * @param period - `'daily'` or `'monthly'`.
 * @param currency - active display currency (`'CNY'` or `'USD'`).
 */
export declare function resolveBudgetLimit(budget: BudgetConfig | undefined, period: BudgetPeriodKind, currency: DisplayCurrency): number | undefined;
/**
 * Whether at least one period (`daily` or `monthly`) has a positive limit
 * configured for `currency`.
 * @param budget - optional budget configuration.
 * @param currency - active display currency.
 */
export declare function hasConfiguredBudget(budget: BudgetConfig | undefined, currency: DisplayCurrency): boolean;
/**
 * Resolve the positive limit for one provider's `(period, currency)`.
 */
export declare function resolveProviderBudgetLimit(budget: BudgetConfig | undefined, provider: string, period: BudgetPeriodKind, currency: DisplayCurrency): number | undefined;
/**
 * Whether `provider` has at least one positive limit configured for `currency`.
 */
export declare function hasProviderConfiguredBudget(budget: BudgetConfig | undefined, provider: string, currency: DisplayCurrency): boolean;
/**
 * Sorted list of provider route keys that have at least one positive limit
 * configured for `currency`.
 */
export declare function configuredBudgetProviders(budget: BudgetConfig | undefined, currency: DisplayCurrency): string[];
/**
 * Whether either the global budget or at least one provider budget has a
 * positive limit configured for `currency`.
 */
export declare function hasAnyConfiguredBudget(budget: BudgetConfig | undefined, currency: DisplayCurrency): boolean;
/**
 * Resolve effective `hardBlock` for a provider entry, inheriting top-level
 * `budget.hardBlock` when the provider override is omitted.
 */
export declare function resolveProviderHardBlock(budget: BudgetConfig | undefined, providerCfg: ProviderBudgetConfig | undefined): boolean;
/**
 * Whether hard-block enforcement is active on the global budget or at least
 * one provider budget configured for `currency`.
 */
export declare function hasAnyHardBlockEnabled(budget: BudgetConfig | undefined, currency: DisplayCurrency): boolean;
/**
 * Format local calendar day (`YYYY-MM-DD`) and month (`YYYY-MM`) keys for
 * `nowMs`, matching `dayKey()` in `src/stats.ts`.
 * @param nowMs - wall-clock timestamp in epoch milliseconds.
 */
export declare function localDayAndMonthKeys(nowMs: number): {
    day: string;
    month: string;
};
/** Input to {@link evaluateBudgetSnapshot}. */
export interface EvaluateBudgetInput {
    config: BudgetConfig | undefined;
    currency: DisplayCurrency;
    costState: CostState;
    usdExchangeRate: number;
    byDay: readonly UsageDayRow[];
    nowMs?: number;
    /** Per-provider day cost in RMB (optional, required for provider daily caps). */
    providerDailyCostRmb?: ReadonlyMap<string, number>;
    /** Per-provider month-to-date cost in RMB (optional, required for provider monthly caps). */
    providerMonthlyCostRmb?: ReadonlyMap<string, number>;
    /** Active set of provider route keys excluded from billing. */
    excludedCostProviders?: ReadonlySet<string>;
    /** Optional route key → display name mapping. */
    providerNames?: Readonly<Record<string, string>>;
}
/**
 * Evaluate the global and per-provider spending budget snapshot.
 * Returns `undefined` when neither the global budget nor any provider has a
 * positive limit configured for `currency`.
 * When `costState !== 'ready'`, keeps `costReady: false` and `blocked: false`
 * (fail-open).
 * @param input - config, display currency, cost readiness, FX rate, and day/provider rows.
 */
export declare function evaluateBudgetSnapshot(input: EvaluateBudgetInput): BudgetSnapshot | undefined;
/** Result of partial synchronous re-evaluation against updated budget config. */
export interface ReapplyBudgetResult {
    /** Re-evaluated snapshot containing all cached global and provider periods. */
    snapshot: BudgetSnapshot;
    /** True when the updated config enables at least one period or provider missing from cache. */
    needsRefresh: boolean;
}
/**
 * Synchronously re-evaluate as many periods and providers from a cached
 * {@link BudgetSnapshot} as possible against updated `nextConfig`, reusing
 * cached `spent` amounts for the same currency and current period keys.
 *
 * Unlike {@link reapplyBudgetConfig}, newly added providers or periods that are
 * missing from `snapshot` do not discard already-cached global or provider
 * statuses; instead, `needsRefresh` is set to `true` so the caller can trigger
 * an asynchronous refresh while continuing to enforce cached hard-blocks.
 *
 * Returns `undefined` when pricing was not ready, a cached period key has
 * expired, `nextConfig` has no positive limits for `snapshot.currency`, or no
 * configured period can be evaluated from `snapshot`.
 * @param snapshot - previously evaluated snapshot.
 * @param nextConfig - latest budget configuration.
 * @param nowMs - wall-clock timestamp (defaults to `Date.now()`).
 */
export declare function reapplyBudgetConfigPartial(snapshot: BudgetSnapshot, nextConfig: BudgetConfig | undefined, nowMs?: number): ReapplyBudgetResult | undefined;
/**
 * Synchronously re-evaluate a cached {@link BudgetSnapshot} against updated
 * `nextConfig` using the cached `spent` amounts for the same currency and
 * current period keys. Returns `undefined` (fail-open) if pricing was not
 * ready, a period key has expired, `nextConfig` has no positive limits for
 * `snapshot.currency`, or `nextConfig` enables a global/provider period whose
 * `spent` is missing from `snapshot`.
 * @param snapshot - previously evaluated snapshot.
 * @param nextConfig - latest budget configuration.
 * @param nowMs - wall-clock timestamp (defaults to `Date.now()`).
 */
export declare function reapplyBudgetConfig(snapshot: BudgetSnapshot, nextConfig: BudgetConfig | undefined, nowMs?: number): BudgetSnapshot | undefined;
/**
 * Format a concise user-facing error message listing each exceeded period
 * (`今日` / `本月`), spent vs. limit amounts, percentage, and recovery hint.
 * When `provider` is passed, attributes the block to that provider and reminds
 * the user they can switch to another provider.
 * @param snapshot - evaluated budget snapshot (or one provider status).
 * @param options - optional provider attribution for per-provider blocks.
 */
export declare function formatBudgetExceededMessage(snapshot: Pick<BudgetSnapshot, 'currency' | 'periods'>, options?: {
    provider?: string;
    providerDisplayName?: string;
}): string;
//# sourceMappingURL=budget.d.ts.map