/**
 * The per-day rollup store of the token-usage plugin: an on-disk aggregate of
 * every frozen (pre-today) day file. Live appends go to the event's own day
 * file, so a history sync or refile can write through a frozen file; the
 * stats read drops the rollup after those writes (see index.ts) and rebuilds
 * it. The stats read also advances the rollup lazily: whenever unabsorbed
 * frozen files exist, they are folded in and the rollup is rewritten
 * atomically (temp file + rename, like the sync marker). A missing or
 * malformed rollup simply reads as absent and is rebuilt from the day files.
 *
 * @module token-usage/rollup
 */
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { consoleLogger } from "./log.js";
import { coerceRecord, AUX_KINDS, isWebTool, WEB_SEARCH_TOOL } from "./usage-record.js";
import { MAX_PERSISTED_MODEL_TRAIL_SEGMENTS } from "./wire.js";
import { coercePersistedToolAttribution } from "./tool-attribution.js";
const ROLLUP_FILE = 'rollup.json';
const TMP_FILE = 'rollup.json.tmp';
const rollupQueues = new Map();
let rollupTmpSeq = 0;
/**
 * Serialize every read-modify-write and invalidation of `<dir>/rollup.json`
 * within this process so concurrent settlements, summary rebuilds, and
 * invalidations never interleave writes or race on temp files.
 */
export async function withRollupLock(dir, task) {
    const previous = rollupQueues.get(dir) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(task);
    rollupQueues.set(dir, run);
    try {
        return await run;
    }
    finally {
        if (rollupQueues.get(dir) === run)
            rollupQueues.delete(dir);
    }
}
/**
 * The aggregate shape this build writes and expects. Bump when a totals
 * dimension gains a field the folding must carry (the timing accumulators
 * behind the performance view made shape 2, its valid latency count made
 * shape 3, the provider route key on rate/session cells plus the
 * byProvider dimension made shape 4, and the provider route key on
 * byHour/auxRows made shape 5, hourly rate cells made shape 6, and the
 * streaming output/elapsed accumulators behind the effective speed made
 * shape 7).
 * An older shape rebuilds from the day files on the next stats read, through
 * the same path as a pricing-fingerprint change. If the source is unavailable,
 * the previous aggregate still supplies usage.
 */
export const ROLLUP_AGGREGATE_FORMAT = 7;
/** The rollup file name, exported so callers (e.g. the post-sync
 * invalidation in index.ts) can drop the derived state by one authority. */
export { ROLLUP_FILE as ROLLUP_FILE_NAME };
export { TMP_FILE as ROLLUP_TMP_FILE_NAME };
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/u;
function isTotals(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const totals = value;
    return ['requests', 'inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens']
        .every(key => typeof totals[key] === 'number' && Number.isFinite(totals[key]));
}
function isDayRow(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const row = value;
    return typeof row.day === 'string' && DAY_KEY.test(row.day) && isTotals(row.totals);
}
const HOUR_KEY = /^\d{4}-\d{2}-\d{2}T\d{2}$/u;
function isHourRow(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const row = value;
    return typeof row.hour === 'string' && HOUR_KEY.test(row.hour)
        && typeof row.model === 'string' && isTotals(row.totals)
        && (row.provider === undefined || typeof row.provider === 'string');
}
function isModelRow(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const row = value;
    return typeof row.model === 'string' && isTotals(row.totals);
}
function isProviderRow(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const row = value;
    return typeof row.provider === 'string' && isTotals(row.totals);
}
function isRateKey(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const key = value;
    return ['ruleStart', 'ruleEnd', 'tier', 'slot'].every(field => typeof key[field] === 'number' && Number.isFinite(key[field]));
}
function isHourRateRow(value) {
    return isHourRow(value) && 'rate' in value && isRateKey(value.rate);
}
function isRateRow(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const row = value;
    return typeof row.day === 'string' && DAY_KEY.test(row.day)
        && typeof row.model === 'string' && isRateKey(row.rate) && isTotals(row.totals)
        && (row.provider === undefined || typeof row.provider === 'string');
}
function modeledActivityCount(rows) {
    let count = 0;
    for (const row of rows) {
        if (row.model !== '')
            count += row.totals.requests + (row.totals.failures ?? 0);
    }
    return count;
}
function isSessionRow(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const row = value;
    return typeof row.sessionId === 'string'
        && typeof row.day === 'string' && DAY_KEY.test(row.day)
        && typeof row.model === 'string' && isRateKey(row.rate)
        && (row.provider === undefined || typeof row.provider === 'string')
        && typeof row.lastTime === 'number' && Number.isFinite(row.lastTime)
        && isTotals(row.totals);
}
const AUX_KIND_SET = new Set(AUX_KINDS);
function isAuxKind(value) {
    return typeof value === 'string' && AUX_KIND_SET.has(value);
}
function isAuxRow(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const row = value;
    return isAuxKind(row.auxKind)
        && typeof row.day === 'string' && DAY_KEY.test(row.day)
        && typeof row.model === 'string' && isRateKey(row.rate) && isTotals(row.totals)
        && (row.provider === undefined || typeof row.provider === 'string');
}
function isNonNegative(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
function isHealthLevel(value) {
    return value === 'ok' || value === 'warn' || value === 'critical';
}
const TRIGGER_REASON_SET = new Set([
    'healthy',
    'materiality-gated',
    'axis-locality',
    'axis-rot',
    'axis-pressure',
    'multiplier-pressure-x-locality',
    'compaction-page-fault',
]);
function isTriggerReason(value) {
    return typeof value === 'string' && TRIGGER_REASON_SET.has(value);
}
function isDisplayCurrency(value) {
    return value === 'CNY' || value === 'USD';
}
/** Validate and strip any unknown keys from a persisted context health summary.
 * Accepts both the legacy 6-scalar Step 1 shape and the extended Step 2A shape,
 * physically dropping any unexpected keys (tool outputs, file lists, etc.). */
export function coerceContextHealthRollupSummary(value) {
    if (typeof value !== 'object' || value === null)
        return null;
    const raw = value;
    if (!isNonNegative(raw.peakContextTokens))
        return null;
    if (raw.avoidableWaste !== null && !isNonNegative(raw.avoidableWaste))
        return null;
    if (raw.prefixRetention !== null && (typeof raw.prefixRetention !== 'number' || !Number.isFinite(raw.prefixRetention) || raw.prefixRetention < 0 || raw.prefixRetention > 1))
        return null;
    if (raw.staleDragCost !== null && !isNonNegative(raw.staleDragCost))
        return null;
    if (!isNonNegative(raw.effectivePressure))
        return null;
    if (!isHealthLevel(raw.healthLevel))
        return null;
    const out = {
        peakContextTokens: raw.peakContextTokens,
        avoidableWaste: raw.avoidableWaste,
        prefixRetention: raw.prefixRetention,
        staleDragCost: raw.staleDragCost,
        effectivePressure: raw.effectivePressure,
        healthLevel: raw.healthLevel,
    };
    if (raw.version === 1)
        out.version = 1;
    if (typeof raw.scannedAt === 'number' && Number.isFinite(raw.scannedAt) && raw.scannedAt > 0) {
        out.scannedAt = Math.round(raw.scannedAt);
    }
    if (isTriggerReason(raw.triggerReason))
        out.triggerReason = raw.triggerReason;
    if (raw.currency === null || isDisplayCurrency(raw.currency))
        out.currency = raw.currency;
    if (typeof raw.pricingReliable === 'boolean')
        out.pricingReliable = raw.pricingReliable;
    if (raw.cacheWasteCost === null || isNonNegative(raw.cacheWasteCost)) {
        out.cacheWasteCost = raw.cacheWasteCost;
    }
    if (raw.failedRetryCost === null || isNonNegative(raw.failedRetryCost)) {
        out.failedRetryCost = raw.failedRetryCost;
    }
    if (isNonNegative(raw.contextWindow))
        out.contextWindow = Math.round(raw.contextWindow);
    if (isNonNegative(raw.activeContextTokens))
        out.activeContextTokens = Math.round(raw.activeContextTokens);
    if (typeof raw.oldToolRatio === 'number' && Number.isFinite(raw.oldToolRatio) && raw.oldToolRatio >= 0 && raw.oldToolRatio <= 1) {
        out.oldToolRatio = raw.oldToolRatio;
    }
    if (isNonNegative(raw.latestCompactionPageFaults)) {
        out.latestCompactionPageFaults = Math.floor(raw.latestCompactionPageFaults);
    }
    if (isNonNegative(raw.modelSwitchCount) && raw.modelSwitchCount > 0) {
        out.modelSwitchCount = Math.floor(raw.modelSwitchCount);
    }
    if (Array.isArray(raw.modelTrail)) {
        const trail = [];
        for (const item of raw.modelTrail) {
            if (typeof item !== 'object' || item === null)
                continue;
            const seg = item;
            if (typeof seg.model !== 'string' || seg.model === '')
                continue;
            if (typeof seg.turns !== 'number' || !Number.isFinite(seg.turns) || seg.turns < 1)
                continue;
            trail.push({
                model: seg.model,
                ...(typeof seg.provider === 'string' && seg.provider !== '' ? { provider: seg.provider } : {}),
                turns: Math.floor(seg.turns),
            });
            if (trail.length >= MAX_PERSISTED_MODEL_TRAIL_SEGMENTS)
                break;
        }
        if (trail.length > 0)
            out.modelTrail = trail;
    }
    if (raw.toolAttribution !== undefined) {
        const toolAttribution = coercePersistedToolAttribution(raw.toolAttribution);
        if (toolAttribution !== undefined)
            out.toolAttribution = toolAttribution;
    }
    return out;
}
function coerceContextHealthMap(value) {
    if (value === undefined)
        return undefined;
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return undefined;
    const out = {};
    for (const [sessionId, entry] of Object.entries(value)) {
        if (sessionId === '')
            continue;
        const summary = coerceContextHealthRollupSummary(entry);
        if (summary !== null)
            out[sessionId] = summary;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}
function isWebRow(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const row = value;
    return typeof row.day === 'string' && DAY_KEY.test(row.day)
        && typeof row.model === 'string'
        && (row.tool === undefined || isWebTool(row.tool))
        && isNonNegative(row.calls) && isNonNegative(row.failures);
}
function isRollupFile(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const rollup = value;
    return typeof rollup.upto === 'string' && DAY_KEY.test(rollup.upto)
        && (rollup.pricingFingerprint === undefined || typeof rollup.pricingFingerprint === 'string')
        && (rollup.aggregateFormat === undefined || (typeof rollup.aggregateFormat === 'number' && Number.isInteger(rollup.aggregateFormat)))
        && (rollup.sourceFiles === undefined || (Array.isArray(rollup.sourceFiles)
            && rollup.sourceFiles.every(name => typeof name === 'string' && /^usage-\d{4}-\d{2}-\d{2}\.jsonl$/u.test(name))))
        && isTotals(rollup.total)
        && Array.isArray(rollup.byDay) && rollup.byDay.every(isDayRow)
        && (rollup.byHour === undefined ? typeof rollup.aggregateFormat === 'number' && rollup.aggregateFormat >= 6
            : Array.isArray(rollup.byHour) && rollup.byHour.every(isHourRow))
        && Array.isArray(rollup.byModel) && rollup.byModel.every(isModelRow)
        && (rollup.byProvider === undefined || (Array.isArray(rollup.byProvider) && rollup.byProvider.every(isProviderRow)))
        && Array.isArray(rollup.rateRows) && rollup.rateRows.every(isRateRow)
        && (rollup.auxRows === undefined || (Array.isArray(rollup.auxRows) && rollup.auxRows.every(isAuxRow)))
        && (rollup.webRows === undefined || (Array.isArray(rollup.webRows) && rollup.webRows.every(isWebRow)))
        // A missing legacy dimension requires a rebuild, but usable totals
        // must survive when the raw history needed for that rebuild is lost.
        && (rollup.bySession === undefined || (Array.isArray(rollup.bySession) && rollup.bySession.every(isSessionRow)))
        && Array.isArray(rollup.recent);
}
/**
 * Load the rollup of one data directory. A missing, malformed, or
 * structurally invalid rollup reads as null — the caller then rebuilds it
 * from the day files, so corruption never blocks the stats read. Invalid
 * entries inside the recent window are dropped instead of failing the whole
 * rollup, mirroring how malformed JSONL lines are skipped.
 * @param dir - the plugin's data directory.
 */
export async function readRollup(dir, logger = consoleLogger) {
    let text;
    try {
        text = await readFile(join(dir, ROLLUP_FILE), 'utf8');
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return null;
        logger.error('[token-usage] cannot read rollup:', error);
        return null;
    }
    let value;
    try {
        value = JSON.parse(text);
    }
    catch {
        // A torn or hand-edited rollup rebuilds from the day files.
        return null;
    }
    if (!isRollupFile(value))
        return null;
    const recent = value.recent
        .map(coerceRecord)
        .filter((record) => record !== null);
    const contextHealthBySession = coerceContextHealthMap(value.contextHealthBySession);
    const { contextHealthBySession: _rawContextHealth, hourRateRows, ...rest } = value;
    const validHourRates = Array.isArray(hourRateRows) && hourRateRows.every(isHourRateRow)
        && (hourRateRows.length > 0 || (value.byModel.length === 0 && !value.byHour?.length));
    const completeHourRates = validHourRates && (value.aggregateFormat !== ROLLUP_AGGREGATE_FORMAT
        || modeledActivityCount(hourRateRows) === modeledActivityCount(value.rateRows));
    return {
        ...rest,
        recent,
        auxRows: value.auxRows ?? [],
        webRows: (value.webRows ?? []).map(row => ({ ...row, tool: row.tool ?? WEB_SEARCH_TOOL })),
        byProvider: value.byProvider ?? [],
        ...(contextHealthBySession !== undefined ? { contextHealthBySession } : {}),
        ...(validHourRates ? { hourRateRows } : {}),
        ...(!completeHourRates ? { requiresRebuild: true } : {}),
        // A missing provider dimension needs the rebuild, like the missing
        // session dimension: the aggregate rebuilds from the day files, so the
        // dimension backfills over the absorbed history. Reading it as an empty
        // dimension instead would serve a vendor table that is empty while the
        // totals stay whole — the two would no longer reconcile.
        ...(value.byProvider === undefined ? { requiresRebuild: true } : {}),
        ...(value.bySession === undefined ? { bySession: [], requiresRebuild: true } : {}),
    };
}
/**
 * Persist the rollup atomically (temp file + rename), so a crash mid-write
 * leaves either the old or the new rollup, never a torn one.
 * @param dir - the plugin's data directory.
 * @param rollup - the rollup to persist.
 */
export async function writeRollup(dir, rollup) {
    const target = join(dir, ROLLUP_FILE);
    rollupTmpSeq += 1;
    const tmp = join(dir, `${TMP_FILE}.${String(process.pid)}.${String(rollupTmpSeq)}`);
    const sanitizedHealth = coerceContextHealthMap(rollup.contextHealthBySession);
    const { byHour, contextHealthBySession: _dropped, ...plain } = rollup;
    const deriveHours = rollup.aggregateFormat === ROLLUP_AGGREGATE_FORMAT && !rollup.requiresRebuild && rollup.hourRateRows !== undefined
        && (rollup.hourRateRows.length > 0 || (rollup.byModel.length === 0 && !byHour?.length));
    const toWrite = {
        ...plain,
        ...(!deriveHours && byHour !== undefined ? { byHour } : {}),
        ...(sanitizedHealth !== undefined ? { contextHealthBySession: sanitizedHealth } : {}),
    };
    try {
        await writeFile(tmp, JSON.stringify(toWrite), 'utf8');
        await rename(tmp, target);
    }
    catch (error) {
        await unlink(tmp).catch(() => undefined);
        throw error;
    }
}
/**
 * Patch one session's 6-scalar context health summary into an existing on-disk
 * rollup when one is present. Serialized via {@link withRollupLock} so
 * concurrent settlements never race with `buildSummary` or `invalidateSummary`.
 * No-op when `rollup.json` does not exist yet (same-day sessions persist
 * immediately through `SessionMetaStore` and merge once the rollup is written).
 */
export async function patchRollupContextHealth(dir, sessionId, summary, logger = consoleLogger) {
    if (sessionId === '')
        return false;
    const clean = coerceContextHealthRollupSummary(summary);
    if (clean === null)
        return false;
    return withRollupLock(dir, async () => {
        const rollup = await readRollup(dir, logger);
        if (rollup === null)
            return false;
        const prev = rollup.contextHealthBySession?.[sessionId];
        const merged = {
            ...clean,
            peakContextTokens: Math.max(prev?.peakContextTokens ?? 0, clean.peakContextTokens),
        };
        await writeRollup(dir, {
            ...rollup,
            contextHealthBySession: {
                ...(rollup.contextHealthBySession ?? {}),
                [sessionId]: merged,
            },
        });
        return true;
    });
}
//# sourceMappingURL=rollup.js.map