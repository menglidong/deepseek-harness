/**
 * Pure orthogonal single-session context health diagnostic engine (ADR-0001).
 *
 * Evaluates three independent axes — Prefix Locality, Working-Set Rot (default
 * tau=3 user turns), and Effective Pressure & Compaction Break-Even (N_be) —
 * then applies the four-step ordered aggregation (axis evaluation -> worst-axis
 * -> high-pressure × locality multiplicative upgrade -> materiality gate). Zero
 * I/O and zero side effects, so unit tests and the host projection service
 * share one deterministic implementation.
 *
 * @module token-usage/context-health
 */
import type { ContextCompositionSnapshot, ContextHealthConfig, ContextHealthRollupSummary, ModelSwitchSegment, SessionContextHealthSnapshot, SessionToolAttributionSnapshot } from './wire.ts';
/** Allowed bounds for the working-set grace window `tau` (user conversation turns). */
export declare const WORKING_SET_GRACE_MIN = 1;
export declare const WORKING_SET_GRACE_MAX = 10;
/** Maximum over-age tool result metadata items returned in the snapshot (UI shows top 3 by default with expand). */
export declare const MAX_STALE_TOOL_ITEMS = 10;
/** Idle gap beyond which a cache miss is treated as natural server TTL expiry rather than prefix instability. */
export declare const CACHE_IDLE_EXPIRY_MS: number;
/** Default intra-turn step-age rot clock parameters (shared with active-compaction gating). */
export declare const DEFAULT_INTRA_TURN_STEP_AGE_TURNS = 10;
export declare const DEFAULT_INTRA_TURN_MIN_ITEM_TOKENS = 500;
export declare const DEFAULT_INTRA_TURN_WARN_RATIO = 0.45;
export declare const DEFAULT_INTRA_TURN_CRITICAL_RATIO = 0.65;
/** Fully resolved {@link ContextHealthConfig} with validated dual-clock defaults. */
export interface ResolvedContextHealthConfig extends ContextHealthConfig {
    intraTurnStepAgeTurns: number;
    intraTurnMinItemTokens: number;
    intraTurnWarnRatio: number;
    intraTurnCriticalRatio: number;
}
/** Default ADR-0001 thresholds. */
export declare const DEFAULT_CONTEXT_HEALTH_CONFIG: ResolvedContextHealthConfig;
/** Default compaction policy values aligned with `@deepseek-ai/dsh-compaction-basic` (DSH 0.2 / 0.3). */
export declare const DEFAULT_COMPACTION_THRESHOLD_RATIO = 0.8;
export declare const DEFAULT_COMPACTION_HEADROOM_TOKENS = 65536;
export declare const DEFAULT_COMPACTION_RETAIN_RATIO = 0.16;
/** Default compaction policy values aligned with `@deepseek-ai/dsh-compaction-basic` (DSH 0.4.0+). */
export declare const DSH_0_4_COMPACTION_THRESHOLD_RATIO = 0.9;
export declare const DSH_0_4_COMPACTION_HEADROOM_TOKENS = 32768;
export declare const DSH_0_4_COMPACTION_QUOTE_RATIO = 0.16;
export declare const DSH_0_4_COMPACTION_QUOTE_TOKENS = 32768;
/**
 * Feature probe for `@deepseek-ai/dsh-compaction-basic` v0.4.0+ configs.
 * DSH 0.4.0 always materializes `minSummaryTokens`, `retainTail`, `quoteRatio`,
 * and `quoteTokens` on its resolved config (and accepts `retainTail` /
 * `quoteRatio` / `quoteTokens` on `modelPolicies`), whereas DSH 0.2/0.3 never
 * expose any of those keys.
 */
export declare function isV04CompactionConfig(raw: unknown): boolean;
/** Per-million-token prices already converted into the snapshot's display currency. */
export interface ContextHealthUnitRates {
    inputPerM: number;
    outputPerM: number;
    cacheReadPerM: number;
    cacheWritePerM?: number;
}
/** One chronological main-conversation request sample for locality and growth calculation. */
export interface ContextHealthTurnSample {
    /** Unix timestamp (ms) of the request; used to exclude >5 min idle TTL expirations from cache-miss waste. */
    time?: number;
    /** Total prompt tokens of this request (input + cacheRead + cacheWrite). */
    promptTokens: number;
    /** Uncached input tokens. */
    inputTokens: number;
    /** Cache-read input tokens; undefined when the provider did not report cache reads. */
    cacheReadTokens?: number;
    /** Cache-write input tokens; optional. */
    cacheWriteTokens?: number;
    /** Provider route key (used for switch detection). */
    provider?: string;
    /** Effective model id (used for switch detection). */
    model: string;
    /** True when this turn is the first main request after a compaction/end event. */
    afterCompaction?: boolean;
    /** Per-turn unit rates in snapshot currency; falls back to `activeRates` when omitted. */
    rates?: ContextHealthUnitRates | null;
}
/** One surviving tool result in the active surface after the latest compaction/end. */
export interface ActiveToolResultItem {
    /** Durable tool-call identifier when recorded on the surface event. */
    callId?: string;
    /** Durable session event sequence number for client history paging before Trajectory focus. */
    seq?: number;
    toolName: string;
    /** Raw target descriptor (file path, command, pattern); sanitized & truncated to 180 chars. */
    targetSummary: string;
    estimatedTokens: number;
    /** Number of main model requests elapsed since this result entered the surface. */
    stayedTurns: number;
    /**
     * Number of real user conversation turns (`user/message`) elapsed since this result entered.
     * When present, working-set grace (`tau`) is evaluated in user turns instead of raw model steps.
     */
    stayedUserTurns?: number;
    /**
     * Exact number of main model requests that ran after this result left the user-turn grace window.
     * Used for re-read cost accounting when `stayedUserTurns` is supplied.
     */
    overAgeRequests?: number;
}
/** One completed compaction event with before/after prompt sizes and read-file sets. */
export interface CompactionEventSample {
    attemptId: string;
    beforePromptTokens: number;
    afterPromptTokens: number;
    subsequentTurns: number;
    compactionCallCost: number | null;
    cacheReadUnitPricePerM: number | null;
    /** Output tokens produced by the summarization call (improves N_be summary estimate). */
    summaryOutputTokens?: number;
    /** File paths read by read-only tools in the 10 turns before this compaction. */
    preReadFiles?: readonly string[];
    /** File paths read by read-only tools in the first 3 turns after this compaction. */
    postReadFiles?: readonly string[];
}
/** Complete input for {@link computeSessionContextHealth}. */
export interface ComputeSessionContextHealthInput {
    sessionId: string;
    computedAt: number;
    lastSeq: number;
    isStreamingStale: boolean;
    currency: 'CNY' | 'USD' | null;
    pricingReliable: boolean;
    /** Total session billed cost in snapshot currency; null when unpriced. */
    sessionTotalCost: number | null;
    /** Cost attributed to failed/retried attempts in snapshot currency; null when unpriced. */
    failedRetryCost: number | null;
    /** Current active model's unit rates in snapshot currency; null when unpriced. */
    activeRates: ContextHealthUnitRates | null;
    composition: ContextCompositionSnapshot;
    /** Effective `retainRatio` from dsh-compaction-basic (default 0.16). */
    compactionRetainRatio?: number;
    /** Explicit absolute `retainTokens` from dsh-compaction-basic (overrides `compactionRetainRatio` when present). */
    compactionRetainTokens?: number;
    mainTurns: readonly ContextHealthTurnSample[];
    activeToolItems: readonly ActiveToolResultItem[];
    compactions: readonly CompactionEventSample[];
    config?: Partial<ContextHealthConfig>;
    /** Optional sanitized tool & MCP consumption attribution computed alongside surface extraction. */
    toolAttribution?: SessionToolAttributionSnapshot;
}
/**
 * Resolve partial user config into a validated {@link ContextHealthConfig},
 * clamping `workingSetGraceTurns` to `[1, 10]`.
 * @param partial - optional overrides from plugin config.
 * @returns normalized thresholds.
 */
export declare function resolveContextHealthConfig(partial?: Partial<ContextHealthConfig>): ResolvedContextHealthConfig;
/** Detailed step-by-step breakdown of how `compactionTriggerTokens` is derived. */
export interface CompactionTriggerBreakdown {
    /** Sanitized model context window W (>= 1). */
    windowTokens: number;
    /** Sanitized threshold ratio in (0, 1]. */
    thresholdRatio: number;
    /** Sanitized output completion reserve (maxTokens >= 0). */
    outputReserveTokens: number;
    /** Whether `outputReserveTokens` is subtracted in `remainingBudget` (false on DSH 0.4+). */
    deductOutputReserve: boolean;
    /** Sanitized automatic compaction headroom (headroomTokens >= 0). */
    headroomTokens: number;
    /** Candidate 1: floor(W * thresholdRatio). */
    ratioLimit: number;
    /** Candidate 2: W - (deductOutputReserve ? outputReserveTokens : 0) - headroomTokens (may be <= 0 on tiny windows). */
    remainingBudget: number;
    /** Minimum budget floor (floor(W * 0.15)) below which fixed reserve deduction is ignored. */
    minSaneBudget: number;
    /** True when `remainingBudget < minSaneBudget` and the safeguard fell back to `ratioLimit`. */
    usedSmallWindowSafeguard: boolean;
    /** Which candidate determined the final trigger line. */
    winningBranch: 'ratio' | 'budget' | 'equal' | 'safeguard';
    /** Final positive integer trigger threshold in tokens. */
    effectiveTriggerTokens: number;
}
/**
 * Compute and explain the effective compaction trigger limit `T_trigger` aligned
 * with `@deepseek-ai/dsh-compaction-basic`:
 * - DSH 0.2/0.3 (`deductOutputReserve !== false`): `max(1, floor(min(W * thresholdRatio, W - outputReserveTokens - headroomTokens)))`
 * - DSH 0.4.0+ (`deductOutputReserve === false`): `max(1, floor(min(W * thresholdRatio, W - headroomTokens)))`
 * with the small-window safeguard when `remainingBudget < floor(W * 0.15)`.
 * @param params - window, reserve, and compaction policy parameters.
 * @returns full arithmetic breakdown and winning branch.
 */
export declare function explainCompactionTriggerTokens(params: {
    contextWindow: number;
    thresholdRatio?: number | undefined;
    headroomTokens?: number | undefined;
    outputReserveTokens?: number | undefined;
    deductOutputReserve?: boolean | undefined;
}): CompactionTriggerBreakdown;
/**
 * Compute the effective compaction trigger limit `T_trigger` aligned with
 * `@deepseek-ai/dsh-compaction-basic`.
 * @param params - window, reserve, and compaction policy parameters.
 * @returns positive integer trigger threshold in tokens.
 */
export declare function computeCompactionTriggerTokens(params: {
    contextWindow: number;
    thresholdRatio?: number | undefined;
    headroomTokens?: number | undefined;
    outputReserveTokens?: number | undefined;
    deductOutputReserve?: boolean | undefined;
}): number;
/**
 * Normalize a file path for working-set page-fault intersection: unify
 * separators, collapse duplicate slashes, strip leading `./` and whitespace.
 * @param raw - raw path argument extracted from a read-only tool call.
 * @returns normalized path, or `''` when unusable.
 */
export declare function normalizeAuditFilePath(raw: string): string;
/**
 * Sanitize and truncate a tool target summary to at most `maxLen` characters
 * on one line, guaranteeing no tool body or multiline source leaks out.
 * @param raw - target descriptor such as a path or command string.
 * @param maxLen - maximum length (default 180).
 * @returns clean single-line summary.
 */
export declare function truncateTargetSummary(raw: string, maxLen?: number): string;
/** Extract lightweight rollup scalars, physically excluding tool text and file lists. */
export declare function sanitizeContextHealthRollup(snapshot: Pick<SessionContextHealthSnapshot, 'composition' | 'avoidableWaste' | 'axes' | 'level'> & Partial<Pick<SessionContextHealthSnapshot, 'computedAt' | 'triggerReason' | 'currency' | 'pricingReliable' | 'toolAttribution'>>, previousPeakTokens?: number, extra?: {
    modelSwitchCount?: number | undefined;
    modelTrail?: readonly ModelSwitchSegment[] | undefined;
}): ContextHealthRollupSummary;
/**
 * Evaluate the three orthogonal context health axes and synthesize the final
 * single-session diagnostic snapshot per ADR-0001.
 * @param input - session turns, active surface composition, tool items, compactions, and rates.
 * @returns deterministic {@link SessionContextHealthSnapshot}.
 */
export declare function computeSessionContextHealth(input: ComputeSessionContextHealthInput): SessionContextHealthSnapshot;
//# sourceMappingURL=context-health.d.ts.map