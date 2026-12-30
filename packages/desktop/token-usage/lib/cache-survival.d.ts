/**
 * Pre-send prompt-cache expiry warning (pure, browser-safe core):
 *
 * 1. Extracts lossless per-transition observations (`CacheTransitionSample`)
 *    from historical `UsageRecord` rows — preserving exact timestamp, idle gap,
 *    previous prompt size, and prefix retention ratio while normalizing model
 *    snapshot date suffixes into a shared model family so sibling snapshots
 *    pool history without crossing unrelated models on multi-vendor gateways.
 * 2. Defines an abstract `CacheHitPredictor` interface that fits a
 *    wall-clock-independent expiry threshold (`CacheIdleWindow.missFromMs`)
 *    from samples — one-way expiry warning only, never promising that cache is
 *    still warm.
 * 3. Evaluates deterministic local invalidations (route switch, post-compaction)
 *    first and falls back to the server-fitted expiry threshold against the
 *    browser clock so verdicts flip on time without polling.
 *
 * @module token-usage/cache-survival
 */
import { type UsageRecord } from './usage-record.ts';
/** Retention thresholds separating clear hits, grey-zone partial changes, and clear misses. */
export declare const CACHE_RETENTION_HIT_MIN = 0.6;
export declare const CACHE_RETENTION_MISS_MAX = 0.15;
/** Default rolling history window (days) when extracting transition samples. */
export declare const DEFAULT_SAMPLE_MAX_AGE_DAYS = 45;
/** Default exponential recency half-life (days) for the survival-curve predictor. */
export declare const DEFAULT_DECAY_HALF_LIFE_DAYS = 14;
/** Minimum hits required to confirm a working cache baseline, and minimum post-alive timeout misses to emit `missFromMs`. */
export declare const DEFAULT_MIN_HITS = 3;
export declare const DEFAULT_MIN_MISSES = 2;
/**
 * Normalize a model id into its cache-history model family by stripping a
 * trailing calendar snapshot suffix (keeping any gateway prefix path intact).
 * Never alters version numbers such as `-v4.1`, `-M4`, or `-235b`.
 */
export declare function normalizeCacheModelFamily(model: string): string;
/** One lossless observation of a consecutive same-route main-conversation transition. */
export interface CacheTransitionSample {
    /** Provider route key (non-empty). */
    readonly provider: string;
    /** Normalized cache model-family id (non-empty). */
    readonly model: string;
    /** Current request settlement timestamp (epoch ms), preserved for time-of-day / peak / recency logic. */
    readonly at: number;
    /** Idle silence duration between previous request end and current request start (ms, >= 0). */
    readonly idleMs: number;
    /** Total prompt tokens of the previous request (`input + cacheRead + cacheWrite`). */
    readonly prevPrompt: number;
    /** Prefix retention ratio `cacheRead / prevPrompt`, clamped to `[0, 1]`. */
    readonly retention: number;
}
/** Latest valid main-conversation request state for a focused session. */
export interface SessionCacheAnchor {
    /** Timestamp when the last valid main request finished (epoch ms). */
    readonly endedAt: number;
    /** Provider route key of that request. */
    readonly provider: string;
    /** Normalized cache model-family id (keys historical samples). */
    readonly model: string;
    /** Exact model id the request was sent with; compared against the composer's live model selection. */
    readonly requestModel: string;
    /** Prompt token size of that request (`input + cacheRead + cacheWrite`). */
    readonly promptTokens: number;
    /** True when a compaction occurred after the last main request (prefix already rewritten). */
    readonly invalidatedByCompaction?: true;
}
/** Core prediction outcome: one-way expiry warning (`'miss'`) or silent (`'unknown'`). */
export type CachePredictionVerdict = 'miss' | 'unknown';
/** Hierarchy tier that produced a pre-send cache warning. */
export type CachePredictionTier = 'deterministic' | 'provider-model' | 'none';
/** Reason explaining why the prediction reached its verdict. */
export type CachePredictionReason = 'model-switch' | 'compaction' | 'idle-expired'
/** A threshold was fitted and the current idle has not reached `missFromMs` yet. */
 | 'idle-uncertain' | 'insufficient-data';
/**
 * Idle-duration expiry regime fitted from history, independent of wall-clock
 * time. Idle at or above `missFromMs` triggers a probable-miss warning; idle
 * below it stays unclassified (never guarantees cache warmth).
 */
export interface CacheIdleWindow {
    /** Inclusive lower idle bound (ms) of the expected-miss regime (left edge of the first expired PAVA block). */
    readonly missFromMs?: number;
}
/** Route and clock context passed into an abstract `CacheHitPredictor`. */
export interface CacheFitContext {
    readonly provider: string;
    readonly model: string;
    /** Reference wall-clock timestamp (epoch ms) for recency weighting. */
    readonly nowMs: number;
    readonly lastPromptTokens?: number;
}
/** Diagnostic metadata attached to a fitted window (for HoverHint / telemetry). */
export interface CachePredictionMeta {
    readonly sampleCount: number;
    readonly hitCount: number;
    readonly missCount: number;
    /** Count of timeout misses inside/after the first expired PAVA block (excluding absorbed short-idle noise). */
    readonly expiredMissCount?: number;
    /** Shortest idle duration (ms) among post-alive timeout misses, when `expiredMissCount > 0`. */
    readonly minExpiredMissIdleMs?: number;
    /** Longest idle duration (ms) among post-alive timeout misses, when `expiredMissCount > 0`. */
    readonly maxExpiredMissIdleMs?: number;
    readonly strategy: string;
}
/** One `(provider, modelFamily)` row in the global cache-expiry observation dialog. */
export interface CacheSurvivalOverviewRow {
    readonly provider: string;
    readonly model: string;
    readonly status: 'fitted' | 'collecting';
    readonly missFromMs?: number;
    readonly sampleCount: number;
    readonly hitCount: number;
    readonly missCount: number;
    readonly expiredMissCount: number;
    /** Misses absorbed into alive blocks (short-idle routing jitter or older misses superseded by a fresher longer hit). */
    readonly absorbedMissCount: number;
    /** Longest observed continuous hit idle gap (ms); observational reference only, never a warmth guarantee. */
    readonly maxHitIdleMs?: number;
    readonly minExpiredMissIdleMs?: number;
    readonly maxExpiredMissIdleMs?: number;
    readonly lastSampleAt: number;
}
/**
 * Output of `CacheHitPredictor.fit`. Returns `'fitted'` only when a valid
 * `missFromMs` expiry threshold was established.
 */
export type CacheFitResult = {
    readonly status: 'fitted';
    readonly window: CacheIdleWindow;
    readonly meta: CachePredictionMeta;
} | {
    readonly status: 'insufficient-data';
    readonly meta?: CachePredictionMeta;
};
/**
 * Abstract strategy contract that fits an idle expiry window from transition
 * samples. Implementations may slice by peak/off-peak windows, weight by
 * recency or prompt size, or fit other survival models without changing
 * storage, the wire snapshot, or the browser evaluator.
 */
export interface CacheHitPredictor {
    readonly name: string;
    fit(ctx: CacheFitContext, samples: readonly CacheTransitionSample[]): CacheFitResult;
}
/** Server-fitted expiry model for the anchor's route, carried on `fields=chip`. */
export type CacheSurvivalModel = {
    readonly kind: 'compaction';
} | {
    readonly kind: 'fitted';
    readonly tier: 'provider-model';
    readonly window: CacheIdleWindow;
    readonly meta: CachePredictionMeta;
} | {
    readonly kind: 'insufficient-data';
};
/** Compact wire payload carried on `fields=chip` for real-time pre-send evaluation. */
export interface PreSendCacheSnapshot {
    readonly anchor: SessionCacheAnchor;
    readonly survival: CacheSurvivalModel;
}
/** Browser-side pre-send verdict at one clock reading and composer selection. */
export interface PreSendCacheStatus {
    readonly verdict: CachePredictionVerdict;
    readonly tier: CachePredictionTier;
    readonly reason: CachePredictionReason;
    /** Epoch ms when idle crosses `missFromMs` if the route stays unchanged (drives zero-polling timers). */
    readonly nextCheckAtMs?: number;
    readonly window?: CacheIdleWindow;
    readonly meta?: CachePredictionMeta;
}
/** Options controlling transition sample extraction. */
export interface ExtractSampleOptions {
    /** Drop records older than `maxAgeDays` before `nowMs`. Defaults to 45 days. */
    readonly maxAgeDays?: number;
    /** Reference wall-clock timestamp (epoch ms) for `maxAgeDays` filtering. */
    readonly nowMs?: number;
    /** Optional model canonicalizer applied before stripping trailing calendar snapshot suffixes. */
    readonly canonicalModel?: (model: string) => string;
}
/**
 * Extract lossless consecutive same-route transition samples from historical
 * `UsageRecord` rows.
 *
 * Consecutive pairs must match on exact `provider` + raw effective model
 * (so switching from snapshot `-1017` to `-1214` mid-session is not miscounted
 * as an idle timeout), while the emitted sample is keyed under the normalized
 * model family so sibling snapshots pool timeout evidence cleanly.
 *
 * Handles adapter reporting differences: `llm-pi-ai` omits `cacheReadTokens`
 * when the provider reports `0`, so any route/provider that has ever reported
 * positive `cacheReadTokens` or `cacheWriteTokens` treats an omitted
 * `cacheReadTokens` on a subsequent same-route request as `0` (clear miss)
 * rather than dropping the observation.
 */
export declare function extractCacheTransitionSamples(records: readonly UsageRecord[], options?: ExtractSampleOptions): CacheTransitionSample[];
/**
 * Find the latest valid main-conversation request anchor for one session.
 * Returns `undefined` when the session has no completed plain request with a
 * known provider and model.
 */
export declare function extractSessionCacheAnchor(records: readonly UsageRecord[], sessionId: string, canonicalModel?: (model: string) => string): SessionCacheAnchor | undefined;
/** Configuration knobs for {@link createSurvivalCurvePredictor}. */
export interface SurvivalCurvePredictorOptions {
    readonly halfLifeDays?: number;
    readonly minHits?: number;
    readonly minMisses?: number;
    readonly hitMinRetention?: number;
    readonly missMaxRetention?: number;
}
/** Strategy id reported in {@link CachePredictionMeta.strategy}. */
export declare const SURVIVAL_CURVE_STRATEGY = "weighted-pava-miss-v3";
/**
 * Default `CacheHitPredictor`: one-way recency-weighted monotone expiry curve.
 *
 * - Treats `retention >= hitMinRetention` as a hit and
 *   `retention <= missMaxRetention` as a miss, ignoring the grey zone.
 * - Estimates `S(t) = P(hit | idleMs = t)` with weighted PAVA (current-status
 *   NPMLE), weighting each observation by exponential recency decay. Short-idle
 *   transient misses (e.g. routing jitter at 0–15s) are naturally absorbed into
 *   the dense alive blocks instead of triggering premature warnings.
 * - Emits ONLY `missFromMs`: the left edge (`minIdleMs`) of the first expired
 *   block (`S <= 0.45`) strictly after the last alive block (`S >= 0.55`), and
 *   only when the expired regime contains at least `minMisses` timeout misses.
 * - Never emits a warm-cache guarantee (`hitBelowMs`) — single lucky long-idle
 *   hits cannot mislead the user into assuming cache is safe.
 */
export declare function createSurvivalCurvePredictor(options?: SurvivalCurvePredictorOptions): CacheHitPredictor;
/** Shared default predictor instance. */
export declare const DEFAULT_CACHE_HIT_PREDICTOR: CacheHitPredictor;
/** Input for {@link fitCacheSurvival}. */
export interface CacheSurvivalFitInput {
    readonly anchor: SessionCacheAnchor;
    /** Reference wall-clock timestamp (epoch ms) for recency weighting. */
    readonly nowMs: number;
    readonly samples: readonly CacheTransitionSample[];
    readonly predictor?: CacheHitPredictor;
}
/**
 * Fit the one-way expiry model for the anchor's route:
 * 1. Post-compaction invalidation short-circuits to `compaction`.
 * 2. Fits `provider + modelFamily` samples only (no cross-model provider
 *    fallback, because multi-vendor gateways host models whose cache lifetimes
 *    differ by orders of magnitude).
 */
export declare function fitCacheSurvival(input: CacheSurvivalFitInput): CacheSurvivalModel;
/** Options for {@link summarizeCacheSurvivalOverview}. */
export interface SummarizeCacheSurvivalOverviewOptions {
    readonly nowMs: number;
    readonly predictor?: CacheHitPredictor;
}
/**
 * Aggregate all recent transition samples by `(provider, modelFamily)` and run
 * the predictor on each route so the global observation dialog can show which
 * routes have an active expiry threshold vs which are still collecting misses.
 */
export declare function summarizeCacheSurvivalOverview(samples: readonly CacheTransitionSample[], options: SummarizeCacheSurvivalOverviewOptions): CacheSurvivalOverviewRow[];
/**
 * Classify one idle duration against a fitted expiry window.
 * @param window - fitted idle window.
 * @param idleMs - silence since the anchor request settled (ms).
 * @returns `'miss'` at or above `missFromMs`, otherwise `'unknown'`.
 */
export declare function cacheIdleVerdict(window: CacheIdleWindow, idleMs: number): CachePredictionVerdict;
/**
 * Pure browser-side evaluator for a `PreSendCacheSnapshot` returned by
 * `fields=chip`. Reconciles the composer's live route selection and the
 * local clock against the server-fitted expiry threshold with zero extra
 * network calls.
 * @param snapshot - server snapshot; `undefined` yields `undefined`.
 * @param nowMs - current wall-clock timestamp (epoch ms).
 * @param selected - composer's live provider / request-model selection.
 * @returns the pre-send status, or `undefined` without a snapshot.
 */
export declare function evaluatePreSendCacheStatus(snapshot: PreSendCacheSnapshot | undefined, nowMs: number, selected?: {
    readonly provider?: string;
    readonly model?: string;
}): PreSendCacheStatus | undefined;
//# sourceMappingURL=cache-survival.d.ts.map