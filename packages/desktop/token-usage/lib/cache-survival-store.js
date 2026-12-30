/**
 * In-memory memo of extracted `CacheTransitionSample[]` over the recent
 * rolling window. Records come from the shared `record-cache` (frozen day
 * files parsed once, today's file re-read on change), so a refresh after a
 * new request re-extracts from memory instead of re-reading history from
 * disk. The data stays 100% rebuildable from `usage-YYYY-MM-DD.jsonl`.
 *
 * @module token-usage/cache-survival-store
 */
import { DEFAULT_SAMPLE_MAX_AGE_DAYS, extractCacheTransitionSamples, } from "./cache-survival.js";
import { consoleLogger } from "./log.js";
import { readCachedRecords, recordCacheGeneration } from "./record-cache.js";
const dirCaches = new Map();
function localDayKey(ms) {
    const date = new Date(ms);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}
/** Drop cached transition samples (test seam or data-directory relocation). */
export function clearCacheSurvivalStore(dir) {
    if (dir === undefined)
        dirCaches.clear();
    else
        dirCaches.delete(dir);
}
/**
 * Load recent `CacheTransitionSample[]` for `dir`, re-extracting only when the
 * shared record cache changed, the local day rolled over, or the
 * canonical-model version changed.
 * @param dir - the plugin's data directory.
 * @param options - window, clock, canonicalizer, and logger.
 * @returns transition samples sorted by settlement time.
 */
export async function readRecentCacheSamples(dir, options = {}) {
    const nowMs = options.nowMs ?? Date.now();
    const maxAgeDays = options.maxAgeDays ?? DEFAULT_SAMPLE_MAX_AGE_DAYS;
    const logger = options.logger ?? consoleLogger;
    const records = await readCachedRecords(dir, () => new Date(nowMs), logger);
    const fingerprint = [
        String(recordCacheGeneration(dir) ?? ''),
        String(maxAgeDays),
        localDayKey(nowMs),
        options.canonicalVersion ?? '',
    ].join('|');
    const cached = dirCaches.get(dir);
    if (cached !== undefined && cached.fingerprint === fingerprint) {
        return cached.samples;
    }
    const samples = extractCacheTransitionSamples(records, {
        maxAgeDays,
        nowMs,
        ...(options.canonicalModel !== undefined ? { canonicalModel: options.canonicalModel } : {}),
    });
    dirCaches.set(dir, { fingerprint, samples });
    return samples;
}
//# sourceMappingURL=cache-survival-store.js.map