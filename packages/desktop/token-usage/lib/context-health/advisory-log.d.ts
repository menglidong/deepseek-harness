/**
 * Persistent append-only ledger (`<dataDir>/context-advisories.jsonl`) for
 * active-compaction advisories and explicit model decisions (`compact_context`
 * / `defer_compaction` / silent ignore).
 *
 * Kept strictly separate from billing `usage-*.jsonl` shards so advisory
 * telemetry never pollutes token/cost accounting or rollups. Subsequent
 * updates for the same `id` (e.g. `pending` -> `accepted` -> `succeeded` with
 * `savedTokens`) append a newer JSONL line and fold by `id` on read.
 *
 * @module token-usage/context-health/advisory-log
 */
import { type LoggerLike } from '../log.ts';
import type { SessionMeta } from '../session-meta.ts';
import type { ContextAdvisoryCompactionStatus, ContextAdvisoryLevel, ContextAdvisoryOutcome, GlobalAdvisoryOverview, RequestAdvisoryMarker, RequestAdvisoryView, RequestDetailView, RequestPoint } from '../wire.ts';
/** File name under `<dataDir>` storing active-compaction interaction records. */
export declare const CONTEXT_ADVISORIES_FILE = "context-advisories.jsonl";
/** Durable record persisted in `context-advisories.jsonl`. */
export interface ContextAdvisoryRecord {
    id: string;
    sessionId: string;
    /** Wall time (epoch ms) when the advisory was emitted (or proactive call occurred). */
    ts: number;
    /** Local date key `YYYY-MM-DD` derived from `ts` for fast day-range filtering. */
    day: string;
    step: number;
    model?: string;
    level: ContextAdvisoryLevel;
    triggerReason: string;
    occupancyPct: number;
    activeTokens: number;
    outcome: ContextAdvisoryOutcome;
    decisionAt?: number;
    reason?: string;
    retainMode?: 'normal' | 'aggressive';
    cooldownSteps?: number;
    compactionStatus?: ContextAdvisoryCompactionStatus;
    tokensBefore?: number;
    tokensAfter?: number;
    savedTokens?: number;
    proactive?: true;
}
/** Local `YYYY-MM-DD` key matching `stats.ts` day bucketing. */
export declare function localDayKeyOf(time: number): string;
/**
 * Directory-aware, serialized append-only store with an in-memory folded map
 * keyed by advisory `id`. Safe across directory relocations and concurrent calls.
 */
export declare class ContextAdvisoryLog {
    private readonly currentDir;
    private readonly logger;
    private cachedDir;
    private byId;
    private loaded;
    private loadPromise;
    private writeChain;
    constructor(currentDir: () => string, logger?: LoggerLike);
    /** Clear in-memory cache (directory relocation or invalidation). */
    clear(): void;
    private ensureLoaded;
    /** Record or update one advisory lifecycle snapshot (sync in-memory + serialized disk append). */
    upsert(record: ContextAdvisoryRecord): Promise<void>;
    /** Wait for any pending disk writes to settle (used by tests, relocation, and clean shutdown). */
    flush(): Promise<void>;
    /** Read all folded advisory records ordered by `ts` ascending. */
    readAll(): Promise<readonly ContextAdvisoryRecord[]>;
    /** Read folded advisory records for one session (or set of sessions), ordered by `ts` ascending. */
    readForSessions(sessionIds: readonly string[]): Promise<readonly ContextAdvisoryRecord[]>;
}
/** Convert a durable advisory record to a compact inline view for `RequestPool`. */
export declare function toRequestAdvisoryView(rec: ContextAdvisoryRecord): RequestAdvisoryView;
/** Convert a durable advisory record to a compact baseline marker for `TrendChart`. */
export declare function toRequestAdvisoryMarker(rec: ContextAdvisoryRecord): RequestAdvisoryMarker;
/**
 * Attach advisory interactions onto the corresponding main-request rows inside
 * `RequestPool` by anchoring each advisory timestamp `ts` to the earliest main
 * request whose `orderAt` starts at/after `ts - 1500ms` (with a bounded
 * fallback to the nearest main request within 60s when only `recordTime` exists).
 */
export declare function attachAdvisoriesToRequestDetails(items: readonly RequestDetailView[], advisories: readonly ContextAdvisoryRecord[]): RequestDetailView[];
/**
 * Attach advisory markers onto raw per-request trend points (time-ascending)
 * before bucketing/sequencing so every trend view (time or sequence) renders
 * baseline markers and tooltips accurately.
 */
export declare function attachAdvisoriesToRequestPoints(points: readonly RequestPoint[], advisories: readonly ContextAdvisoryRecord[]): RequestPoint[];
/**
 * Build the global Context Checkup advisory overview filtered by the active
 * day range, optional project session subset, and optional model filter.
 */
export declare function buildGlobalAdvisoryOverview(records: readonly ContextAdvisoryRecord[], options?: {
    from?: string;
    to?: string;
    model?: string;
    projectSessionIds?: ReadonlySet<string>;
    meta?: ReadonlyMap<string, SessionMeta> | Readonly<Record<string, SessionMeta>>;
}): GlobalAdvisoryOverview;
//# sourceMappingURL=advisory-log.d.ts.map