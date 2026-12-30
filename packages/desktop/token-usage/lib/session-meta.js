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
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { consoleLogger } from "./log.js";
import { coerceContextHealthRollupSummary } from "./rollup.js";
import { samePersistedToolAttribution } from "./tool-attribution.js";
import { isSubagentMode } from "./wire.js";
const SESSIONS_FILE = 'sessions.json';
const TMP_FILE = 'sessions.json.tmp';
/** Every mergeable field, in file order. */
const META_TEXT_KEYS = ['title', 'cwd', 'parentSession', 'subagentName', 'subagentLabel'];
const META_KEYS = [...META_TEXT_KEYS, 'origin', 'subagentMode', 'teamMode', 'contextHealth'];
function isMeta(value) {
    if (typeof value !== 'object' || value === null)
        return null;
    const raw = value;
    const meta = {};
    for (const key of META_TEXT_KEYS) {
        const field = raw[key];
        if (typeof field === 'string' && field !== '')
            meta[key] = field;
    }
    if (raw.origin === 'subagent' || raw.origin === 'side')
        meta.origin = raw.origin;
    if (isSubagentMode(raw.subagentMode))
        meta.subagentMode = raw.subagentMode;
    if (typeof raw.teamMode === 'boolean')
        meta.teamMode = raw.teamMode;
    const contextHealth = coerceContextHealthRollupSummary(raw.contextHealth);
    if (contextHealth !== null)
        meta.contextHealth = contextHealth;
    // A row with no usable field is dropped: it carries nothing the table
    // or the fold reads, and skipping it keeps a hand-edited file honest.
    return Object.keys(meta).length === 0 ? null : meta;
}
function isIndex(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    return Object.values(value).every(entry => entry === null || typeof entry === 'object');
}
/** Coerce an unknown document into the index, dropping unusable rows. */
function coerceIndex(value) {
    if (!isIndex(value))
        return {};
    const out = {};
    for (const [id, entry] of Object.entries(value)) {
        if (id === '')
            continue;
        const meta = isMeta(entry);
        if (meta !== null)
            out[id] = meta;
    }
    return out;
}
function sameModelTrail(left, right) {
    if (left === undefined || right === undefined)
        return left === right;
    if (left.length !== right.length)
        return false;
    for (let i = 0; i < left.length; i += 1) {
        const a = left[i];
        const b = right[i];
        if (a.model !== b.model || a.provider !== b.provider || a.turns !== b.turns)
            return false;
    }
    return true;
}
function sameContextHealth(left, right) {
    if (left === undefined || right === undefined)
        return left === right;
    return left.version === right.version
        && left.scannedAt === right.scannedAt
        && left.peakContextTokens === right.peakContextTokens
        && left.avoidableWaste === right.avoidableWaste
        && left.prefixRetention === right.prefixRetention
        && left.staleDragCost === right.staleDragCost
        && left.effectivePressure === right.effectivePressure
        && left.healthLevel === right.healthLevel
        && left.triggerReason === right.triggerReason
        && left.currency === right.currency
        && left.pricingReliable === right.pricingReliable
        && left.cacheWasteCost === right.cacheWasteCost
        && left.failedRetryCost === right.failedRetryCost
        && left.contextWindow === right.contextWindow
        && left.activeContextTokens === right.activeContextTokens
        && left.oldToolRatio === right.oldToolRatio
        && left.latestCompactionPageFaults === right.latestCompactionPageFaults
        && left.modelSwitchCount === right.modelSwitchCount
        && sameModelTrail(left.modelTrail, right.modelTrail)
        && samePersistedToolAttribution(left.toolAttribution, right.toolAttribution);
}
/** Merge `patch` onto `current` (latest-wins per key, or fill-only). */
function mergeMeta(current, patch, fillOnly) {
    const merged = { ...current };
    for (const key of META_KEYS) {
        const value = patch[key];
        if (value === undefined)
            continue;
        if (fillOnly && merged[key] !== undefined)
            continue;
        if (key === 'contextHealth') {
            const clean = coerceContextHealthRollupSummary(value);
            if (clean === null)
                continue;
            const prevPeak = merged.contextHealth?.peakContextTokens ?? 0;
            merged.contextHealth = {
                ...clean,
                peakContextTokens: Math.max(prevPeak, clean.peakContextTokens),
            };
            continue;
        }
        // Every key of META_KEYS exists on SessionMeta with patch's own type.
        merged[key] = value;
    }
    return merged;
}
/** Whether two entries agree on every field (an absent one reads as equal
 * to an absent one). */
function sameMeta(left, right) {
    if (left === undefined || right === undefined)
        return left === right;
    return META_KEYS.every(key => key === 'contextHealth'
        ? sameContextHealth(left.contextHealth, right.contextHealth)
        : left[key] === right[key]);
}
/**
 * Read/write access to one data directory's session-metadata index.
 * Reads hit an mtime-stamp cache; writes serialize on one promise chain
 * and persist atomically. Every failure degrades to "empty index" —
 * the next full sync rebuilds the file from the logs.
 */
export class SessionMetaStore {
    dir;
    logger;
    cache;
    queue = Promise.resolve();
    constructor(dir, logger = consoleLogger) {
        this.dir = dir;
        this.logger = logger;
    }
    /** Drop the cached parse (data-directory relocation, test seams). */
    invalidate() {
        this.cache = undefined;
    }
    /**
     * Read the index. A missing, malformed, or partially unusable file reads
     * as the entries that survived coercion (an empty object when none do) —
     * the index is rebuildable, so corruption never blocks a stats read.
     */
    async read() {
        const path = join(this.dir, SESSIONS_FILE);
        let stamp;
        try {
            const info = await stat(path);
            stamp = { size: info.size, mtimeMs: info.mtimeMs };
        }
        catch {
            this.cache = undefined;
            return {};
        }
        if (this.cache !== undefined && this.cache.size === stamp.size && this.cache.mtimeMs === stamp.mtimeMs) {
            return this.cache.index;
        }
        let text;
        try {
            text = await readFile(path, 'utf8');
        }
        catch (error) {
            this.logger.error('[token-usage] cannot read sessions.json:', error);
            this.cache = undefined;
            return {};
        }
        let value;
        try {
            value = JSON.parse(text);
        }
        catch {
            this.logger.error('[token-usage] sessions.json is not valid JSON; treating as absent');
            this.cache = undefined;
            return {};
        }
        const index = coerceIndex(value);
        this.cache = { index, size: stamp.size, mtimeMs: stamp.mtimeMs };
        return index;
    }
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
    upsert(id, patch, options) {
        if (id === '')
            return Promise.resolve();
        return this.upsertMany([{ id, patch, ...(options?.fillOnly === true ? { fillOnly: true } : {}) }]);
    }
    /**
     * Merge many sessions' fields in ONE read-merge-write. A parent session
     * with dozens of subagents folds one catalog entry per child, so the
     * history sync lands them together instead of rewriting (and re-serializing
     * the whole index) once per child. Entries apply in order; a repeated id
     * merges onto what the earlier entry in this batch already produced.
     * The batch is a no-op when nothing changed.
     */
    upsertMany(entries) {
        const task = this.queue.then(async () => {
            // Shallow-copy: `read` may hand back the cache's own object, and a
            // failed write below must not leave the cache mutated past the disk.
            const index = { ...await this.read() };
            const batch = new Map();
            for (const { id, patch, fillOnly } of entries) {
                if (id === '')
                    continue;
                const merged = mergeMeta(batch.has(id) ? batch.get(id) : index[id], patch, fillOnly === true);
                batch.set(id, Object.keys(merged).length === 0 ? undefined : merged);
            }
            let changed = false;
            for (const [id, merged] of batch) {
                if (sameMeta(index[id], merged))
                    continue;
                if (merged === undefined)
                    continue;
                index[id] = merged;
                changed = true;
            }
            if (!changed)
                return;
            await this.write(index);
            this.cache = undefined;
        });
        // A failed write must not poison the chain for later upserts.
        this.queue = task.catch(() => { });
        return task;
    }
    /** Settle every queued write (the migration's quiescence point). */
    flush() {
        return this.queue;
    }
    /** Persist atomically: a crash mid-write leaves the old or the new file. */
    async write(index) {
        const target = join(this.dir, SESSIONS_FILE);
        const tmp = join(this.dir, TMP_FILE);
        await writeFile(tmp, JSON.stringify(index), 'utf8');
        await rename(tmp, target);
    }
}
//# sourceMappingURL=session-meta.js.map