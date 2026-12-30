/**
 * History sync: replay every persisted session log and append the request
 * rows the log does not already hold, deduped by request id. Rows come from
 * `assistant/message` events (plain requests), `compaction/summary` events
 * (the summarize provider calls, unless disabled), `turn/end` events
 * whose reason is an LLM error (terminal failed requests), and `llm/retry`
 * events (failed attempts that the retry plugin then scheduled another try
 * for). The sync runs automatically ONCE, on the first startup after
 * installation (gated by the initialized marker). A session whose stored
 * log fails to load or validate is skipped and counted, never fatal to
 * the run — one unreadable file must not keep the rest of the history
 * out of the ledger.
 *
 * Reads go through the handle persistence seam the running host exposes:
 * `list({ signal })` then `open(id, 'read')` / `read()` / `close()` per
 * session.
 *
 * @module token-usage/sync
 */
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session';
import type { SessionMeta, SessionMetaPatch } from './session-meta.ts';
import { type UsageRecord } from './usage-record.ts';
import type { UsageLog } from './usage-log.ts';
import { type ContextHealthRollupSummary } from './wire.ts';
/** Outcome of one sync run. */
export interface SyncResult {
    /** Rows appended to the log. */
    added: number;
    /** Requests already present in the log (deduped). */
    skipped: number;
    /** Rows removed because no readable session log reproduced them: relics of
     * an older stored format, whose event coordinates the host rewrote when it
     * migrated the log to the current format generation. */
    removed: number;
    /** Sessions whose stored log failed to load or validate. Their rows are
     * absent from this run; every such session is reported through
     * {@link SyncDeps.onSessionFailure} and counted here. */
    failedSessions: number;
    /** Rows whose `sessionId` was corrected in place during reconcile (for
     * example, a parent `assistant/message` previously misattributed to a fork
     * child). Omitted when zero. */
    reassigned?: number;
    /** Session events skipped because the DeepSeek chat importer synthesized
     * them (imported replies and their excluded-reply turn errors, see
     * `isImportedHistoryEvent`). Omitted when zero. */
    ignoredImported?: number;
    /** Non-subagent sessions whose context health summary was evaluated and
     * persisted during this sync run. Omitted when zero. */
    contextHealthScanned?: number;
}
/**
 * One progress tick of a long sync: the host forwards these to the card so the
 * user can see how far the manual scan has gotten. The first tick is emitted
 * before the first session is read (so the bar shows `0/total` immediately),
 * and one tick follows each completed session. `total` is the session count
 * seen at the start of the run; a session that appears mid-run does not
 * change it.
 */
export interface SyncProgressTick {
    /** Sessions fully processed so far. */
    processed: number;
    /** Total sessions this run intends to walk (frozen at the start). */
    total: number;
    /** Rows appended to the log so far. */
    added: number;
    /** Rows skipped by dedupe so far. */
    skipped: number;
    /** Rows removed by the closing reconcile pass so far. Stays zero until the
     * walk finishes: the pass needs every readable session to have spoken. */
    removed: number;
    /** Sessions skipped so far because their stored log failed to load or
     * validate; they count as processed for the progress bar. */
    failedSessions: number;
    /** Importer-synthesized events skipped so far; omitted while zero. */
    ignoredImported?: number;
    /** Non-subagent sessions whose context health summary has been evaluated so
     * far; omitted while zero. */
    contextHealthScanned?: number;
}
/**
 * The header facts the metadata index captures (the duck-typed projection
 * of the host's `SessionHeader`): the working directory, the subagent
 * classification, and the parent lineage. All three are immutable per
 * session, so one upsert per session per run suffices.
 */
export interface SessionHeaderFacts {
    cwd?: string;
    /** Host origin tag (`'subagent'` or `'side'`; ordinary forks omit it). */
    origin?: string | undefined;
    parentSession?: string;
    agentPreset?: string;
}
/** The metadata sink the sync folds identity facts into (duck-typed for
 * tests; the host passes a {@link SessionMetaStore}). */
export interface SyncMetaSink {
    /** Merge one session's fields (latest-wins per key, or fill-only). */
    upsert(id: string, patch: SessionMeta, options?: {
        fillOnly?: boolean;
    }): Promise<void>;
    /** Merge many sessions' fields in one read-merge-write. Optional: a sink
     * without it receives a batch one `upsert` at a time, with each entry's
     * fill-only flag preserved. */
    upsertMany?(entries: readonly SessionMetaPatch[]): Promise<void>;
}
/** One stored session as the host's `list` reports it: the id rides the
 * detached header snapshot. */
export type SyncSessionEntry = {
    readonly header: {
        readonly id: SessionId;
    };
};
/** One open read handle onto a stored session. The host's real handle also
 * carries `append`/`flush` and an `eventState` beside `read`'s events; the
 * sync needs only this much. */
export interface SyncSessionHandle {
    /** The immutable stored header, fixed when the handle was opened. */
    readonly header?: SessionHeaderFacts | undefined;
    /** Exact fork-inherited prefix length when supplied by the host persistence
     * handle (0 for unseeded sessions; undefined on older hosts). */
    readonly inheritedEventCount?: number | undefined;
    /** The log slice; with no arguments, the whole log from seq 0. */
    read(offset?: number, length?: number, options?: {
        signal?: AbortSignal;
    }): Promise<{
        events: readonly SessionEvent[];
    }>;
    /** Release the handle — idempotent. On a read handle this frees local
     * resources only: a read handle never takes write ownership, so it runs
     * beside the host's writer (and beside another process's). */
    close(): Promise<void>;
}
/**
 * The persistence surface the sync needs (duck-typed for tests; the host
 * passes its `ctx.sessionPersistence`):
 *
 * - `list({ signal })` reports every stored session as a header snapshot
 *   (`header.id`).
 * - `open(id, 'read')` yields a handle whose `read()` returns the log while
 *   `header` carries the identity facts.
 */
export interface SyncPersistence {
    /** Every materialized session, in arbitrary order. */
    list(options?: {
        signal?: AbortSignal;
    }): Promise<readonly SyncSessionEntry[]>;
    /** One read handle onto a stored session. */
    open(id: SessionId, access: 'read', options?: {
        signal?: AbortSignal;
    }): Promise<SyncSessionHandle>;
}
/**
 * The ledger surface the sync needs (duck-typed for tests): the host passes
 * the {@link UsageLog}, tests pass an in-memory twin.
 */
export type SyncLog = Pick<UsageLog, 'scan' | 'ids' | 'record' | 'reconcile'>;
/** Dependencies of one sync run. */
export interface SyncDeps {
    persistence: SyncPersistence;
    log: SyncLog;
    /** Whether the sync records `compaction/summary` events (default true,
     * mirroring the `recordCompaction` config). */
    recordCompaction?: boolean;
    /** Metadata sink for the session table's identity fields: the walk folds
     * each session's latest-wins `session/title` text, its immutable header
     * facts (cwd, lineage), and the subagent identity / team-mode selection
     * its own `subagent/catalog`, `subagent/descriptor` and `team/mode`
     * events state. Absent → no metadata capture (the usage walk still runs). */
    meta?: SyncMetaSink;
    /** Called once per session whose stored log failed to load or validate
     * (the session is then skipped). The host uses this to log which session
     * and why; aborts raised through `signal` are re-thrown, never reported. */
    onSessionFailure?: (id: SessionId, error: unknown) => void;
    /** Whether the closing reconcile pass runs (default true). The boot path
     * passes false: a first-run install has no stale rows to drop, and the
     * pass would delay the marker write that a concurrent data-directory
     * migration waits behind. */
    reconcile?: boolean;
    /** Optional single-pass context health evaluator: invoked in-memory for each
     * non-subagent session already loaded during history sync, returning scalar
     * health metadata persisted alongside `SessionMeta`. Failures on individual
     * sessions are caught and skipped so history sync never aborts. */
    evaluateContextHealth?: (input: {
        sessionId: string;
        events: readonly SessionEvent[];
        records: readonly UsageRecord[];
        agentPreset?: string;
    }) => ContextHealthRollupSummary | null | undefined;
    /** Called when `evaluateContextHealth` throws for a single session. */
    onContextHealthFailure?: (id: SessionId, error: unknown) => void;
}
/** One generation-normalized read surface: {@link syncHistory} walks sessions
 * through this and never sees the seam split again. */
export interface SessionReader {
    /** Every materialized session id, in arbitrary order. */
    list(signal?: AbortSignal): Promise<readonly SessionId[]>;
    /** Immutable logical event log of one session, with its header facts. */
    read(id: SessionId, signal?: AbortSignal): Promise<{
        events: readonly SessionEvent[];
        meta?: SessionHeaderFacts | undefined;
    }>;
}
/**
 * Normalize the handle persistence seam into the generation-free read surface
 * {@link syncHistory} walks.
 *
 * The reader is built once per sync, never once per session.
 * @param persistence - the host's `ctx.sessionPersistence` (or a test twin).
 * @returns the normalized reader.
 */
export declare function readerOf(persistence: SyncPersistence): SessionReader;
/**
 * The latest-wins `session/title` text of one event, or undefined: the
 * event type is host-merged (`dsh-session-title`), so the plugin reads the
 * payload duck-typed and tolerantly — a non-string or empty title is
 * skipped, never fabricated. Exported for the live recorder, which folds
 * the same event into the same index.
 */
export declare function titleOfEvent(event: SessionEvent): string | undefined;
/** The identity one parent's `subagent/catalog` entry states for a direct
 * child, already in the metadata row's own field names (so a caller merges
 * it as-is). Every field but `childId` is optional: `subagentName` exists
 * only on version-3 entries, and the label is optional on one-shot and
 * external ones. */
export type SubagentCatalogFact = Pick<SessionMeta, 'subagentName' | 'subagentLabel' | 'subagentMode'> & {
    childId: string;
};
/**
 * Read a parent's `subagent/catalog` event duck-typed, or undefined when
 * the event is none or names no child. The payload `version` is
 * deliberately not checked — the plugin takes whatever recognizable fields
 * an entry carries, so a future version that keeps these field names needs
 * no change here, and an unfamiliar `mode` simply reads as "none stated".
 * Exported for the live recorder, which folds the same event into the same
 * index.
 */
export declare function subagentCatalogOfEvent(event: SessionEvent): SubagentCatalogFact | undefined;
/** The identity a child's own `subagent/descriptor` states, in the metadata
 * row's field names. It never carries a name (only the parent's catalog
 * does) and never `external` (an external child has no session to write a
 * descriptor into). */
export type SubagentDescriptorFact = Pick<SessionMeta, 'subagentLabel' | 'subagentMode'>;
/**
 * Read a child's `subagent/descriptor` event duck-typed, or undefined when
 * the event is none or states no field this build recognizes. Same
 * version-agnostic tolerance as {@link subagentCatalogOfEvent}.
 */
export declare function subagentDescriptorOfEvent(event: SessionEvent): SubagentDescriptorFact | undefined;
/**
 * The team-mode selection a runtime root's `team/mode` event states, or
 * undefined when the event is none or carries no boolean.
 */
export declare function teamModeOfEvent(event: SessionEvent): boolean | undefined;
/**
 * Whether an event is the fork-boundary marker inserted after a child's
 * inherited prefix (`session/end-seed { inherited: true }`). Ordinary resume
 * markers (`{}`) carry no `inherited: true` flag and return false.
 */
export declare function isInheritedSeedMarker(event: SessionEvent): boolean;
/**
 * Locate the last `session/end-seed { inherited: true }` marker in a full event
 * log, or `-1` when none exists. Scanning from the tail handles nested forks
 * (`A -> B -> C`), whose copied prefix may retain an ancestor's earlier marker.
 */
export declare function findLastInheritedSeedIndex(events: readonly SessionEvent[]): number;
/**
 * Whether a live `session/event` delivery belongs to `session` rather than
 * its fork-inherited prefix. Prefers `session.isOwnSeq(event.seq)`, falls back
 * to comparing `event.seq` against `session.inheritedEventCount`, and defaults
 * to true for older hosts or minimal test doubles without fork metadata.
 */
export declare function isOwnSessionEvent(session: unknown, event: SessionEvent): boolean;
/**
 * Append every missing request row. The log's dedupe set is rebuilt from the
 * data files first, so a second run is a no-op and rows recorded live in a
 * previous process are not duplicated.
 * @param deps - persistence and the shared log.
 * @param onTick - optional progress callback; fires once before the first
 * session (with `processed: 0` and the final `total`), then once per session
 * as it finishes. The card passes this to drive its progress bar; the
 * one-shot startup sync omits it.
 * @param signal - cancellation; an aborted run throws `AbortError`.
 */
export declare function syncHistory(deps: SyncDeps, onTick?: (tick: SyncProgressTick) => void, signal?: AbortSignal): Promise<SyncResult>;
/**
 * Run the gated automatic work, then persist the markers:
 * - No `initializedAt` — the first-run backfill: one full sync (which also
 *   folds the metadata), then both markers land together.
 * - `initializedAt` present, `metaSyncedAt` absent — a pre-session-table
 *   install owes exactly one metadata backfill: run the same sync once
 *   more (every usage row dedupes to a no-op write; the walk lands the
 *   titles and header facts the old build never stored), then stamp
 *   `metaSyncedAt`.
 * - Both markers present — nothing to do.
 * A crash before the marker write leaves the marker absent, so the next
 * startup re-runs — a no-op thanks to dedupe and idempotent upserts.
 * @param deps - persistence and the shared log (with the metadata sink).
 * @param dir - the data directory holding the markers.
 * @returns the sync outcome, or null when both markers were already set.
 */
export declare function autoSyncIfNeeded(deps: SyncDeps, dir: string): Promise<SyncResult | null>;
//# sourceMappingURL=sync.d.ts.map