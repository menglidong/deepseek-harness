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
import { AsyncLocalStorage } from 'node:async_hooks';
import { localDayKeyOf } from "./advisory-log.js";
/** Legacy custom session event type retained for read-only decoding and historical log repair. */
export const IMAGE_COMPRESSED_EVENT_TYPE = 'token-usage/image-compressed';
/** Preset identifiers exposed in settings and configuration. */
export const IMAGE_COMPRESSION_PRESETS = ['compact', 'balanced', 'quality'];
/** Default preset used when compression is enabled without an explicit preset. */
export const DEFAULT_IMAGE_COMPRESSION_PRESET = 'balanced';
/**
 * Base minimum source byte size for applying `targetByteRatio` when an image
 * does not require downscaling. Combined with `ceil(minSavedBytes / (1 - targetByteRatio))`
 * so presets never send small unresized sources through `sharp` only to be
 * rejected by post-encode savings guards (`compact: 32 KB`, `balanced: 40 KB`,
 * `quality: 64 KB`).
 */
export const MIN_RATIO_TIGHTEN_BYTES_WITHOUT_RESIZE = 32 * 1024;
/**
 * Minimum bytes-per-pixel (`bytes / (width * height)`) for applying
 * `targetByteRatio` to unresized lossless images already within `targetBytes`.
 * Below `0.12` (~1 bit/px), PNG screenshots are typically flat UI/text with
 * very little headroom for lossy re-encoding.
 */
export const MIN_RATIO_TIGHTEN_BPP_WITHOUT_RESIZE = 0.12;
/** Default minimum absolute byte savings required to keep a lossy re-encode. */
export const DEFAULT_MIN_SAVED_BYTES = 16 * 1024;
/** Built-in preset definitions tuned for low-bandwidth gateways without hurting legibility. */
export const IMAGE_COMPRESSION_PRESET_SPECS = {
    compact: {
        preset: 'compact',
        maxLongEdge: 1024,
        targetBytes: 150 * 1024,
        maxBytes: 250 * 1024,
        targetByteRatio: 0.45,
        minSavingsRatio: 0.10,
        minSavedBytes: DEFAULT_MIN_SAVED_BYTES,
    },
    balanced: {
        preset: 'balanced',
        maxLongEdge: 1280,
        targetBytes: 250 * 1024,
        maxBytes: 400 * 1024,
        targetByteRatio: 0.60,
        minSavingsRatio: 0.15,
        minSavedBytes: DEFAULT_MIN_SAVED_BYTES,
    },
    quality: {
        preset: 'quality',
        maxLongEdge: 1568,
        targetBytes: 450 * 1024,
        maxBytes: 700 * 1024,
        targetByteRatio: 0.75,
        minSavingsRatio: 0.20,
        minSavedBytes: DEFAULT_MIN_SAVED_BYTES,
    },
};
/** Type guard for supported image-compression preset names. */
export function isImageCompressionPreset(value) {
    return value === 'compact' || value === 'balanced' || value === 'quality';
}
/**
 * Resolve the effective compression policy from a preset and optional advanced overrides.
 * @param config - raw user/composition config; omitted fields fall back to preset defaults.
 * @returns resolved positive integer pixel and byte budgets.
 */
export function resolveImageCompressionPolicy(config) {
    const preset = isImageCompressionPreset(config?.preset)
        ? config.preset
        : DEFAULT_IMAGE_COMPRESSION_PRESET;
    const base = IMAGE_COMPRESSION_PRESET_SPECS[preset];
    const maxLongEdge = isPositiveSafeInt(config?.maxLongEdge) ? config.maxLongEdge : base.maxLongEdge;
    const explicitTargetBytes = isPositiveSafeInt(config?.targetBytes) ? config.targetBytes : undefined;
    const rawTargetBytes = explicitTargetBytes ?? base.targetBytes;
    const rawMaxBytes = isPositiveSafeInt(config?.maxBytes) ? config.maxBytes : Math.max(base.maxBytes, rawTargetBytes);
    const maxBytes = Math.max(rawMaxBytes, rawTargetBytes);
    return {
        preset,
        maxLongEdge,
        targetBytes: rawTargetBytes,
        maxBytes,
        // Respect explicit `targetBytes` overrides by disabling both relative
        // tightening and preset minimum-savings rejection (retaining only
        // anti-inflation / zero-savings protection on fallback).
        ...(explicitTargetBytes === undefined && base.targetByteRatio !== undefined
            ? { targetByteRatio: base.targetByteRatio }
            : {}),
        ...(explicitTargetBytes === undefined && base.minSavingsRatio !== undefined
            ? { minSavingsRatio: base.minSavingsRatio }
            : {}),
        ...(explicitTargetBytes === undefined && base.minSavedBytes !== undefined
            ? { minSavedBytes: base.minSavedBytes }
            : {}),
    };
}
function isPositiveSafeInt(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
/**
 * Proportionally cap `(width, height)` so neither side exceeds `maxLongEdge`,
 * never enlarging smaller sources. Mirrors DSH's `longEdgeDimensions`.
 */
function capLongEdge(width, height, maxLongEdge) {
    const longEdge = Math.max(width, height);
    if (!Number.isFinite(longEdge) || longEdge <= 0 || longEdge <= maxLongEdge) {
        return { width, height };
    }
    const scale = maxLongEdge / longEdge;
    if (width >= height) {
        return {
            width: maxLongEdge,
            height: Math.max(1, Math.round(height * scale)),
        };
    }
    return {
        width: Math.max(1, Math.round(width * scale)),
        height: maxLongEdge,
    };
}
function isLossyMediaType(mediaType) {
    if (typeof mediaType !== 'string')
        return false;
    const normalized = mediaType.toLowerCase();
    return normalized === 'image/jpeg' || normalized === 'image/webp';
}
function minRatioBytesWithoutResize(policy) {
    const ratio = policy.targetByteRatio;
    const minSaved = policy.minSavedBytes;
    if (ratio !== undefined
        && Number.isFinite(ratio)
        && ratio > 0
        && ratio < 1
        && minSaved !== undefined
        && Number.isFinite(minSaved)
        && minSaved > 0) {
        return Math.max(MIN_RATIO_TIGHTEN_BYTES_WITHOUT_RESIZE, Math.ceil(minSaved / (1 - ratio)));
    }
    return MIN_RATIO_TIGHTEN_BYTES_WITHOUT_RESIZE;
}
function shouldApplyTargetByteRatio(ref, sourceWidth, sourceHeight, needsResize, policy) {
    if (policy.targetByteRatio === undefined
        || !Number.isFinite(policy.targetByteRatio)
        || policy.targetByteRatio <= 0
        || policy.targetByteRatio >= 1
        || !isPositiveSafeInt(ref.bytes)) {
        return false;
    }
    if (needsResize || ref.bytes > policy.targetBytes) {
        return true;
    }
    // Already-lossy images within the absolute byte budget skip secondary lossy
    // re-encoding so DSH passes the original bytes through without generation loss.
    if (isLossyMediaType(ref.mediaType)) {
        return false;
    }
    if (ref.bytes < minRatioBytesWithoutResize(policy)) {
        return false;
    }
    const sourcePixels = sourceWidth * sourceHeight;
    if (Number.isFinite(sourcePixels)
        && sourcePixels > 0
        && (ref.bytes / sourcePixels) < MIN_RATIO_TIGHTEN_BPP_WITHOUT_RESIZE) {
        return false;
    }
    return true;
}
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
export function tightenImageRequestTarget(ref, target, policy) {
    const sourceWidth = isPositiveSafeInt(ref.width) ? ref.width : target.width;
    const sourceHeight = isPositiveSafeInt(ref.height) ? ref.height : target.height;
    const byLongEdge = capLongEdge(sourceWidth, sourceHeight, policy.maxLongEdge);
    // Fit inside both the original route target box and the long-edge cap while
    // keeping the source aspect ratio intact.
    let width = byLongEdge.width;
    let height = byLongEdge.height;
    if (width > target.width || height > target.height) {
        const scale = Math.min(target.width / width, target.height / height);
        width = Math.max(1, Math.min(target.width, Math.round(width * scale)));
        height = Math.max(1, Math.min(target.height, Math.round(height * scale)));
    }
    const maxImageBytes = Math.max(1, Math.min(target.maxImageBytes, policy.maxBytes));
    const needsResize = width < sourceWidth || height < sourceHeight;
    let effectiveTargetBytes = policy.targetBytes;
    if (shouldApplyTargetByteRatio(ref, sourceWidth, sourceHeight, needsResize, policy)) {
        const relativeTarget = Math.max(1024, Math.floor(ref.bytes * policy.targetByteRatio));
        effectiveTargetBytes = Math.min(effectiveTargetBytes, relativeTarget);
    }
    const imageTargetBytes = Math.max(1, Math.min(target.imageTargetBytes, effectiveTargetBytes, maxImageBytes));
    if (width === target.width
        && height === target.height
        && maxImageBytes === target.maxImageBytes
        && imageTargetBytes === target.imageTargetBytes) {
        return target;
    }
    return {
        ...target,
        width,
        height,
        maxImageBytes,
        imageTargetBytes,
    };
}
/** Collect `attachmentId -> 'user' | 'tool'` across the messages of one LLM request. */
export function collectMessageImageSources(messages) {
    const map = new Map();
    if (!Array.isArray(messages))
        return map;
    for (const msg of messages) {
        if (typeof msg !== 'object' || msg === null)
            continue;
        const role = msg.role;
        const content = msg.content;
        if (!Array.isArray(content))
            continue;
        const source = role === 'user' ? 'user' : 'tool';
        for (const block of content) {
            if (typeof block !== 'object' || block === null)
                continue;
            const candidate = block;
            if (candidate.type !== 'image')
                continue;
            const attachmentId = candidate.attachment?.attachmentId;
            if (typeof attachmentId === 'string' && attachmentId !== '' && !map.has(attachmentId)) {
                map.set(attachmentId, source);
            }
        }
    }
    return map;
}
function dedupeKey(attachmentId, variantId) {
    return `${attachmentId}\0${variantId}`;
}
function latestSessionStep(session) {
    const events = session?.events;
    if (!Array.isArray(events))
        return {};
    for (let i = events.length - 1; i >= 0; i -= 1) {
        const ev = events[i];
        if (ev?.type !== 'step/start')
            continue;
        const data = ev.data;
        const turn = typeof data?.turn === 'number' && Number.isFinite(data.turn) ? data.turn : undefined;
        const step = typeof data?.step === 'number' && Number.isFinite(data.step) ? data.step : undefined;
        return {
            ...(turn !== undefined ? { turn } : {}),
            ...(step !== undefined ? { step } : {}),
        };
    }
    return {};
}
function sessionAlreadyRecorded(session, attachmentId, variantId) {
    const events = session.events;
    if (!Array.isArray(events))
        return false;
    for (let i = events.length - 1; i >= 0; i -= 1) {
        const ev = events[i];
        if (ev?.type !== IMAGE_COMPRESSED_EVENT_TYPE)
            continue;
        const data = ev.data;
        if (data?.attachmentId === attachmentId && data?.variantId === variantId)
            return true;
    }
    return false;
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
export const REQUEST_IMAGE_COMPRESSION_SESSION_CACHE_MAX = 500;
/** Bounded LRU capacity for in-process original-passthrough fallback memoization. */
export const REQUEST_IMAGE_COMPRESSION_FALLBACK_CACHE_MAX = 500;
function readResultBytes(rawResult) {
    if (typeof rawResult !== 'object' || rawResult === null)
        return undefined;
    const result = rawResult;
    const bytes = typeof result.bytes === 'number' ? result.bytes : result.data?.byteLength;
    return typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0 ? bytes : undefined;
}
function canFallbackToOriginal(ref, routeTarget) {
    return isPositiveSafeInt(ref.bytes)
        && isPositiveSafeInt(ref.width)
        && isPositiveSafeInt(ref.height)
        && ref.width <= routeTarget.width
        && ref.height <= routeTarget.height
        && ref.bytes <= routeTarget.maxImageBytes;
}
function isHostOriginalPassthrough(ref, effectiveTarget) {
    return isPositiveSafeInt(ref.bytes)
        && isPositiveSafeInt(ref.width)
        && isPositiveSafeInt(ref.height)
        && effectiveTarget.width >= ref.width
        && effectiveTarget.height >= ref.height
        && ref.bytes <= effectiveTarget.imageTargetBytes;
}
function shouldFallbackForInsufficientSavings(originalBytes, resultBytes, policy) {
    const savedBytes = originalBytes - resultBytes;
    // Always reject size inflation or zero-byte lossy re-encoding.
    if (savedBytes <= 0)
        return true;
    if (policy.minSavedBytes !== undefined
        && Number.isFinite(policy.minSavedBytes)
        && policy.minSavedBytes > 0
        && savedBytes < policy.minSavedBytes) {
        return true;
    }
    if (policy.minSavingsRatio !== undefined
        && Number.isFinite(policy.minSavingsRatio)
        && policy.minSavingsRatio > 0
        && (savedBytes / originalBytes) < policy.minSavingsRatio) {
        return true;
    }
    return false;
}
function buildPassthroughTarget(ref, routeTarget) {
    return {
        ...routeTarget,
        imageTargetBytes: Math.min(routeTarget.maxImageBytes, Math.max(routeTarget.imageTargetBytes, ref.bytes)),
    };
}
function fallbackCacheKey(ref, tighter, policy) {
    if (typeof ref.attachmentId !== 'string' || ref.attachmentId === '')
        return undefined;
    return [
        ref.attachmentId,
        tighter.width,
        tighter.height,
        tighter.imageTargetBytes,
        tighter.maxImageBytes,
        policy.minSavingsRatio ?? '',
        policy.minSavedBytes ?? '',
    ].join('\0');
}
export function mountRequestImageCompression(options) {
    const { ctx, isEnabled, getPolicy, compressionLog, logger } = options;
    const streamContext = new AsyncLocalStorage();
    const recordedBySession = new Map();
    const fallbackToOriginalCache = new Set();
    let disposed = false;
    const hasFallbackEntry = (key) => {
        if (!fallbackToOriginalCache.has(key))
            return false;
        fallbackToOriginalCache.delete(key);
        fallbackToOriginalCache.add(key);
        return true;
    };
    const rememberFallbackEntry = (key) => {
        if (fallbackToOriginalCache.has(key)) {
            fallbackToOriginalCache.delete(key);
        }
        fallbackToOriginalCache.add(key);
        while (fallbackToOriginalCache.size > REQUEST_IMAGE_COMPRESSION_FALLBACK_CACHE_MAX) {
            const oldestKey = fallbackToOriginalCache.keys().next().value;
            if (oldestKey === undefined)
                break;
            fallbackToOriginalCache.delete(oldestKey);
        }
    };
    const getRecordedSession = (sessionId) => {
        const existing = recordedBySession.get(sessionId);
        if (existing === undefined)
            return undefined;
        recordedBySession.delete(sessionId);
        recordedBySession.set(sessionId, existing);
        return existing;
    };
    const setRecordedSession = (sessionId, seen) => {
        if (recordedBySession.has(sessionId)) {
            recordedBySession.delete(sessionId);
        }
        recordedBySession.set(sessionId, seen);
        while (recordedBySession.size > REQUEST_IMAGE_COMPRESSION_SESSION_CACHE_MAX) {
            const oldestKey = recordedBySession.keys().next().value;
            if (oldestKey === undefined)
                break;
            recordedBySession.delete(oldestKey);
        }
    };
    // Hydrate the bounded in-memory dedupe cache once from the durable ledger so
    // restarting DSH does not re-emit `kind: 'compressed'` for images that were
    // already compressed in previous runs.
    let hydrated = compressionLog === undefined;
    const hydrationPromise = compressionLog === undefined
        ? Promise.resolve()
        : compressionLog.readAll().then((records) => {
            if (disposed)
                return;
            const bySession = new Map();
            for (const rec of records) {
                let entry = bySession.get(rec.sessionId);
                if (entry === undefined) {
                    entry = { lastTs: rec.ts, keys: new Set() };
                    bySession.set(rec.sessionId, entry);
                }
                else if (rec.ts > entry.lastTs) {
                    entry.lastTs = rec.ts;
                }
                entry.keys.add(dedupeKey(rec.attachmentId, rec.variantId));
            }
            const recentSessions = [...bySession.entries()]
                .sort((a, b) => a[1].lastTs - b[1].lastTs)
                .slice(-REQUEST_IMAGE_COMPRESSION_SESSION_CACHE_MAX);
            for (const [sessionId, entry] of recentSessions) {
                const existing = getRecordedSession(sessionId);
                if (existing !== undefined) {
                    for (const key of entry.keys)
                        existing.add(key);
                }
                else {
                    setRecordedSession(sessionId, entry.keys);
                }
            }
        }).catch(() => {
            // Best-effort hydration: fall back to live in-memory dedupe on read error.
        }).finally(() => {
            hydrated = true;
        });
    const recordCompressionIfNeeded = async (ref, policy, rawResult) => {
        const active = streamContext.getStore();
        if (active === undefined)
            return;
        const attachmentId = typeof ref.attachmentId === 'string' && ref.attachmentId !== '' ? ref.attachmentId : undefined;
        if (attachmentId === undefined)
            return;
        const result = (typeof rawResult === 'object' && rawResult !== null)
            ? rawResult
            : undefined;
        const compressedBytes = typeof result?.bytes === 'number'
            ? result.bytes
            : result?.data?.byteLength;
        const compressedWidth = typeof result?.width === 'number' ? result.width : undefined;
        const compressedHeight = typeof result?.height === 'number' ? result.height : undefined;
        const originalBytes = typeof ref.bytes === 'number' ? ref.bytes : undefined;
        if (compressedBytes === undefined || compressedWidth === undefined || compressedHeight === undefined || originalBytes === undefined) {
            return;
        }
        // Only report compression when byte size actually dropped; emitting a
        // "saved 0 B" event when re-encoding kept or increased size is misleading.
        if (!Number.isFinite(compressedBytes)
            || !Number.isFinite(originalBytes)
            || !Number.isFinite(compressedWidth)
            || !Number.isFinite(compressedHeight)
            || compressedBytes >= originalBytes) {
            return;
        }
        const variantId = typeof result?.variantId === 'string' && result.variantId !== ''
            ? result.variantId
            : `${policy.preset}:${compressedWidth}x${compressedHeight}:${compressedBytes}`;
        const source = active.imageSources.get(attachmentId) ?? 'user';
        const mediaType = typeof result?.mediaType === 'string' ? result.mediaType : (ref.mediaType ?? 'image/jpeg');
        const name = typeof ref.name === 'string' && ref.name !== '' ? ref.name : undefined;
        const ts = Date.now();
        if (!hydrated) {
            await hydrationPromise;
        }
        if (disposed)
            return;
        const sessions = ctx.get?.('sessions');
        const session = sessions?.get?.(active.sessionId);
        let seen = getRecordedSession(active.sessionId);
        const key = dedupeKey(attachmentId, variantId);
        let isFirstInSession = seen?.has(key) !== true;
        if (isFirstInSession && session !== undefined && sessionAlreadyRecorded(session, attachmentId, variantId)) {
            if (seen === undefined) {
                seen = new Set();
                setRecordedSession(active.sessionId, seen);
            }
            seen.add(key);
            isFirstInSession = false;
        }
        else if (isFirstInSession) {
            if (seen === undefined) {
                seen = new Set();
                setRecordedSession(active.sessionId, seen);
            }
            seen.add(key);
        }
        if (compressionLog !== undefined) {
            const stepInfo = (active.turn !== undefined && active.step !== undefined)
                ? { turn: active.turn, step: active.step }
                : latestSessionStep(session);
            const turn = active.turn ?? stepInfo.turn;
            const step = active.step ?? stepInfo.step;
            const logRecord = {
                ts,
                day: localDayKeyOf(ts),
                sessionId: active.sessionId,
                ...(turn !== undefined ? { turn } : {}),
                ...(step !== undefined ? { step } : {}),
                ...(active.provider !== undefined ? { provider: active.provider } : {}),
                ...(active.model !== undefined ? { model: active.model } : {}),
                attachmentId,
                variantId,
                source,
                preset: policy.preset,
                originalWidth: ref.width,
                originalHeight: ref.height,
                originalBytes,
                compressedWidth,
                compressedHeight,
                compressedBytes,
                savedBytes: originalBytes - compressedBytes,
                mediaType,
                ...(name !== undefined ? { name } : {}),
                kind: isFirstInSession ? 'compressed' : 'reused',
            };
            void compressionLog.append(logRecord);
        }
    };
    // Pass-through waterfall that binds `sessionId` and per-image role into
    // AsyncLocalStorage so `readImageRequest` knows which session triggered it.
    ctx.inject(['llm'], (llmCtx) => {
        llmCtx.on('llm/stream', function (reqOptions, next) {
            const raw = reqOptions;
            const sessionId = raw.sessionId;
            if (!isEnabled() || typeof sessionId !== 'string' || sessionId === '') {
                return next();
            }
            // Always bind the active session context even if initial `messages` carry
            // no image refs (e.g. injected downstream or resolved lazily), falling
            // back to `'user'` attribution so real compressions are never dropped.
            const imageSources = collectMessageImageSources(raw.messages);
            const active = {
                sessionId,
                ...(typeof raw.turn === 'number' && Number.isFinite(raw.turn) ? { turn: raw.turn } : {}),
                ...(typeof raw.step === 'number' && Number.isFinite(raw.step) ? { step: raw.step } : {}),
                ...(typeof raw.provider === 'string' && raw.provider !== '' ? { provider: raw.provider } : {}),
                ...(typeof raw.model === 'string' && raw.model !== '' ? { model: raw.model } : {}),
                imageSources,
            };
            return (async function* () {
                const iterable = streamContext.run(active, () => next());
                const iterator = iterable[Symbol.asyncIterator]();
                try {
                    for (;;) {
                        const step = await streamContext.run(active, () => iterator.next());
                        if (step.done === true)
                            return;
                        yield step.value;
                    }
                }
                finally {
                    if (typeof iterator.return === 'function') {
                        await iterator.return();
                    }
                }
            })();
        });
    });
    ctx.inject(['attachments'], (attachCtx) => {
        const attachments = attachCtx.attachments;
        if (attachments === undefined || typeof attachments.readImageRequest !== 'function') {
            logger?.info?.('[token-usage-context-health] attachments.readImageRequest is unavailable; request image compression inactive.');
            return;
        }
        attachCtx.effect(() => {
            const ownDescriptor = Object.getOwnPropertyDescriptor(attachments, 'readImageRequest');
            const original = attachments.readImageRequest;
            const wrapped = async (ref, target, signal) => {
                if (!isEnabled()) {
                    return original.call(attachments, ref, target, signal);
                }
                const policy = getPolicy();
                const tighter = tightenImageRequestTarget(ref, target, policy);
                if (tighter === target) {
                    return original.call(attachments, ref, target, signal);
                }
                const canFallback = canFallbackToOriginal(ref, target);
                const alreadyPassthrough = isHostOriginalPassthrough(ref, tighter);
                const fbKey = (canFallback && !alreadyPassthrough)
                    ? fallbackCacheKey(ref, tighter, policy)
                    : undefined;
                // Memoized in-process fallback: skip redundant reads of the low-savings
                // tightened variant on subsequent turns while remaining strictly pure in
                // `(ref, target, policy)` across restarts.
                if (canFallback && fbKey !== undefined && hasFallbackEntry(fbKey)) {
                    const passthroughTarget = buildPassthroughTarget(ref, target);
                    try {
                        const fallback = await original.call(attachments, ref, passthroughTarget, signal);
                        const fallbackBytes = readResultBytes(fallback);
                        if (fallbackBytes !== undefined && fallbackBytes <= target.maxImageBytes) {
                            return fallback;
                        }
                    }
                    catch (err) {
                        if (signal?.aborted)
                            throw err;
                        logger?.warn?.(`[token-usage-context-health] cached original pass-through fallback failed; retrying tightened read: ${err instanceof Error ? err.message : String(err)}`);
                    }
                    fallbackToOriginalCache.delete(fbKey);
                }
                const result = await original.call(attachments, ref, tighter, signal);
                const resultBytes = readResultBytes(result);
                // When `tighter` already satisfies DSH's zero-reencode pass-through
                // condition and the host returned original-sized bytes, avoid a
                // redundant pass-through call and do not pollute the fallback LRU.
                if (alreadyPassthrough && (resultBytes === undefined || resultBytes === ref.bytes)) {
                    return result;
                }
                // Guard against size inflation and low-savings lossy re-encodes when the
                // original already fits the route's dimensions and hard byte cap.
                if (resultBytes !== undefined
                    && canFallback
                    && shouldFallbackForInsufficientSavings(ref.bytes, resultBytes, policy)) {
                    const passthroughTarget = buildPassthroughTarget(ref, target);
                    try {
                        const fallback = await original.call(attachments, ref, passthroughTarget, signal);
                        const fallbackBytes = readResultBytes(fallback);
                        if (fallbackBytes !== undefined && fallbackBytes <= target.maxImageBytes) {
                            if (fbKey !== undefined) {
                                rememberFallbackEntry(fbKey);
                            }
                            return fallback;
                        }
                    }
                    catch (err) {
                        if (signal?.aborted)
                            throw err;
                        logger?.warn?.(`[token-usage-context-health] original pass-through fallback failed; keeping tightened image: ${err instanceof Error ? err.message : String(err)}`);
                    }
                }
                await recordCompressionIfNeeded(ref, policy, result);
                return result;
            };
            attachments.readImageRequest = wrapped;
            return () => {
                fallbackToOriginalCache.clear();
                // Inspect the own property descriptor rather than `attachments.readImageRequest`
                // directly: Cordis service proxies re-bind function properties on `get`, so
                // `attachments.readImageRequest === wrapped` would fail on a proxied service.
                const currentDescriptor = Object.getOwnPropertyDescriptor(attachments, 'readImageRequest');
                if (currentDescriptor?.value !== wrapped)
                    return;
                if (ownDescriptor !== undefined) {
                    Object.defineProperty(attachments, 'readImageRequest', ownDescriptor);
                }
                else {
                    delete attachments.readImageRequest;
                }
            };
        }, 'token-usage-context-health: request image compression');
    });
    ctx.effect(() => () => {
        disposed = true;
        recordedBySession.clear();
        fallbackToOriginalCache.clear();
    }, 'token-usage-context-health: clear image compression dedupe cache');
}
//# sourceMappingURL=request-image-compression.js.map