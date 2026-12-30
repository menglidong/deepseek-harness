/**
 * Bounded module-level LRU snapshot cache for `UsageView` and `CostPill`.
 * `UsageView` keys entries by `${focusId}|${scope}` (`session` or `tree`) so
 * switching back and forth between Chat and Usage (or revisiting a recently
 * viewed session/scope) paints the last known summary on the very first frame
 * while a silent background fetch refreshes it. `CostPill` shares the `tree`
 * (`fields=session`) entries for its per-model breakdown and keeps a companion
 * LRU cache for its solo-session `self` (`fields=chip`) read.
 *
 * @module token-usage/client/usage-view-cache
 */
import type { SessionChipStatsPayload, SessionDetailStatsPayload } from '../wire.ts';
/** Maximum number of entries retained in each in-memory LRU cache. */
export declare const USAGE_VIEW_CACHE_MAX_ENTRIES = 32;
/** Cache key scope dimension (`session` alone vs `tree` subtree). */
export type UsageViewCacheScope = 'session' | 'tree';
/** Cached summary payload paired with its client-side settle timestamp. */
export interface UsageViewCacheEntry<T = SessionDetailStatsPayload> {
    summary: T;
    fetchedAt: number;
}
/** Build the stable LRU key `${focusId}|${scope}`. */
export declare function usageViewCacheKey(focusId: string, scope: UsageViewCacheScope): string;
/** Read a cached session-detail snapshot and promote it to most-recently-used. */
export declare function getUsageViewCache(focusId: string, scope: UsageViewCacheScope): UsageViewCacheEntry<SessionDetailStatsPayload> | undefined;
/** Store or refresh a session-detail snapshot, evicting the least-recently-used entry if full. */
export declare function setUsageViewCache(focusId: string, scope: UsageViewCacheScope, summary: SessionDetailStatsPayload, fetchedAt?: number): void;
/** Remove one `(focusId, scope)` snapshot (e.g. on explicit user retry). */
export declare function deleteUsageViewCache(focusId: string, scope: UsageViewCacheScope): void;
/** Read a cached solo-session (`fields=chip`) snapshot for `CostPill`, promoting it in LRU order. */
export declare function getCostPillSelfCache(sessionId: string): UsageViewCacheEntry<SessionChipStatsPayload> | undefined;
/** Store or refresh a solo-session (`fields=chip`) snapshot for `CostPill`. */
export declare function setCostPillSelfCache(sessionId: string, summary: SessionChipStatsPayload, fetchedAt?: number): void;
/** Clear all cached snapshots (pricing/association invalidation & test isolation). */
export declare function clearUsageViewCache(): void;
//# sourceMappingURL=usage-view-cache.d.ts.map