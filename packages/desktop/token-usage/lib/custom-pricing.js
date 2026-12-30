/** Durable local custom unit prices for models absent from the cloud price table. */
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { modelKey } from "./model-resolution.js";
import { AssociationError, exactFields, isAssociationName } from "./pricing-associations.js";
export const CUSTOM_PRICING_FILE = 'custom-pricing.json';
const TMP_FILE = `${CUSTOM_PRICING_FILE}.tmp`;
function isNonNegativeRate(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
function isCurrency(value) {
    return value === 'CNY' || value === 'USD';
}
const ALLOWED_PRICE_KEYS = new Set([
    'modelId',
    'currency',
    'inputPerMillion',
    'outputPerMillion',
    'cacheReadPerMillion',
    'cacheWritePerMillion',
]);
export function coerceCustomModelPrice(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return null;
    const row = value;
    for (const key of Object.keys(row)) {
        if (!ALLOWED_PRICE_KEYS.has(key))
            return null;
    }
    if (!isAssociationName(row.modelId) || !isCurrency(row.currency))
        return null;
    if (!isNonNegativeRate(row.inputPerMillion) || !isNonNegativeRate(row.outputPerMillion))
        return null;
    if (row.cacheReadPerMillion !== undefined && !isNonNegativeRate(row.cacheReadPerMillion))
        return null;
    if (row.cacheWritePerMillion !== undefined && !isNonNegativeRate(row.cacheWritePerMillion))
        return null;
    return {
        modelId: row.modelId,
        currency: row.currency,
        inputPerMillion: row.inputPerMillion,
        outputPerMillion: row.outputPerMillion,
        ...(row.cacheReadPerMillion !== undefined ? { cacheReadPerMillion: row.cacheReadPerMillion } : {}),
        ...(row.cacheWritePerMillion !== undefined ? { cacheWritePerMillion: row.cacheWritePerMillion } : {}),
    };
}
export function coerceCustomPricing(value) {
    if (!exactFields(value, ['version', 'revision', 'prices']) || value.version !== 1
        || !Number.isSafeInteger(value.revision) || value.revision < 0 || !Array.isArray(value.prices)) {
        return null;
    }
    const keys = new Set();
    const prices = [];
    for (const raw of value.prices) {
        const entry = coerceCustomModelPrice(raw);
        if (entry === null)
            return null;
        const key = modelKey(entry.modelId);
        if (keys.has(key))
            return null;
        keys.add(key);
        prices.push(entry);
    }
    return { version: 1, revision: value.revision, prices };
}
/** Missing file reads as empty; malformed or unreadable durable choices are never erased. */
export async function readCustomPricing(dir) {
    let source;
    try {
        source = await readFile(join(dir, CUSTOM_PRICING_FILE), 'utf8');
    }
    catch (error) {
        if (error.code === 'ENOENT') {
            return { state: 'ready', source: null, file: { version: 1, revision: 0, prices: [] } };
        }
        return { state: 'unavailable', source: null, error: 'unreadable' };
    }
    let value;
    try {
        value = JSON.parse(source);
    }
    catch {
        return { state: 'unavailable', source, error: 'invalid-json' };
    }
    const file = coerceCustomPricing(value);
    return file === null ? { state: 'unavailable', source, error: 'invalid-file' } : { state: 'ready', source, file };
}
/** Caller holds the directory queue. Verify both the directory epoch and
 * original bytes immediately before replacing durable custom prices. */
export async function writeCustomPricing(dir, expected, file, verifyDirectory) {
    const path = join(dir, CUSTOM_PRICING_FILE);
    const tmp = join(dir, TMP_FILE);
    await mkdir(dir, { recursive: true });
    try {
        await writeFile(tmp, JSON.stringify(file) + '\n', 'utf8');
        const source = await readFile(path, 'utf8').catch((error) => {
            if (error.code === 'ENOENT')
                return null;
            throw error;
        });
        verifyDirectory();
        if (source !== expected.source)
            throw new AssociationError('revision-conflict');
        await rename(tmp, path);
    }
    finally {
        await unlink(tmp).catch(() => undefined);
    }
}
//# sourceMappingURL=custom-pricing.js.map