/**
 * Opt-in request-image compression interceptor for `ctx.attachments.readImageRequest`.
 *
 * Wraps the host attachment store's `readImageRequest(ref, target, signal)`
 * method via a reversible Cordis `ctx.effect()` so that every model-bound image
 * (user uploads, tool/MCP screenshots, `read_image`, and historical session
 * attachments) is downscaled and re-encoded through DSH's native `sharp`
 * pipeline and deterministic `variantId` disk cache, while `readImage()` (used
 * by the Web UI to display conversation history) stays completely untouched.
 *
 * Tightening is clamp-only and pure in `(ref, target, policy)` so repeated
 * turns emit byte-identical base64 payloads and preserve provider prefix caches
 * as well as Anthropic `prefix-binding` digests.
 *
 * When a request image is actually tightened during an active LLM stream, the
 * event is recorded solely in the plugin-owned `<dataDir>/image-compressions.jsonl`
 * ledger (marking the first occurrence per `(sessionId, attachmentId, variantId)`
 * as `kind: 'compressed'` and subsequent cache reuses as `kind: 'reused'`).
 * The plugin never appends custom events to the host `Session` log, because
 * host `session.append()` drops `opts.ignorable` and un-marked unknown events
 * permanently prevent the host from reopening the session log.
 *
 * @module token-usage/context-health/request-image-compression
 */
import type { Context } from '@deepseek-ai/cordis';
import type { ImageCompressionConfig, ImageCompressionPreset } from './contract.ts';
import type { ImageCompressionLog } from './image-compression-log.ts';
/** Legacy custom session event type retained for read-only decoding and historical log repair. */
export declare const IMAGE_COMPRESSED_EVENT_TYPE: "token-usage/image-compressed";
/** Source role of the compressed image within the conversation history. */
export type CompressedImageSource = 'user' | 'tool';
/** Durable ignorable payload stored on `token-usage/image-compressed` session events. */
export interface ImageCompressedEventData {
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
    readonly mediaType: string;
    readonly name?: string;
}
/** Preset identifiers exposed in settings and configuration. */
export declare const IMAGE_COMPRESSION_PRESETS: readonly ["compact", "balanced", "quality"];
/** Default preset used when compression is enabled without an explicit preset. */
export declare const DEFAULT_IMAGE_COMPRESSION_PRESET: ImageCompressionPreset;
/** Resolved pixel and byte budgets applied to each model-request image. */
export interface ResolvedImageCompressionPolicy {
    readonly preset: ImageCompressionPreset;
    readonly maxLongEdge: number;
    readonly targetBytes: number;
    readonly maxBytes: number;
    /**
     * Optional relative byte budget as a fraction of the original attachment size
     * (`(0, 1]`). Nudges DSH's `[85, 75, 60]` quality ladder past `q=85` when a
     * source (such as a compact chart PNG) is already smaller than `targetBytes`.
     */
    readonly targetByteRatio?: number;
    /**
     * Optional minimum relative byte reduction (`(0, 1)`) required to retain a
     * lossy re-encode when the original already fits the route's limits.
     */
    readonly minSavingsRatio?: number;
    /**
     * Optional minimum absolute byte reduction required to retain a lossy
     * re-encode when the original already fits the route's limits.
     */
    readonly minSavedBytes?: number;
}
/**
 * Base minimum source byte size for applying `targetByteRatio` when an image
 * does not require downscaling. Combined with `ceil(minSavedBytes / (1 - targetByteRatio))`
 * so presets never send small unresized sources through `sharp` only to be
 * rejected by post-encode savings guards (`compact: 32 KB`, `balanced: 40 KB`,
 * `quality: 64 KB`).
 */
export declare const MIN_RATIO_TIGHTEN_BYTES_WITHOUT_RESIZE: number;
/**
 * Minimum bytes-per-pixel (`bytes / (width * height)`) for applying
 * `targetByteRatio` to unresized lossless images already within `targetBytes`.
 * Below `0.12` (~1 bit/px), PNG screenshots are typically flat UI/text with
 * very little headroom for lossy re-encoding.
 */
export declare const MIN_RATIO_TIGHTEN_BPP_WITHOUT_RESIZE = 0.12;
/** Default minimum absolute byte savings required to keep a lossy re-encode. */
export declare const DEFAULT_MIN_SAVED_BYTES: number;
/** Built-in preset definitions tuned for low-bandwidth gateways without hurting legibility. */
export declare const IMAGE_COMPRESSION_PRESET_SPECS: Readonly<Record<ImageCompressionPreset, ResolvedImageCompressionPolicy>>;
/** Structural subset of `ImageAttachmentRef` required to tighten a request target. */
export interface ImageAttachmentRefLike {
    readonly attachmentId?: string;
    readonly bytes?: number;
    readonly width: number;
    readonly height: number;
    readonly mediaType?: string;
    readonly name?: string;
}
/** Structural subset of `ImageRequestTarget` passed to `AttachmentStore.readImageRequest`. */
export interface ImageRequestTargetLike {
    readonly width: number;
    readonly height: number;
    readonly maxImageBytes: number;
    readonly imageTargetBytes: number;
}
/** Structural subset of `RequestImageAttachment` returned by `AttachmentStore.readImageRequest`. */
export interface RequestImageResultLike {
    readonly variantId?: string;
    readonly bytes?: number;
    readonly width?: number;
    readonly height?: number;
    readonly mediaType?: string;
    readonly data?: Uint8Array;
}
/** Structural subset of `AttachmentStore` probed on `ctx.attachments`. */
export interface AttachmentStoreLike {
    readImageRequest?: (ref: ImageAttachmentRefLike, target: ImageRequestTargetLike, signal?: AbortSignal) => Promise<unknown>;
}
interface LoggerLike {
    info?(message: string): void;
    warn?(message: string): void;
}
/** Type guard for supported image-compression preset names. */
export declare function isImageCompressionPreset(value: unknown): value is ImageCompressionPreset;
/**
 * Resolve the effective compression policy from a preset and optional advanced overrides.
 * @param config - raw user/composition config; omitted fields fall back to preset defaults.
 * @returns resolved positive integer pixel and byte budgets.
 */
export declare function resolveImageCompressionPolicy(config: ImageCompressionConfig | undefined): ResolvedImageCompressionPolicy;
/**
 * Clamp one route-supplied `ImageRequestTarget` under the resolved policy.
 *
 * Never enlarges dimensions or relaxes byte budgets beyond what the route
 * originally requested, and preserves aspect ratio so coordinate-sensitive
 * consumers remain consistent.
 *
 * @param ref - durable attachment dimensions.
 * @param target - route-chosen request target.
 * @param policy - resolved plugin compression budgets.
 * @returns tightened request target safe to pass to `AttachmentStore.readImageRequest`.
 */
export declare function tightenImageRequestTarget<T extends ImageRequestTargetLike>(ref: ImageAttachmentRefLike, target: T, policy: ResolvedImageCompressionPolicy): T;
/** Collect `attachmentId -> 'user' | 'tool'` across the messages of one LLM request. */
export declare function collectMessageImageSources(messages: unknown): Map<string, CompressedImageSource>;
export interface RequestImageCompressionOptions {
    readonly ctx: Context;
    readonly isEnabled: () => boolean;
    readonly getPolicy: () => ResolvedImageCompressionPolicy;
    readonly compressionLog?: ImageCompressionLog;
    readonly logger?: LoggerLike;
}
/**
 * Install the optional `ctx.attachments.readImageRequest` wrapper and
 * pass-through `llm/stream` context propagator.
 *
 * Uses Cordis optional injection (`ctx.inject(['attachments'], ...)`) so
 * profiles without an attachment store stay unaffected, and restores the exact
 * own-property / prototype state of `readImageRequest` when disposed.
 */
/** Bounded LRU capacity for per-session image compression dedupe sets. */
export declare const REQUEST_IMAGE_COMPRESSION_SESSION_CACHE_MAX = 500;
/** Bounded LRU capacity for in-process original-passthrough fallback memoization. */
export declare const REQUEST_IMAGE_COMPRESSION_FALLBACK_CACHE_MAX = 500;
export declare function mountRequestImageCompression(options: RequestImageCompressionOptions): void;
export {};
//# sourceMappingURL=request-image-compression.d.ts.map