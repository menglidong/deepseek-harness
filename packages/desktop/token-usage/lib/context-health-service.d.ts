/**
 * Host-side context health projection service: reads official host projections
 * (`ctx.tokenMeter`, `ctx.sessionProjections`, `ctx.compaction`) with graceful
 * fallback to `ctx.sessionQuery.readSurface` / `ctx.sessionPersistence.load`,
 * caches snapshots by `(sessionId, lastSeq)` in an in-memory LRU (max 50), and
 * persists the 6 scalar rollup fields on request settlement / compaction end.
 *
 * Never recalculates during streaming deltas and never persists tool bodies.
 *
 * @module token-usage/context-health-service
 */
import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import { type ActiveToolResultItem } from './context-health.ts';
import { type CompositionDynamicFacts, type CompositionHeuristicBuckets, type CompositionSystemFacts, type RawToolDefItem } from './context-composition.ts';
import { type LoggerLike } from './log.ts';
import { type PricingContext } from './pricing.ts';
import type { SessionMetaStore } from './session-meta.ts';
import { type UsageRecord } from './usage-record.ts';
import { type ExtractedToolAttributionFacts } from './tool-attribution.ts';
import type { ContextCompositionSnapshot, ContextHealthConfig, ContextHealthRollupSummary, ContextStaticShift, CostState, DisplayCurrency, SessionContextHealthSnapshot } from './wire.ts';
/** Re-exported for callers that estimated surface tokens before the composition engine existed. */
export { estimateHeuristicTokens } from './context-composition.ts';
/** Maximum number of sessions held in the in-memory LRU snapshot cache. */
export declare const CONTEXT_HEALTH_LRU_CAPACITY = 50;
/** Minimal structural shape of a session event for pure log/surface analysis. */
export interface SessionEventLike {
    seq: number;
    type: string;
    time?: number;
    data?: unknown;
    surfaceOp?: 'append' | {
        startSeq: number;
        endSeq: number;
    };
}
/** Optional host projection inputs discovered via feature detection. */
export interface HostProjectionData {
    source: 'official-projection' | 'heuristic-fallback';
    contextWindow?: number;
    activeTokens?: number;
    systemTokens?: number;
    toolsTokens?: number;
    messageTokens?: number;
    outputReserveTokens?: number;
    compactionThresholdRatio?: number;
    compactionHeadroomTokens?: number;
    compactionRetainRatio?: number;
    compactionRetainTokens?: number;
    /** False on DSH 0.4.0+ compaction-basic (trigger formula omits outputReserveTokens). */
    compactionDeductsOutputReserve?: boolean;
    /** Resolved `retainTail` on DSH 0.4.0+ compaction-basic (false uses recent-dialogue quotes instead of verbatim tail). */
    compactionRetainTail?: boolean;
    /** Quote-window fraction on DSH 0.4.0+ when `compactionRetainTail === false`. */
    compactionQuoteRatio?: number;
    /** Quote-token absolute cap on DSH 0.4.0+ when `compactionRetainTail === false`. */
    compactionQuoteTokens?: number;
    /** Per-seq node tokens from `tokenMeter.measure(session).nodes` when available. */
    nodeTokensBySeq?: ReadonlyMap<number, number>;
}
interface ExtractedCompactionFact {
    attemptId: string;
    summarySeq: number;
    endSeq: number;
    compactionTurn: number;
    shadowedTokenCount: number;
    beforePromptTokens: number;
    afterPromptTokens: number;
    subsequentTurns: number;
    summaryOutputTokens?: number;
    preReadFiles: string[];
    postReadFiles: string[];
}
/** Pure intermediate facts extracted from a session's event stream. */
export interface ExtractedSessionContextFacts {
    lastSeq: number;
    activeToolItems: ActiveToolResultItem[];
    compactions: ExtractedCompactionFact[];
    /** Message ids of the first `assistant/message` following a committed compaction or tool-result prune. */
    postRewriteRequestIds: ReadonlySet<string>;
    heuristicBuckets: ContextCompositionSnapshot['buckets'];
    /** Second-level composition facts: integer metadata and sanitized tool names only. */
    compositionFacts: ExtractedCompositionFacts;
    latestPromptTokens: number;
    latestModel?: string;
    latestProvider?: string;
    latestMaxTokens?: number;
    /** Last positive `contextWindow` reported on a durable `request/context` event. */
    latestContextWindow?: number;
    /** Total main assistant requests observed in this session log. */
    mainTurnCount: number;
    /** Sanitized tool invocation & residency span facts for post-fork own events. */
    toolAttribution: ExtractedToolAttributionFacts;
    /** Main-step index of the latest committed `compaction/end`, or null when none. */
    lastCompactionMainTurn: number | null;
    /** Main-step index of the latest `token-usage-context-advisory` injection, or null when none. */
    lastAdvisoryMainTurn: number | null;
    /** Severity of the latest `token-usage-context-advisory` injection, or null when none. */
    lastAdvisoryLevel: 'warn' | 'critical' | null;
    /** Count of `token-usage-context-advisory` injections since the latest committed compaction. */
    advisoriesSinceLastCompaction: number;
}
/** Second-level composition facts of one session's live surface. */
export interface ExtractedCompositionFacts {
    heuristic: CompositionHeuristicBuckets;
    dynamic: CompositionDynamicFacts;
    system: CompositionSystemFacts;
    /** Sanitized per-tool definition weights of the latest `request/header.tools`. */
    toolDefs: readonly RawToolDefItem[];
    /** Latest significant static base / large injection change; absent when none. */
    lastStaticShift?: ContextStaticShift;
}
/**
 * Walk a chronological session event stream to extract active surface buckets,
 * post-compaction surviving tool results, and compaction before/after/page-fault facts.
 * Never retains raw tool output bodies.
 */
export declare function extractSessionContextFacts(sessionId: string, events: readonly SessionEventLike[], nodeTokensBySeq?: ReadonlyMap<number, number>, graceUserTurns?: number): ExtractedSessionContextFacts;
/** Policy-ready live evaluation context for active compaction gating. */
export interface LiveContextHealthPolicyContext {
    snapshot: SessionContextHealthSnapshot;
    activeToolItems: readonly ActiveToolResultItem[];
    mainTurnCount: number;
    lastCompactionMainTurn: number | null;
    lastAdvisoryMainTurn: number | null;
    lastAdvisoryLevel: 'warn' | 'critical' | null;
    advisoriesSinceLastCompaction: number;
    compactionRetainRatio: number;
    compactionRetainTokens?: number;
}
/** Options wiring {@link ContextHealthService} into the host runtime. */
export interface ContextHealthServiceOptions {
    ctx: Context;
    currentDir: () => string;
    currentMeta: () => SessionMetaStore | undefined;
    currency: () => DisplayCurrency;
    config: () => Partial<ContextHealthConfig> | undefined;
    isSessionStreaming: (sessionId: string) => boolean;
    /** Optional persistence sink (delegated to `tokenUsageCore` by the sub-component). */
    persistRollup?: (sessionId: string, summary: ContextHealthRollupSummary) => Promise<void>;
    logger?: LoggerLike;
}
/**
 * Host service owning LRU caching, feature-detected projection reads, and
 * 6-scalar rollup persistence for single-session context health.
 */
export declare class ContextHealthService {
    private readonly options;
    private readonly cache;
    private readonly logger;
    constructor(options: ContextHealthServiceOptions);
    /** Drop cached snapshots (e.g. after data-directory relocation). */
    clear(): void;
    /**
     * Called on settled `assistant/message` or `compaction/end` events (never on
     * streaming deltas). Computes the snapshot, refreshes the LRU, and persists
     * the 6 scalar rollup fields without blocking the event loop.
     */
    onSessionSettled(session: Session, records: readonly UsageRecord[]): Promise<SessionContextHealthSnapshot | undefined>;
    /**
     * Read (or lazily compute and cache) one session's context health snapshot
     * for `fields=session` stats responses. Also backfills lightweight summary
     * scalars into `sessions.json` when this root session has not yet persisted
     * a Step 2A summary, without blocking the HTTP response.
     */
    getSnapshot(input: {
        sessionId: string;
        records: readonly UsageRecord[];
        pricing: PricingContext;
        currency: DisplayCurrency;
        costState: CostState;
    }): Promise<SessionContextHealthSnapshot | undefined>;
    /**
     * Read or compute the policy-ready live context for one root main session
     * (used in `agent/pre-step` after O(1) short-circuit checks pass).
     */
    getLivePolicyContext(input: {
        session: Session;
        records: readonly UsageRecord[];
        pricing: PricingContext;
        currency: DisplayCurrency;
        costState: CostState;
    }): Promise<LiveContextHealthPolicyContext | undefined>;
    /**
     * Pure in-memory evaluation used by the history sync single-pass walk.
     * Reuses the exact Step 1 algorithm without touching disk, live sessions,
     * or the 50-slot real-time LRU cache.
     */
    evaluateHistoricalSession(input: {
        sessionId: string;
        events: readonly SessionEventLike[];
        records: readonly UsageRecord[];
        pricing: PricingContext;
        currency: DisplayCurrency;
        costState: CostState;
        agentPreset?: string;
    }): ContextHealthRollupSummary | null;
    private findLiveSession;
    /** Read compaction policy across live Agent scope, Preset scope/Loader, and Host without requiring a live Session. */
    private readCompactionPolicyOnly;
    private readHostProjection;
    private loadSessionEvents;
    private computeForSession;
    private computeEntryForSession;
    private computeSnapshotFromEvents;
    private persistIfMissingOrStale;
    private persistRollupScalars;
    private touchLru;
    private putLru;
}
//# sourceMappingURL=context-health-service.d.ts.map