/**
 * Session-metadata index of the token-usage plugin: `sessions.json` in the
 * data directory, mapping sessionId → the identity fields the settings
 * page's session table renders — the log-backed latest-wins `session/title`
 * text (folded by this plugin, not by the host's title package), the
 * immutable `SessionHeader` facts (cwd, subagent origin, parent session),
 * the subagent identity (semantic name, delegation label, lifecycle mode)
 * and the root session's team-mode selection.
 *
 * The index is a derived cache: every field is recoverable from the session
 * logs, so a missing or malformed file reads as empty and the next manual
 * or automatic full sync rebuilds it — no incremental repair. Writes go
 * through one serialized queue (concurrent upserts cannot trample each
 * other) and land atomically (temp file + rename), and reads carry an
 * mtime stamp cache so the hot stats route never reparses an unchanged
 * file. The file lives inside the data directory and moves with it.
 *
 * @module token-usage/session-meta
 */
import { type LoggerLike } from './log.ts';
import { type ContextHealthRollupSummary, type SubagentMode } from './wire.ts';
/** One session's identity fields; absent fields are omitted, never null. */
export interface SessionMeta {
    /** Latest `session/title` text (host-normalized); omitted when the log
     * never carried a title event (some subagents, old data). */
    title?: string;
    /** Session header's working directory; omitted when the header had none. */
    cwd?: string;
    /** Derived-session classification from the header (`'subagent'` for
     * delegated subagents, `'side'` for side conversations); omitted for
     * top-level sessions and ordinary forks. */
    origin?: 'subagent' | 'side';
    /** The parent session of a subagent child. For a local child it is the
     * header's fact; for an external child (which has no session, so no
     * header) it is the session whose `subagent/catalog` lists it. An
     * external entry deliberately carries no `origin`, which is what keeps it
     * out of the lineage index and every subtree scope. */
    parentSession?: string;
    /** Semantic name (`researcher`, `agent-1`, …) the PARENT's
     * `subagent/catalog` v3 gave this child; omitted for children created
     * before named subagents existed (catalog v0–v2 carry no name). */
    subagentName?: string;
    /** Delegation label — the short description the child was created with.
     * The parent's catalog entry is the source; the child's own
     * `subagent/descriptor` fills it in when the catalog states none. */
    subagentLabel?: string;
    /** Lifecycle mode from the catalog / descriptor; omitted when neither
     * stated a mode this build recognizes. */
    subagentMode?: SubagentMode;
    /** The session's own `team/mode` selection (written only by a runtime
     * root; children inherit it by walking up to their root). Omitted when
     * the log never recorded one. */
    teamMode?: boolean;
    /** 6-scalar context health rollup summary persisted on session settlement
     * (ADR-0001 / Step 2 zero-refactor contract). Never carries tool bodies. */
    contextHealth?: ContextHealthRollupSummary;
}
/** The on-disk shape: one entry per known session id. */
export type SessionMetaIndex = Record<string, SessionMeta>;
/** One row of a batched upsert. */
export interface SessionMetaPatch {
    /** The session the patch applies to. */
    id: string;
    /** Fields to merge in; every present field is latest-wins per key. */
    patch: SessionMeta;
    /**
     * Fill-only merge: a field the index already holds is kept. For facts a
     * weaker source states — a child's own `subagent/descriptor` label — that
     * a stronger source, the parent's `subagent/catalog`, may already have
     * supplied in an earlier batch or an earlier run. Without this the merge
     * would depend on which session the sync walk happened to read first.
     */
    fillOnly?: boolean;
}
/**
 * Read/write access to one data directory's session-metadata index.
 * Reads hit an mtime-stamp cache; writes serialize on one promise chain
 * and persist atomically. Every failure degrades to "empty index" —
 * the next full sync rebuilds the file from the logs.
 */
export declare class SessionMetaStore {
    private readonly dir;
    private readonly logger;
    private cache;
    private queue;
    constructor(dir: string, logger?: LoggerLike);
    /** Drop the cached parse (data-directory relocation, test seams). */
    invalidate(): void;
    /**
     * Read the index. A missing, malformed, or partially unusable file reads
     * as the entries that survived coercion (an empty object when none do) —
     * the index is rebuildable, so corruption never blocks a stats read.
     */
    read(): Promise<SessionMetaIndex>;
    /**
     * Merge one session's fields into the index. Every field is latest-wins
     * per key: a title upsert overwrites (the caller folds the title events),
     * and header facts are idempotent (the header is immutable). A patch
     * whose values all match the current index is a no-op, so repeated syncs
     * and live ticks do not rewrite the file. Serialized: a second upsert
     * waits for the first's read-merge-write to settle.
     * @param id - the session the patch applies to.
     * @param patch - the fields to merge.
     * @param options - `fillOnly` keeps every field the index already holds
     *   (see {@link SessionMetaPatch.fillOnly}).
     */
    upsert(id: string, patch: SessionMeta, options?: {
        fillOnly?: boolean;
    }): Promise<void>;
    /**
     * Merge many sessions' fields in ONE read-merge-write. A parent session
     * with dozens of subagents folds one catalog entry per child, so the
     * history sync lands them together instead of rewriting (and re-serializing
     * the whole index) once per child. Entries apply in order; a repeated id
     * merges onto what the earlier entry in this batch already produced.
     * The batch is a no-op when nothing changed.
     */
    upsertMany(entries: readonly SessionMetaPatch[]): Promise<void>;
    /** Settle every queued write (the migration's quiescence point). */
    flush(): Promise<void>;
    /** Persist atomically: a crash mid-write leaves the old or the new file. */
    private write;
}
//# sourceMappingURL=session-meta.d.ts.map