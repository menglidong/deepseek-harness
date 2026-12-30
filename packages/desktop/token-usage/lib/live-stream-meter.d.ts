/**
 * Pure streaming token & rolling-window speed meter (node half): estimates
 * output tokens incrementally from raw stream deltas without per-chunk
 * rounding drift, maintains a 3-second rolling window for instantaneous decode
 * speed, and calibrates per-(provider, model) ratios online from settled
 * official `usage.outputTokens` reports.
 *
 * Zero I/O and zero Cordis dependencies so unit tests and `RequestObserver`
 * share one deterministic implementation.
 *
 * @module token-usage/live-stream-meter
 */
/** Rolling window length for live decode speed, in milliseconds. */
export declare const LIVE_SPEED_WINDOW_MS = 3000;
/** Bucket width inside the rolling window, in milliseconds (~12–14 buckets max). */
export declare const LIVE_SPEED_BUCKET_MS = 250;
/** Minimum generation span after first token before live speed is surfaced. */
export declare const LIVE_SPEED_MIN_SPAN_MS = 500;
/** Minimum settled actual output tokens required to update the online calibrator. */
export declare const CALIBRATION_MIN_ACTUAL_TOKENS = 20;
/** Minimum raw estimated tokens required to update the online calibrator. */
export declare const CALIBRATION_MIN_RAW_TOKENS = 10;
/** Lower clamp bound for the per-model online calibration factor. */
export declare const CALIBRATION_MIN_FACTOR = 0.4;
/** Upper clamp bound for the per-model online calibration factor. */
export declare const CALIBRATION_MAX_FACTOR = 2.5;
/** Exponential moving average weight of each new settled observation. */
export declare const CALIBRATION_ALPHA = 0.35;
/** Maximum number of `(provider, model)` calibration entries retained in LRU. */
export declare const CALIBRATION_MAX_KEYS = 128;
/** Live metrics projected for one streaming attempt at a snapshot timestamp. */
export interface LiveStreamMetrics {
    /** Calibrated cumulative output token estimate (positive integer when output > 0). */
    estimatedOutputTokens?: number;
    /** Calibrated instantaneous output speed over the rolling 3s window (tok/s). */
    liveSpeed?: number;
}
/**
 * Unrounded script-aware raw token estimate (~4 ASCII chars/tok, ~1.5 non-ASCII chars/tok).
 * Keeping floating precision avoids per-chunk `Math.ceil` inflation when providers
 * emit small single-character or subword deltas.
 * @param text - delta text fragment.
 * @returns exact unrounded token estimate (`>= 0`).
 */
export declare function estimateRawTextTokens(text: string): number;
/**
 * Extract the model-output text contributed by one raw `StreamChunk`.
 * Deduplicates `tool-call-delta.name` per tool-call identity so adapters that
 * repeat `name` on every argument delta (e.g. `llm-pi-ai`) do not overcount.
 * @param chunk - raw stream chunk from the `llm/stream` waterfall.
 * @param seenToolCallKeys - per-stream set of tool-call identities whose `name` was counted.
 * @returns incremental output text contributed by this chunk.
 */
export declare function extractChunkDeltaText(chunk: unknown, seenToolCallKeys: Set<string>): string;
/**
 * Per-attempt streaming meter: records raw incremental output tokens into
 * bounded 250ms buckets and evaluates cumulative output and 3s rolling speed
 * at any snapshot timestamp `asOf`.
 */
export declare class LiveStreamMeter {
    private firstTokenAt;
    private rawTotal;
    private readonly seenToolCallKeys;
    private readonly buckets;
    /**
     * Consume one waterfall stream chunk at wall time `now`.
     * @param chunk - raw stream chunk.
     * @param now - epoch ms when the chunk was observed.
     * @returns unrounded token increment and whether this chunk triggered first token.
     */
    recordChunk(chunk: unknown, now: number): {
        deltaRawTokens: number;
        isFirstToken: boolean;
    };
    /** Total unrounded raw output tokens accumulated on this stream so far. */
    rawOutputTokens(): number;
    /**
     * Project calibrated output tokens and 3s rolling speed at timestamp `asOf`.
     * @param asOf - snapshot timestamp in epoch ms.
     * @param calibrationFactor - online `(provider, model)` correction multiplier (default 1).
     * @returns live output count and instantaneous speed (omitted when below gate).
     */
    snapshot(asOf: number, calibrationFactor?: number): LiveStreamMetrics;
}
/**
 * Bounded per-`(provider, model)` EMA calibrator that learns the ratio
 * `actualOutputTokens / rawEstimatedTokens` from settled requests so live
 * estimates automatically adapt across tokenizers and languages.
 */
export declare class ModelTokenCalibrator {
    private readonly factors;
    private keyOf;
    /**
     * Read the current calibration factor for `(provider, model)` (`1` when unseen).
     * @param provider - provider route key.
     * @param model - requested model identifier.
     * @returns positive calibration multiplier.
     */
    factorOf(provider: string, model: string): number;
    /**
     * Record one settled stream's official output token count against its raw
     * heuristic total and update the bounded LRU EMA factor.
     * @param provider - provider route key.
     * @param model - requested model identifier.
     * @param actualOutputTokens - official `usage.outputTokens` reported at finish.
     * @param rawEstimatedTokens - uncalibrated raw estimate from {@link LiveStreamMeter}.
     */
    observeSettlement(provider: string, model: string, actualOutputTokens: number, rawEstimatedTokens: number): void;
    /** Clear all retained per-model calibration factors. */
    clear(): void;
}
//# sourceMappingURL=live-stream-meter.d.ts.map