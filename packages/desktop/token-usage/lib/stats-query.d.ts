/**
 * Shared stats query, filtering, and project-attribution helpers reused by
 * `/token-usage/stats`, `/token-usage/export`, and the `token_usage_stats`
 * agent tool so all three read paths share identical definitions.
 *
 * @module token-usage/stats-query
 */
import { type LoggerLike } from './log.ts';
import { type PricingContext } from './pricing.ts';
import { SessionMetaStore } from './session-meta.ts';
import { type RateResolver, type SessionMetaEntry } from './stats.ts';
import { type UsageRecord } from './usage-record.ts';
import { type AvailableProviderOption, type ChildGroup, type CostedSummary, type PeakRuleOverride, type PeriodCompareMode, type PeriodComparison, type StatsScope, type TokenSummary, type UsageHeatmapDay, type UsageSessionRow } from './wire.ts';
/** Whether a day key identifies a real Gregorian calendar day. */
export declare function isRealCalendarDay(day: string): boolean;
/** Sentinel query value representing sessions without a working directory. */
export declare const UNTITLED_PROJECT_KEY = "__untitled__";
/**
 * Whether every present day key is a real Gregorian day and ordered (`from <= to`).
 * @param from - optional inclusive start day key.
 * @param to - optional inclusive end day key.
 * @returns true when all present bounds are valid and ordered.
 */
export declare function isValidDayRange(from: string | undefined, to: string | undefined): boolean;
/**
 * Create a per-directory cached {@link SessionMetaStore} lookup so repeated
 * queries avoid re-parsing unchanged `sessions.json` files.
 * @param logger - diagnostic sink.
 * @returns lookup function keyed by data directory.
 */
export declare function createMetaStoreReader(logger?: LoggerLike): (dataDir: string) => SessionMetaStore;
/**
 * Build the per-record rate resolver from a loaded {@link PricingContext}.
 * @param context - loaded pricing feed and alias map.
 * @returns rate resolver passed to {@link buildSummary} and {@link summarizeRecords}.
 */
export declare function createPricingRateResolver(context: PricingContext): RateResolver;
/**
 * Resolve the project bucket name (directory tail after worktree folding, or `''`
 * when no `cwd` is recorded) for one session via its subagent lineage root.
 * @param sessionId - session id to attribute.
 * @param parentOf - child-to-parent lineage index from {@link buildLineageIndex}.
 * @param meta - session metadata map.
 * @returns project bucket key (`''` for unattributed sessions).
 */
export declare function sessionProjectName(sessionId: string, parentOf: ReadonlyMap<string, string>, meta: ReadonlyMap<string, SessionMetaEntry>): string;
/**
 * Resolve every session id (root + subagent descendants) belonging to `projectKey`.
 * @param projectKey - directory tail or {@link UNTITLED_PROJECT_KEY}.
 * @param meta - session metadata map.
 * @param bySession - whole-log session cells.
 * @param allRecords - optional raw records to discover sessions absent from `meta` / `bySession`.
 * @returns deduplicated list of matching session ids.
 */
export declare function resolveProjectSessionIds(projectKey: string, meta: ReadonlyMap<string, SessionMetaEntry>, bySession: readonly UsageSessionRow[], allRecords?: readonly UsageRecord[]): string[];
/** Throw when `signal` has been aborted. */
export declare function throwIfAborted(signal: AbortSignal | undefined): void;
/** Input options for {@link loadCostedStats}. */
export interface LoadCostedStatsOptions {
    dataDir: string;
    isCurrentDir: () => boolean;
    metaStoreOf: (dataDir: string) => SessionMetaStore;
    from?: string;
    to?: string;
    /** Optional alignment strategy for `periodComparison` (defaults to `'contiguous'`). */
    compare?: PeriodCompareMode;
    model?: string;
    provider?: string;
    project?: string;
    root?: string;
    scope?: StatsScope;
    includeChildren?: boolean;
    sessionIds?: readonly string[];
    childGroups?: readonly ChildGroup[];
    needAllRecords?: boolean;
    excludedCostProviders?: ReadonlySet<string>;
    providerCostMultipliers?: ReadonlyMap<string, number>;
    peakRules?: readonly PeakRuleOverride[];
    /** Runtime routeKey → canonicalProviderId aliases inferred from provider base URLs. */
    providerPricingAliases?: Readonly<Record<string, string>>;
    /** Whether to compute multi-week `heatmapDays` for whole-scope views (default `true`). */
    includeHeatmap?: boolean;
    /** Whether to compute `periodComparison` for bounded whole-scope ranges (default `true`). */
    includeComparison?: boolean;
    /** Anchor wall-clock timestamp so rollup day boundary matches caller's budget/date evaluation. */
    nowMs?: number;
    logger?: LoggerLike;
    signal?: AbortSignal;
}
/** Resolved costed stats bundle produced by {@link loadCostedStats}. */
export interface LoadedCostedStats {
    dataDir: string;
    meta: Map<string, SessionMetaEntry>;
    context: PricingContext;
    resolve: RateResolver;
    whole: TokenSummary & {
        dataDir: string;
        costState?: CostedSummary['costState'];
        contextHealthBySession?: Record<string, import('./wire.ts').ContextHealthRollupSummary>;
    };
    summary: CostedSummary;
    /** Provider filter options ordered by pre-provider-filter token usage descending. */
    availableProviders: AvailableProviderOption[];
    sessionIds: readonly string[];
    childGroups: readonly ChildGroup[];
    allRecords: UsageRecord[] | undefined;
    scoped: UsageRecord[] | undefined;
    projectSessionIds: readonly string[] | undefined;
    /** Multi-week daily activity matrix for whole-scope stats views. */
    heatmapDays: UsageHeatmapDay[] | undefined;
    /** Inclusive right-end local day (`YYYY-MM-DD`) of `heatmapDays`. */
    heatmapEndDay: string | undefined;
    /** Equal-length previous-period comparison for bounded whole-scope ranges. */
    periodComparison: PeriodComparison | undefined;
}
/** Lightweight stats context for `fields=alerts`: skips filtered summary & cost attachment. */
export interface LoadedAlertsStatsBase {
    dataDir: string;
    meta: Map<string, SessionMetaEntry>;
    context: PricingContext;
    resolve: RateResolver;
    whole: TokenSummary & {
        dataDir: string;
        costState?: CostedSummary['costState'];
        contextHealthBySession?: Record<string, import('./wire.ts').ContextHealthRollupSummary>;
    };
    sessionIds: readonly string[];
    childGroups: readonly ChildGroup[];
    allRecords: UsageRecord[] | undefined;
    scoped: UsageRecord[] | undefined;
}
/**
 * Load metadata, pricing context, cached usage records, and whole rollup
 * without running filtered summary folding or `attachCosts` (used by the
 * lightweight `fields=alerts` fast path and reused by {@link loadCostedStats}).
 */
export declare function loadAlertsStatsBase(options: LoadCostedStatsOptions): Promise<LoadedAlertsStatsBase>;
/**
 * Load metadata, pricing context, raw/rollup usage, apply scope/project/date/model/provider
 * filters, and attach costs using the canonical stats-route semantics.
 * @param options - query and cancellation options.
 * @returns resolved metadata, pricing context, whole summary, and filtered costed summary.
 */
export declare function loadCostedStats(options: LoadCostedStatsOptions): Promise<LoadedCostedStats>;
//# sourceMappingURL=stats-query.d.ts.map