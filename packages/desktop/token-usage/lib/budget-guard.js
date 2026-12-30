/**
 * Synchronous spending-budget hard-block guard backed by an asynchronously
 * refreshed global monthly snapshot cache. Keeps `llm/stream` waterfall checks
 * strictly synchronous (zero file I/O on the hot path) so exceeded calls throw
 * `LlmError` before `agent-loop` marks the attempt `started`.
 *
 * @module token-usage/budget-guard
 */
import { LlmError } from '@deepseek-ai/dsh-llm';
import { formatBudgetExceededMessage, hasAnyConfiguredBudget, hasAnyHardBlockEnabled, localDayAndMonthKeys, reapplyBudgetConfigPartial, } from "./budget.js";
import { evaluateGlobalBudget } from "./budget-summary.js";
import { consoleLogger } from "./log.js";
import { readPricingContext } from "./pricing.js";
import { createPricingRateResolver } from "./stats-query.js";
import { buildSummary } from "./stats.js";
import { BUDGET_EXCEEDED_CODE, isProviderCostExcluded, } from "./wire.js";
/**
 * Construct a `BUDGET_EXCEEDED` `LlmError` via `LlmError.fromFailure`.
 * @param message - non-empty human-readable block summary.
 */
export function createBudgetExceededError(message) {
    const text = message.trim() !== '' ? message : '消费已达预算上限，请调整预算设置后重试。';
    return LlmError.fromFailure({ code: BUDGET_EXCEEDED_CODE, message: text });
}
/**
 * In-memory cache + coalesced asynchronous refresher for the global spending
 * budget snapshot.
 */
export class BudgetGuard {
    deps;
    logger;
    now;
    cached;
    evaluatingPricing;
    inflight;
    rerunRequested = false;
    generation = 0;
    constructor(deps) {
        this.deps = deps;
        this.logger = deps.logger ?? consoleLogger;
        this.now = deps.now ?? Date.now;
    }
    /** Return the latest cached snapshot (primarily for diagnostics and tests). */
    getSnapshot() {
        return this.cached?.snapshot;
    }
    /** Drop the cached snapshot and invalidate any in-flight refresh result. */
    clear() {
        this.generation += 1;
        this.cached = undefined;
    }
    invalidateChangedPricing(context) {
        const changed = (pricing) => pricing !== undefined
            && (pricing.fingerprint !== context.fingerprint
                || (pricing.currency === 'USD' && pricing.usdExchangeRate !== context.usdExchangeRate));
        if (changed(this.cached?.pricing)) {
            this.clear();
        }
        else if (changed(this.evaluatingPricing)) {
            this.generation += 1;
        }
    }
    /** Wait until any active refresh cycle settles. */
    waitForIdle() {
        return this.inflight ?? Promise.resolve();
    }
    /**
     * Schedule an asynchronous refresh of the cached global budget snapshot.
     * Concurrent calls coalesce into a serialized single-flight loop; errors
     * are logged via `logger.warn` and never thrown.
     */
    scheduleRefresh() {
        if (this.inflight !== undefined) {
            this.rerunRequested = true;
            return;
        }
        this.inflight = Promise.resolve().then(() => this.runLoop());
    }
    async runLoop() {
        try {
            do {
                this.rerunRequested = false;
                const gen = this.generation;
                try {
                    const nowMs = this.now();
                    const next = this.deps.evaluate !== undefined
                        ? await this.deps.evaluate()
                        : await this.computeSnapshot(nowMs);
                    if (this.generation === gen) {
                        this.cached = next === undefined ? undefined : {
                            snapshot: next,
                            day: localDayAndMonthKeys(nowMs).day,
                            pricing: this.evaluatingPricing,
                        };
                    }
                }
                catch (error) {
                    this.logger.warn('[token-usage] budget snapshot refresh failed:', error instanceof Error ? error.message : String(error));
                }
                finally {
                    this.evaluatingPricing = undefined;
                }
            } while (this.rerunRequested);
        }
        finally {
            this.inflight = undefined;
        }
    }
    async computeSnapshot(nowMs) {
        const config = this.deps.config();
        const currency = this.deps.currency();
        if (!hasAnyConfiguredBudget(config, currency))
            return undefined;
        const dataDir = this.deps.dir();
        const excludedCostProviders = this.deps.excludedCostProviders?.();
        const providerCostMultipliers = this.deps.providerCostMultipliers?.();
        const peakRules = this.deps.peakRules?.();
        const providerPricingAliases = this.deps.providerPricingAliases?.();
        const [context, providerNames] = await Promise.all([
            readPricingContext(dataDir, this.logger, peakRules, providerPricingAliases),
            this.deps.providerNames !== undefined
                ? this.deps.providerNames().catch(() => undefined)
                : Promise.resolve(undefined),
        ]);
        this.evaluatingPricing = { fingerprint: context.fingerprint, usdExchangeRate: context.usdExchangeRate, currency };
        const whole = await buildSummary(dataDir, () => new Date(nowMs), createPricingRateResolver(context), this.logger, {
            fingerprint: context.fingerprint,
            isCurrent: async () => this.deps.dir() === dataDir
                && (await readPricingContext(dataDir, this.logger, this.deps.peakRules?.(), this.deps.providerPricingAliases?.())).fingerprint === context.fingerprint,
        });
        return evaluateGlobalBudget(whole, context, config, currency, nowMs, excludedCostProviders, providerNames, providerCostMultipliers);
    }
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
    checkBlock(config, currency, nowMs = this.now(), provider) {
        if (isProviderCostExcluded(provider, this.deps.excludedCostProviders?.())) {
            return undefined;
        }
        if (!hasAnyHardBlockEnabled(config, currency)) {
            return undefined;
        }
        const cached = this.cached;
        if (cached === undefined || cached.snapshot.currency !== currency || cached.day !== localDayAndMonthKeys(nowMs).day) {
            this.scheduleRefresh();
            return undefined;
        }
        if (!cached.snapshot.costReady) {
            return undefined;
        }
        const reapplied = reapplyBudgetConfigPartial(cached.snapshot, config, nowMs);
        if (reapplied === undefined) {
            this.scheduleRefresh();
            return undefined;
        }
        if (reapplied.needsRefresh) {
            this.scheduleRefresh();
        }
        const effective = reapplied.snapshot;
        if (provider !== undefined && provider !== '') {
            const providerStatus = effective.providers?.find(item => item.provider === provider);
            if (providerStatus !== undefined && providerStatus.blocked) {
                return {
                    snapshot: effective,
                    provider: providerStatus,
                    message: formatBudgetExceededMessage({ currency: effective.currency, periods: providerStatus.periods }, {
                        provider,
                        ...(providerStatus.displayName !== undefined ? { providerDisplayName: providerStatus.displayName } : {}),
                    }),
                };
            }
        }
        if (effective.blocked) {
            return {
                snapshot: effective,
                message: formatBudgetExceededMessage(effective),
            };
        }
        return undefined;
    }
}
//# sourceMappingURL=budget-guard.js.map