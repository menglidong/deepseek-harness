/**
 * The per-day rollup store of the token-usage plugin: an on-disk aggregate of
 * every frozen (pre-today) day file. Live appends go to the event's own day
 * file, so a history sync or refile can write through a frozen file; the
 * stats read drops the rollup after those writes (see index.ts) and rebuilds
 * it. The stats read also advances the rollup lazily: whenever unabsorbed
 * frozen files exist, they are folded in and the rollup is rewritten
 * atomically (temp file + rename, like the sync marker). A missing or
 * malformed rollup simply reads as absent and is rebuilt from the day files.
 *
 * @module token-usage/rollup
 */
import { type LoggerLike } from './log.ts';
import type { UsageRecord } from './usage-record.ts';
import type { ContextHealthRollupSummary, UsageAuxRow, UsageDayRow, UsageHourRateRow, UsageHourRow, UsageModelRow, UsageProviderRow, UsageRateRow, UsageSessionRow, UsageTotals, UsageWebRow } from './wire.ts';
declare const ROLLUP_FILE = "rollup.json";
declare const TMP_FILE = "rollup.json.tmp";
/**
 * Serialize every read-modify-write and invalidation of `<dir>/rollup.json`
 * within this process so concurrent settlements, summary rebuilds, and
 * invalidations never interleave writes or race on temp files.
 */
export declare function withRollupLock<T>(dir: string, task: () => Promise<T>): Promise<T>;
/**
 * The aggregate shape this build writes and expects. Bump when a totals
 * dimension gains a field the folding must carry (the timing accumulators
 * behind the performance view made shape 2, its valid latency count made
 * shape 3, the provider route key on rate/session cells plus the
 * byProvider dimension made shape 4, and the provider route key on
 * byHour/auxRows made shape 5, hourly rate cells made shape 6, and the
 * streaming output/elapsed accumulators behind the effective speed made
 * shape 7).
 * An older shape rebuilds from the day files on the next stats read, through
 * the same path as a pricing-fingerprint change. If the source is unavailable,
 * the previous aggregate still supplies usage.
 */
export declare const ROLLUP_AGGREGATE_FORMAT = 7;
/** The rollup file name, exported so callers (e.g. the post-sync
 * invalidation in index.ts) can drop the derived state by one authority. */
export { ROLLUP_FILE as ROLLUP_FILE_NAME };
export { TMP_FILE as ROLLUP_TMP_FILE_NAME };
/** The on-disk rollup: the aggregate of every day file named ≤ {@link RollupFile.upto}. */
export interface RollupFile {
    /** Marker for readable aggregates missing a dimension needed for billing. */
    requiresRebuild?: true;
    /** Identification algorithm and feed rules used to select stored RateKeys. */
    pricingFingerprint?: string;
    /** Aggregate-shape version the rollup was written under
     * ({@link ROLLUP_AGGREGATE_FORMAT}). Absent on rollups written before the
     * field existed (shape 1: totals without the timing accumulators) — a
     * mismatch makes the next stats read rebuild the rollup from the day
     * files, so a new aggregate dimension backfills over the absorbed
     * history without waiting for every frozen file to age past `upto`. */
    aggregateFormat?: number;
    /** Files absorbed into this snapshot, used to detect unavailable history. */
    sourceFiles?: string[];
    /** Inclusive upper date (`YYYY-MM-DD`) of the day files already absorbed. */
    upto: string;
    /** Totals over every absorbed record. */
    total: UsageTotals;
    /** Per-local-day rows of the absorbed records, ascending by day. */
    byDay: UsageDayRow[];
    /** Legacy hourly usage, kept when the rate cells needed to derive it are unavailable. */
    byHour?: UsageHourRow[];
    /** Per-hour × model × provider × rate identity cells, with token totals only.
     * When requiresRebuild is set, these cells can supply available usage. */
    hourRateRows?: UsageHourRateRow[];
    /** Per-model rows of the absorbed records, descending on request count. */
    byModel: UsageModelRow[];
    /** Per-provider rows of the absorbed records (route key → totals; `''` =
     * unattributed), descending on request count with the unattributed group
     * last. A legacy rollup predating the dimension reads as an empty list
     * and rebuilds through `aggregateFormat`. */
    byProvider: UsageProviderRow[];
    /** Per-(day, model, rate identity) rows of the absorbed records — rule
     * identities, never prices; a changed pricing fingerprint rebuilds them
     * from raw records before repricing the absorbed history. */
    rateRows: UsageRateRow[];
    /** Per-(kind, day, model, rate identity) rows of the absorbed auxiliary
     * (bypass) requests — the settings page's runtime-overhead dimension. A
     * legacy rollup predating the dimension reads as an empty list: the
     * version that wrote it could not have recorded an auxiliary row, so no
     * absorbed usage is lost. */
    auxRows: UsageAuxRow[];
    /** Per-(session, day, model, rate identity) rows of the absorbed records
     * — the session dimension the settings page's session table folds from.
     * A legacy rollup missing this dimension retains usable totals but
     * requires a rebuild; unavailable source history hides unreliable costs. */
    bySession: UsageSessionRow[];
    /** Per-(day, model) invocation counters of the absorbed web searches —
     * the settings page's runtime-overhead dimension. A legacy rollup predating
     * the dimension reads as an empty list: the writing version recorded no
     * web calls, so no absorbed usage is lost. */
    webRows?: UsageWebRow[];
    /** The newest absorbed records, descending by time (bounded window). */
    recent: UsageRecord[];
    /** Per-session 6-scalar context health rollup summaries (ADR-0001 / Step 2 contract).
     * Strictly scalar metadata — never carries tool bodies or prompt text. */
    contextHealthBySession?: Record<string, ContextHealthRollupSummary>;
}
/** Validate and strip any unknown keys from a persisted context health summary.
 * Accepts both the legacy 6-scalar Step 1 shape and the extended Step 2A shape,
 * physically dropping any unexpected keys (tool outputs, file lists, etc.). */
export declare function coerceContextHealthRollupSummary(value: unknown): ContextHealthRollupSummary | null;
/**
 * Load the rollup of one data directory. A missing, malformed, or
 * structurally invalid rollup reads as null — the caller then rebuilds it
 * from the day files, so corruption never blocks the stats read. Invalid
 * entries inside the recent window are dropped instead of failing the whole
 * rollup, mirroring how malformed JSONL lines are skipped.
 * @param dir - the plugin's data directory.
 */
export declare function readRollup(dir: string, logger?: LoggerLike): Promise<RollupFile | null>;
/**
 * Persist the rollup atomically (temp file + rename), so a crash mid-write
 * leaves either the old or the new rollup, never a torn one.
 * @param dir - the plugin's data directory.
 * @param rollup - the rollup to persist.
 */
export declare function writeRollup(dir: string, rollup: RollupFile): Promise<void>;
/**
 * Patch one session's 6-scalar context health summary into an existing on-disk
 * rollup when one is present. Serialized via {@link withRollupLock} so
 * concurrent settlements never race with `buildSummary` or `invalidateSummary`.
 * No-op when `rollup.json` does not exist yet (same-day sessions persist
 * immediately through `SessionMetaStore` and merge once the rollup is written).
 */
export declare function patchRollupContextHealth(dir: string, sessionId: string, summary: ContextHealthRollupSummary, logger?: LoggerLike): Promise<boolean>;
//# sourceMappingURL=rollup.d.ts.map