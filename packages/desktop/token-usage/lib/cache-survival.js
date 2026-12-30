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
import { effectiveModelOf } from "./usage-record.js";
/** DeepSeek official/account routes document a 64-token cache block floor. */
const DEEPSEEK_BLOCK_PROVIDERS = new Set(['deepseek-official', 'deepseek-account']);
const DEEPSEEK_MIN_PREV_PROMPT = 64;
/** Default minimum previous prompt size for non-DeepSeek routes to avoid below-threshold noise. */
const DEFAULT_MIN_PREV_PROMPT = 2048;
/** Skip pairs whose prompt shrank by > 15% (indicates rewind, edit, or truncation). */
const MIN_PROMPT_CONTINUITY_RATIO = 0.85;
/** Retention thresholds separating clear hits, grey-zone partial changes, and clear misses. */
export const CACHE_RETENTION_HIT_MIN = 0.6;
export const CACHE_RETENTION_MISS_MAX = 0.15;
/** Default rolling history window (days) when extracting transition samples. */
export const DEFAULT_SAMPLE_MAX_AGE_DAYS = 45;
/** Default exponential recency half-life (days) for the survival-curve predictor. */
export const DEFAULT_DECAY_HALF_LIFE_DAYS = 14;
/** Minimum hits required to confirm a working cache baseline, and minimum post-alive timeout misses to emit `missFromMs`. */
export const DEFAULT_MIN_HITS = 3;
export const DEFAULT_MIN_MISSES = 2;
/** Minimum survival probability to consider an idle regime alive vs expired. */
const SURVIVAL_ALIVE_MIN = 0.55;
const SURVIVAL_EXPIRED_MAX = 0.45;
/**
 * Trailing calendar snapshot suffixes commonly appended to model ids:
 * - `-YYYY-MM-DD` (e.g. `gpt-4o-2024-08-06`)
 * - `-YYYYMMDD` (e.g. `claude-sonnet-4-20250514`)
 * - `-YYYYMM` (e.g. `deepseek-chat-202505`)
 * - `-MMDD` (e.g. `deepseek-v4.1-flash-1214`, `deepseek-v4.1-flash-1017`)
 */
const TRAILING_MODEL_DATE_SUFFIX_RE = /-(?:20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])|20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|20\d{2}(?:0[1-9]|1[0-2])|(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))$/;
/**
 * Normalize a model id into its cache-history model family by stripping a
 * trailing calendar snapshot suffix (keeping any gateway prefix path intact).
 * Never alters version numbers such as `-v4.1`, `-M4`, or `-235b`.
 */
export function normalizeCacheModelFamily(model) {
    const trimmed = model.trim();
    if (trimmed === '')
        return '';
    const stripped = trimmed.replace(TRAILING_MODEL_DATE_SUFFIX_RE, '');
    return stripped !== '' && !stripped.endsWith('/') ? stripped : trimmed;
}
function promptTokensOf(record) {
    const usage = record.usage;
    if (usage === undefined)
        return undefined;
    const input = usage.inputTokens;
    const read = usage.cacheReadTokens ?? 0;
    const write = usage.cacheWriteTokens ?? 0;
    if (!Number.isFinite(input) || input < 0)
        return undefined;
    if (!Number.isFinite(read) || read < 0)
        return undefined;
    if (!Number.isFinite(write) || write < 0)
        return undefined;
    const total = input + read + write;
    return total > 0 ? total : undefined;
}
function isPlainMainRequest(record) {
    if (record.kind !== undefined && record.kind !== 'request')
        return false;
    if (record.failureCode !== undefined)
        return false;
    if (record.interrupted === true)
        return false;
    return true;
}
function orderTimeOf(record) {
    return record.attemptTiming?.startedAt ?? record.startedAt ?? record.time;
}
function settledTimeOf(record) {
    return record.attemptTiming?.settledAt ?? record.time;
}
function compareRecordsAsc(left, right) {
    return orderTimeOf(left) - orderTimeOf(right)
        || left.time - right.time
        || (left.requestId < right.requestId ? -1 : left.requestId > right.requestId ? 1 : 0);
}
function normalizedModelOf(record, canonicalModel) {
    const raw = effectiveModelOf(record);
    if (raw === '')
        return '';
    const resolved = canonicalModel !== undefined ? canonicalModel(raw) : raw;
    const base = resolved !== '' ? resolved : raw;
    return normalizeCacheModelFamily(base);
}
function rawEffectiveModelOf(record) {
    return effectiveModelOf(record);
}
function minPrevPromptFor(provider) {
    return DEEPSEEK_BLOCK_PROVIDERS.has(provider) ? DEEPSEEK_MIN_PREV_PROMPT : DEFAULT_MIN_PREV_PROMPT;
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
export function extractCacheTransitionSamples(records, options = {}) {
    const maxAgeDays = options.maxAgeDays ?? DEFAULT_SAMPLE_MAX_AGE_DAYS;
    const cutoffMs = options.nowMs !== undefined && Number.isFinite(maxAgeDays) && maxAgeDays > 0
        ? options.nowMs - maxAgeDays * 86_400_000
        : undefined;
    // Pass 1: discover which (provider, modelFamily) routes and providers have
    // ever reported cache activity, and bucket relevant session records.
    const capableRoutes = new Set();
    const capableProviders = new Set();
    const bySession = new Map();
    for (const record of records) {
        if (cutoffMs !== undefined && record.time < cutoffMs)
            continue;
        if (record.sessionId === '')
            continue;
        if (record.kind === 'aux' || record.kind === 'web' || record.kind === 'failure')
            continue;
        const provider = record.provider;
        const model = normalizedModelOf(record, options.canonicalModel);
        if (provider !== undefined && provider !== '') {
            const read = record.usage?.cacheReadTokens ?? 0;
            const write = record.usage?.cacheWriteTokens ?? 0;
            if (read > 0 || write > 0) {
                capableProviders.add(provider);
                if (model !== '')
                    capableRoutes.add(`${provider}\0${model}`);
            }
        }
        let list = bySession.get(record.sessionId);
        if (list === undefined) {
            list = [];
            bySession.set(record.sessionId, list);
        }
        list.push(record);
    }
    // Pass 2: walk each session in chronological order and emit clean consecutive pairs.
    const samples = [];
    for (const list of bySession.values()) {
        list.sort(compareRecordsAsc);
        let prev;
        for (const record of list) {
            if (record.kind === 'compaction') {
                prev = undefined;
                continue;
            }
            if (!isPlainMainRequest(record))
                continue;
            const provider = record.provider ?? '';
            const rawModel = rawEffectiveModelOf(record);
            const modelFamily = normalizedModelOf(record, options.canonicalModel);
            const prompt = promptTokensOf(record);
            if (provider === '' || rawModel === '' || modelFamily === '' || prompt === undefined) {
                prev = undefined;
                continue;
            }
            const hasCacheSignal = (record.usage?.cacheReadTokens ?? 0) > 0 || (record.usage?.cacheWriteTokens ?? 0) > 0;
            const hasCompaction = record.compactionAttribution !== undefined && record.compactionAttribution.length > 0;
            if (!hasCompaction && prev !== undefined && prev.provider === provider && prev.rawModel === rawModel) {
                const minPrompt = minPrevPromptFor(provider);
                if (prev.prompt >= minPrompt && prompt >= prev.prompt * MIN_PROMPT_CONTINUITY_RATIO) {
                    const explicitRead = record.usage?.cacheReadTokens;
                    const isCapable = explicitRead !== undefined
                        || prev.hasCacheSignal
                        || capableRoutes.has(`${provider}\0${modelFamily}`)
                        || capableProviders.has(provider);
                    if (isCapable) {
                        const read = explicitRead ?? 0;
                        const retention = Math.max(0, Math.min(1, read / prev.prompt));
                        const currStart = orderTimeOf(record);
                        const prevEnd = settledTimeOf(prev.record);
                        const idleMs = Math.max(0, currStart - prevEnd);
                        samples.push({
                            provider,
                            model: modelFamily,
                            at: settledTimeOf(record),
                            idleMs,
                            prevPrompt: prev.prompt,
                            retention,
                        });
                    }
                }
            }
            prev = { record, provider, rawModel, modelFamily, prompt, hasCacheSignal };
        }
    }
    samples.sort((a, b) => a.at - b.at);
    return samples;
}
/**
 * Find the latest valid main-conversation request anchor for one session.
 * Returns `undefined` when the session has no completed plain request with a
 * known provider and model.
 */
export function extractSessionCacheAnchor(records, sessionId, canonicalModel) {
    if (sessionId === '')
        return undefined;
    const owned = records.filter(r => r.sessionId === sessionId && (r.kind === undefined || r.kind === 'request' || r.kind === 'compaction'));
    if (owned.length === 0)
        return undefined;
    owned.sort(compareRecordsAsc);
    let anchor;
    for (const record of owned) {
        if (record.kind === 'compaction') {
            if (anchor !== undefined) {
                anchor = { ...anchor, invalidatedByCompaction: true };
            }
            continue;
        }
        if (!isPlainMainRequest(record))
            continue;
        const provider = record.provider ?? '';
        const model = normalizedModelOf(record, canonicalModel);
        const promptTokens = promptTokensOf(record);
        if (provider === '' || model === '' || promptTokens === undefined)
            continue;
        anchor = {
            endedAt: settledTimeOf(record),
            provider,
            model,
            requestModel: record.model !== '' ? record.model : model,
            promptTokens,
        };
    }
    return anchor;
}
/** Strategy id reported in {@link CachePredictionMeta.strategy}. */
export const SURVIVAL_CURVE_STRATEGY = 'weighted-pava-miss-v3';
function survivalRate(block) {
    return block.hitWeight / block.totalWeight;
}
/**
 * Weighted Pool Adjacent Violators: the non-increasing step function
 * `S(t) = P(hit | idleMs = t)` maximizing the weighted likelihood of
 * current-status observations. Sorts `obs` in place by idle duration.
 */
function fitMonotoneSurvival(obs) {
    obs.sort((a, b) => a.idleMs - b.idleMs);
    const blocks = [];
    for (const o of obs) {
        if (o.weight <= 0)
            continue;
        const hitW = o.isHit ? o.weight : 0;
        const missN = o.isHit ? 0 : 1;
        const top = blocks[blocks.length - 1];
        if (top !== undefined && top.maxIdleMs === o.idleMs) {
            top.hitWeight += hitW;
            top.totalWeight += o.weight;
            top.missCount += missN;
        }
        else {
            blocks.push({
                minIdleMs: o.idleMs,
                maxIdleMs: o.idleMs,
                hitWeight: hitW,
                totalWeight: o.weight,
                missCount: missN,
            });
        }
        while (blocks.length >= 2) {
            const curr = blocks[blocks.length - 1];
            const prev = blocks[blocks.length - 2];
            if (survivalRate(prev) > survivalRate(curr))
                break;
            prev.maxIdleMs = curr.maxIdleMs;
            prev.hitWeight += curr.hitWeight;
            prev.totalWeight += curr.totalWeight;
            prev.missCount += curr.missCount;
            blocks.pop();
        }
    }
    return blocks;
}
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
export function createSurvivalCurvePredictor(options = {}) {
    const halfLifeDays = options.halfLifeDays ?? DEFAULT_DECAY_HALF_LIFE_DAYS;
    const minHits = options.minHits ?? DEFAULT_MIN_HITS;
    const minMisses = options.minMisses ?? DEFAULT_MIN_MISSES;
    const hitMinRetention = options.hitMinRetention ?? CACHE_RETENTION_HIT_MIN;
    const missMaxRetention = options.missMaxRetention ?? CACHE_RETENTION_MISS_MAX;
    const decayPerMs = halfLifeDays > 0 ? Math.LN2 / (halfLifeDays * 86_400_000) : 0;
    return {
        name: SURVIVAL_CURVE_STRATEGY,
        fit(ctx, samples) {
            const obs = [];
            let hitCount = 0;
            let missCount = 0;
            for (const s of samples) {
                let isHit;
                if (s.retention >= hitMinRetention) {
                    isHit = true;
                    hitCount += 1;
                }
                else if (s.retention <= missMaxRetention) {
                    isHit = false;
                    missCount += 1;
                }
                else {
                    continue;
                }
                const ageMs = Math.max(0, ctx.nowMs - s.at);
                const weight = decayPerMs > 0 ? Math.exp(-decayPerMs * ageMs) : 1;
                obs.push({ idleMs: s.idleMs, isHit, weight });
            }
            const baseMeta = {
                sampleCount: hitCount + missCount,
                hitCount,
                missCount,
                strategy: SURVIVAL_CURVE_STRATEGY,
            };
            if (missCount === 0) {
                return { status: 'insufficient-data', meta: { ...baseMeta, expiredMissCount: 0 } };
            }
            const blocks = fitMonotoneSurvival(obs);
            let lastAliveIdx = -1;
            for (let i = 0; i < blocks.length; i += 1) {
                if (survivalRate(blocks[i]) >= SURVIVAL_ALIVE_MIN)
                    lastAliveIdx = i;
            }
            // Even the shortest observed idle is not reliably alive: the data
            // contradicts a working cache baseline, so emit no expiry threshold.
            if (lastAliveIdx === -1) {
                return { status: 'insufficient-data', meta: { ...baseMeta, expiredMissCount: 0 } };
            }
            let firstExpiredIdx = -1;
            for (let i = lastAliveIdx + 1; i < blocks.length; i += 1) {
                if (survivalRate(blocks[i]) <= SURVIVAL_EXPIRED_MAX) {
                    firstExpiredIdx = i;
                    break;
                }
            }
            if (firstExpiredIdx === -1) {
                return { status: 'insufficient-data', meta: { ...baseMeta, expiredMissCount: 0 } };
            }
            let expiredMissCount = 0;
            let minExpiredMissIdleMs;
            let maxExpiredMissIdleMs;
            for (let i = firstExpiredIdx; i < blocks.length; i += 1) {
                const block = blocks[i];
                expiredMissCount += block.missCount;
                if (block.missCount > 0) {
                    if (minExpiredMissIdleMs === undefined || block.minIdleMs < minExpiredMissIdleMs) {
                        minExpiredMissIdleMs = block.minIdleMs;
                    }
                    if (maxExpiredMissIdleMs === undefined || block.maxIdleMs > maxExpiredMissIdleMs) {
                        maxExpiredMissIdleMs = block.maxIdleMs;
                    }
                }
            }
            const meta = {
                ...baseMeta,
                expiredMissCount,
                ...(minExpiredMissIdleMs !== undefined ? { minExpiredMissIdleMs } : {}),
                ...(maxExpiredMissIdleMs !== undefined ? { maxExpiredMissIdleMs } : {}),
            };
            if (hitCount < minHits || expiredMissCount < minMisses) {
                return { status: 'insufficient-data', meta };
            }
            const expiredStartMs = blocks[firstExpiredIdx].minIdleMs;
            if (expiredStartMs <= 0) {
                return { status: 'insufficient-data', meta };
            }
            return { status: 'fitted', window: { missFromMs: expiredStartMs }, meta };
        },
    };
}
/** Shared default predictor instance. */
export const DEFAULT_CACHE_HIT_PREDICTOR = createSurvivalCurvePredictor();
/**
 * Fit the one-way expiry model for the anchor's route:
 * 1. Post-compaction invalidation short-circuits to `compaction`.
 * 2. Fits `provider + modelFamily` samples only (no cross-model provider
 *    fallback, because multi-vendor gateways host models whose cache lifetimes
 *    differ by orders of magnitude).
 */
export function fitCacheSurvival(input) {
    const { anchor, nowMs, samples } = input;
    if (anchor.invalidatedByCompaction === true)
        return { kind: 'compaction' };
    const predictor = input.predictor ?? DEFAULT_CACHE_HIT_PREDICTOR;
    const modelFamily = normalizeCacheModelFamily(anchor.model);
    const ctx = {
        provider: anchor.provider,
        model: modelFamily,
        nowMs,
        lastPromptTokens: anchor.promptTokens,
    };
    const matched = samples.filter(s => s.provider === anchor.provider && normalizeCacheModelFamily(s.model) === modelFamily);
    const fit = predictor.fit(ctx, matched);
    if (fit.status === 'fitted' && fit.window.missFromMs !== undefined && fit.window.missFromMs > 0) {
        return { kind: 'fitted', tier: 'provider-model', window: fit.window, meta: fit.meta };
    }
    return { kind: 'insufficient-data' };
}
/**
 * Aggregate all recent transition samples by `(provider, modelFamily)` and run
 * the predictor on each route so the global observation dialog can show which
 * routes have an active expiry threshold vs which are still collecting misses.
 */
export function summarizeCacheSurvivalOverview(samples, options) {
    const predictor = options.predictor ?? DEFAULT_CACHE_HIT_PREDICTOR;
    const groups = new Map();
    for (const sample of samples) {
        const modelFamily = normalizeCacheModelFamily(sample.model);
        if (sample.provider === '' || modelFamily === '')
            continue;
        const key = `${sample.provider}\0${modelFamily}`;
        let group = groups.get(key);
        if (group === undefined) {
            group = { provider: sample.provider, model: modelFamily, list: [] };
            groups.set(key, group);
        }
        group.list.push(sample);
    }
    const rows = [];
    for (const { provider, model, list } of groups.values()) {
        let hitCount = 0;
        let missCount = 0;
        let maxHitIdleMs;
        let lastSampleAt = 0;
        for (const s of list) {
            if (s.at > lastSampleAt)
                lastSampleAt = s.at;
            if (s.retention >= CACHE_RETENTION_HIT_MIN) {
                hitCount += 1;
                if (maxHitIdleMs === undefined || s.idleMs > maxHitIdleMs)
                    maxHitIdleMs = s.idleMs;
            }
            else if (s.retention <= CACHE_RETENTION_MISS_MAX) {
                missCount += 1;
            }
        }
        const sampleCount = hitCount + missCount;
        if (sampleCount === 0 || hitCount === 0)
            continue;
        const fit = predictor.fit({ provider, model, nowMs: options.nowMs }, list);
        const meta = fit.meta;
        const fittedMissFromMs = fit.status === 'fitted' && fit.window.missFromMs !== undefined && fit.window.missFromMs > 0
            ? fit.window.missFromMs
            : undefined;
        const expiredMissCount = meta?.expiredMissCount ?? (fittedMissFromMs !== undefined ? missCount : 0);
        const absorbedMissCount = Math.max(0, missCount - expiredMissCount);
        rows.push({
            provider,
            model,
            status: fittedMissFromMs !== undefined ? 'fitted' : 'collecting',
            ...(fittedMissFromMs !== undefined ? { missFromMs: fittedMissFromMs } : {}),
            sampleCount,
            hitCount,
            missCount,
            expiredMissCount,
            absorbedMissCount,
            ...(maxHitIdleMs !== undefined ? { maxHitIdleMs } : {}),
            ...(meta?.minExpiredMissIdleMs !== undefined ? { minExpiredMissIdleMs: meta.minExpiredMissIdleMs } : {}),
            ...(meta?.maxExpiredMissIdleMs !== undefined ? { maxExpiredMissIdleMs: meta.maxExpiredMissIdleMs } : {}),
            lastSampleAt,
        });
    }
    rows.sort((a, b) => (a.status === 'fitted' ? 0 : 1) - (b.status === 'fitted' ? 0 : 1)
        || b.expiredMissCount - a.expiredMissCount
        || b.sampleCount - a.sampleCount
        || b.lastSampleAt - a.lastSampleAt
        || a.provider.localeCompare(b.provider)
        || a.model.localeCompare(b.model));
    return rows;
}
/**
 * Classify one idle duration against a fitted expiry window.
 * @param window - fitted idle window.
 * @param idleMs - silence since the anchor request settled (ms).
 * @returns `'miss'` at or above `missFromMs`, otherwise `'unknown'`.
 */
export function cacheIdleVerdict(window, idleMs) {
    if (window.missFromMs !== undefined && idleMs >= window.missFromMs)
        return 'miss';
    return 'unknown';
}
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
export function evaluatePreSendCacheStatus(snapshot, nowMs, selected) {
    if (snapshot === undefined)
        return undefined;
    const { anchor, survival } = snapshot;
    // Live composer route switch takes precedence immediately before send.
    const selProvider = selected?.provider !== undefined && selected.provider !== '' ? selected.provider : undefined;
    const selModel = selected?.model !== undefined && selected.model !== '' ? selected.model : undefined;
    if ((selProvider !== undefined && selProvider !== anchor.provider)
        || (selModel !== undefined && selModel !== anchor.requestModel)) {
        return { verdict: 'miss', tier: 'deterministic', reason: 'model-switch' };
    }
    switch (survival.kind) {
        case 'compaction':
            return { verdict: 'miss', tier: 'deterministic', reason: 'compaction' };
        case 'insufficient-data':
            return { verdict: 'unknown', tier: 'none', reason: 'insufficient-data' };
        case 'fitted': {
            const { window, tier, meta } = survival;
            const idleMs = Math.max(0, nowMs - anchor.endedAt);
            const verdict = cacheIdleVerdict(window, idleMs);
            const flipAtIdleMs = verdict === 'unknown' && window.missFromMs !== undefined && idleMs < window.missFromMs
                ? window.missFromMs
                : undefined;
            const reason = verdict === 'miss' ? 'idle-expired' : 'idle-uncertain';
            return {
                verdict,
                tier,
                reason,
                ...(flipAtIdleMs !== undefined ? { nextCheckAtMs: anchor.endedAt + flipAtIdleMs } : {}),
                window,
                meta,
            };
        }
        default: {
            const unreachable = survival;
            return unreachable;
        }
    }
}
//# sourceMappingURL=cache-survival.js.map