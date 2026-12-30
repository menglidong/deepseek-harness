/**
 * In-memory memo of extracted `CacheTransitionSample[]` over the recent
 * rolling window. Records come from the shared `record-cache` (frozen day
 * files parsed once, today's file re-read on change), so a refresh after a
 * new request re-extracts from memory instead of re-reading history from
 * disk. The data stays 100% rebuildable from `usage-YYYY-MM-DD.jsonl`.
 *
 * @module token-usage/cache-survival-store
 */
import { type CacheTransitionSample } from './cache-survival.ts';
import { type LoggerLike } from './log.ts';
/** Drop cached transition samples (test seam or data-directory relocation). */
export declare function clearCacheSurvivalStore(dir?: string): void;
/** Options for {@link readRecentCacheSamples}. */
export interface ReadRecentSamplesOptions {
    readonly maxAgeDays?: number;
    readonly nowMs?: number;
    readonly canonicalModel?: (model: string) => string;
    /** Changes whenever `canonicalModel` maps differently, forcing re-extraction. */
    readonly canonicalVersion?: string;
    readonly logger?: LoggerLike;
}
/**
 * Load recent `CacheTransitionSample[]` for `dir`, re-extracting only when the
 * shared record cache changed, the local day rolled over, or the
 * canonical-model version changed.
 * @param dir - the plugin's data directory.
 * @param options - window, clock, canonicalizer, and logger.
 * @returns transition samples sorted by settlement time.
 */
export declare function readRecentCacheSamples(dir: string, options?: ReadRecentSamplesOptions): Promise<readonly CacheTransitionSample[]>;
//# sourceMappingURL=cache-survival-store.d.ts.map