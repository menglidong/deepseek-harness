/**
 * Persistent append-only ledger (`<dataDir>/image-compressions.jsonl`) for
 * plugin-driven request-image compressions and cross-turn cache reuses.
 *
 * Kept strictly separate from billing `usage-*.jsonl` shards so image
 * compression telemetry never pollutes token/cost accounting or rollups, while
 * carrying `ts`, `day`, `sessionId`, `turn`, `step`, `provider`, and `model`
 * so future single-session and global views can anchor the first compression
 * between exact requests and aggregate cumulative bandwidth savings.
 *
 * @module token-usage/context-health/image-compression-log
 */
import { type LoggerLike } from '../log.ts';
import type { ImageCompressionPreset } from './contract.ts';
import type { CompressedImageSource } from './request-image-compression.ts';
import type { GlobalImageCompressionOverview, RequestPoint } from '../wire.ts';
/** File name under `<dataDir>` storing request-image compression records. */
export declare const IMAGE_COMPRESSIONS_FILE = "image-compressions.jsonl";
/** Whether this entry represents the first compression in the session or a cached reuse on a later turn. */
export type ImageCompressionEventKind = 'compressed' | 'reused';
/** Durable record persisted in `image-compressions.jsonl`. */
export interface ImageCompressionLogRecord {
    /** Wall time (epoch ms) when the model request read this compressed image. */
    readonly ts: number;
    /** Local date key `YYYY-MM-DD` derived from `ts` for day-range filtering. */
    readonly day: string;
    readonly sessionId: string;
    /** Loop turn index from `llm/stream` options when available, for request anchoring. */
    readonly turn?: number;
    /** Loop step index from `llm/stream` options when available, for request anchoring. */
    readonly step?: number;
    readonly provider?: string;
    readonly model?: string;
    readonly attachmentId: string;
    readonly variantId: string;
    readonly source: CompressedImageSource;
    readonly preset: ImageCompressionPreset;
    readonly originalWidth: number;
    readonly originalHeight: number;
    readonly originalBytes: number;
    readonly compressedWidth: number;
    readonly compressedHeight: number;
    readonly compressedBytes: number;
    readonly savedBytes: number;
    readonly mediaType: string;
    readonly name?: string;
    readonly kind: ImageCompressionEventKind;
}
/**
 * Append-only JSONL ledger under `<dataDir>/image-compressions.jsonl`.
 * Serializes appends through a promise chain and swallows disk errors after
 * logging so telemetry never blocks model requests.
 */
export declare class ImageCompressionLog {
    private readonly currentDir;
    private writeChain;
    private readonly logger;
    constructor(currentDir: () => string, logger?: LoggerLike);
    private filePath;
    /** Enqueue one record for append-only persistence. */
    append(record: ImageCompressionLogRecord): Promise<void>;
    /** Flush pending writes so relocation and reads observe a settled ledger. */
    flush(): Promise<void>;
    /** Read all valid compression records in append order. */
    readAll(): Promise<readonly ImageCompressionLogRecord[]>;
    /** Read all compression records belonging to the given session ids. */
    readForSessions(sessionIds: readonly string[]): Promise<readonly ImageCompressionLogRecord[]>;
}
/**
 * Attach first-time request-image compression markers (`kind === 'compressed'`)
 * onto raw per-request trend points (time-ascending) before bucketing so every
 * trend view (time or sequence) renders anchors and tooltip details accurately.
 */
export declare function attachImageCompressionsToRequestPoints(points: readonly RequestPoint[], records: readonly ImageCompressionLogRecord[], durationByTime?: ReadonlyMap<number, number>): RequestPoint[];
/**
 * Aggregate global request-image compression savings, reuse ratio, and
 * `user` vs `tool` source split filtered by the active date range, optional
 * project session subset, and optional model filter.
 */
export declare function buildGlobalImageCompressionOverview(records: readonly ImageCompressionLogRecord[], options?: {
    from?: string;
    to?: string;
    model?: string;
    projectSessionIds?: ReadonlySet<string>;
}): GlobalImageCompressionOverview;
//# sourceMappingURL=image-compression-log.d.ts.map