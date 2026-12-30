/**
 * Lightweight read-only agent tool (`token_usage_stats`) allowing models to
 * inspect recorded token usage, billed costs, period-over-period comparisons,
 * spending budget status, optional context health & tool/MCP re-read
 * attribution, prompt-cache expiry observations, and cached provider quotas
 * without touching raw prompts, tool bodies, or API keys.
 *
 * @module token-usage/agent-tool
 */
import { type ToolDefinition } from '@deepseek-ai/dsh-tools';
import { type CacheHitPredictor } from './cache-survival.ts';
import { type LoggerLike } from './log.ts';
import { type PricingContext } from './pricing.ts';
import type { UsageRecord } from './usage-record.ts';
import { type BudgetConfig, type CostedSummary, type DisplayCurrency, type PeakRuleOverride, type QuotaOverviewPayload, type SessionContextHealthSnapshot } from './wire.ts';
/** Canonical name of the read-only usage inspection tool. */
export declare const TOKEN_USAGE_STATS_TOOL_NAME = "token_usage_stats";
/** Dependencies supplied by the plugin host for {@link createTokenUsageStatsTool}. */
export interface TokenUsageToolOptions {
    /** Reads the data directory currently in force. */
    dir: () => string;
    /** Reads the live display currency; defaults to `'CNY'`. */
    currency?: () => DisplayCurrency;
    /** Reads the data directory's provider display-name registry. */
    providerNames?: () => Promise<Readonly<Record<string, string>>>;
    /** Reads the live spending-budget configuration. */
    budgetConfig?: () => BudgetConfig | undefined;
    /** Reads the set of provider route keys excluded from cost billing. */
    excludedCostProviders?: () => ReadonlySet<string>;
    /** Reads the custom billing multipliers per provider route key. */
    providerCostMultipliers?: () => ReadonlyMap<string, number>;
    /** Reads the active user peak-pricing overrides. */
    peakRules?: () => readonly PeakRuleOverride[];
    /** Whether single-session & global context health reporting is enabled. */
    contextHealthEnabled?: () => boolean;
    /** Single-session runtime context health snapshot provider. */
    contextHealth?: (input: {
        sessionId: string;
        records: readonly UsageRecord[];
        pricing: PricingContext;
        currency: DisplayCurrency;
        costState: CostedSummary['costState'];
    }) => Promise<SessionContextHealthSnapshot | undefined>;
    /** Optional read-only provider quota overview reader (never exposes credentials). */
    quotaOverview?: (options?: {
        provider?: string;
    }) => Promise<QuotaOverviewPayload>;
    /** Optional predictor override for `groupBy: 'cache_survival'` (defaults to weighted PAVA). */
    cacheHitPredictor?: CacheHitPredictor;
    /** Clock seam for preset date-range calculation (defaults to `Date.now`). */
    now?: () => number;
    /** Diagnostic sink. */
    logger?: LoggerLike;
}
/**
 * Create the read-only `token_usage_stats` tool definition.
 * @param options - host directory, currency, provider names, budget, context-health, and quota providers.
 * @returns a registry-ready {@link ToolDefinition}.
 */
export declare function createTokenUsageStatsTool(options: TokenUsageToolOptions): ToolDefinition;
//# sourceMappingURL=agent-tool.d.ts.map