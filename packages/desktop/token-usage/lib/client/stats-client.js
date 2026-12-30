/**
 * Unified browser client and runtime decoders for `/token-usage/stats`.
 *
 * Callers pass a locally discriminated {@link StatsQueryRequest} so TypeScript
 * derives the exact response contract (`WholeStatsView`, `ProvidersStatsPayload`,
 * `SessionChipStatsPayload`, or `SessionDetailStatsPayload`) without adding
 * any new fields to the wire JSON. Every response is decoded from `unknown`:
 * required fields are checked for type, array shape, and finite numbers,
 * explicit wrong `scope` values fail loud so callers never cache garbage, and
 * optional newer fields fall back cleanly on older hosts.
 *
 * @module token-usage/client/stats-client
 */
import { ANNUAL_REPORT_PATH, BILL_SHARE_PATH, DEFAULT_USD_EXCHANGE_RATE, STATS_PATH, encodeStatsQuery, serializeProviderCostMultipliers, } from "../wire.js";
const EMPTY_TOTALS = {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
};
const EMPTY_AUX = {
    total: EMPTY_TOTALS,
    cost: 0,
    byKind: [],
};
const EMPTY_WEB = {
    calls: 0,
    failures: 0,
    byTool: [],
};
function isPlainObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
}
function isUsageTotals(value) {
    if (!isPlainObject(value))
        return false;
    return isFiniteNumber(value['requests'])
        && isFiniteNumber(value['inputTokens'])
        && isFiniteNumber(value['outputTokens'])
        && isFiniteNumber(value['cacheReadTokens'])
        && isFiniteNumber(value['cacheWriteTokens']);
}
function decodeCostState(value) {
    if (value === undefined)
        return 'ready';
    if (value === 'ready' || value === 'pricing-unavailable' || value === 'history-incomplete')
        return value;
    return null;
}
function decodeCurrency(value) {
    if (value === undefined)
        return 'CNY';
    if (value === 'CNY' || value === 'USD')
        return value;
    return null;
}
function decodeExchangeRate(value) {
    if (value === undefined)
        return DEFAULT_USD_EXCHANGE_RATE;
    return isFiniteNumber(value) && value > 0 ? value : null;
}
function decodeStringArray(value) {
    if (value === undefined)
        return [];
    if (!Array.isArray(value))
        return null;
    for (const item of value) {
        if (typeof item !== 'string')
            return null;
    }
    return value;
}
function decodeProviderNamesMap(value) {
    if (!isPlainObject(value))
        return undefined;
    const names = {};
    for (const [key, label] of Object.entries(value)) {
        if (typeof label === 'string' && label !== '')
            names[key] = label;
    }
    return names;
}
function decodeProviderCostMultipliers(value) {
    if (!isPlainObject(value))
        return undefined;
    return serializeProviderCostMultipliers(value);
}
function isCostedModelRow(value) {
    return isPlainObject(value)
        && typeof value['model'] === 'string'
        && isUsageTotals(value['totals'])
        && isFiniteNumber(value['cost']);
}
function isCostedProviderRow(value) {
    return isPlainObject(value)
        && typeof value['provider'] === 'string'
        && isUsageTotals(value['totals'])
        && isFiniteNumber(value['cost']);
}
function isAvailableProviderOption(value) {
    return isPlainObject(value)
        && typeof value['id'] === 'string'
        && value['id'] !== ''
        && (value['name'] === undefined || typeof value['name'] === 'string');
}
function isUsageDayRow(value) {
    return isPlainObject(value)
        && typeof value['day'] === 'string'
        && isUsageTotals(value['totals']);
}
const HEATMAP_DAY_KEY = /^\d{4}-\d{2}-\d{2}$/u;
function isUsageHeatmapDay(value) {
    return isPlainObject(value)
        && typeof value['day'] === 'string'
        && HEATMAP_DAY_KEY.test(value['day'])
        && isFiniteNumber(value['tokens'])
        && value['tokens'] >= 0
        && isFiniteNumber(value['requests'])
        && value['requests'] >= 0
        && (value['cost'] === undefined || (isFiniteNumber(value['cost']) && value['cost'] >= 0));
}
function isPeriodComparison(value) {
    return isPlainObject(value)
        && typeof value['currentFrom'] === 'string'
        && HEATMAP_DAY_KEY.test(value['currentFrom'])
        && typeof value['currentTo'] === 'string'
        && HEATMAP_DAY_KEY.test(value['currentTo'])
        && isFiniteNumber(value['spanDays'])
        && Number.isInteger(value['spanDays'])
        && value['spanDays'] >= 1
        && typeof value['previousFrom'] === 'string'
        && HEATMAP_DAY_KEY.test(value['previousFrom'])
        && typeof value['previousTo'] === 'string'
        && HEATMAP_DAY_KEY.test(value['previousTo'])
        && isUsageTotals(value['previousTotal'])
        && (value['previousCost'] === undefined || (isFiniteNumber(value['previousCost']) && value['previousCost'] >= 0));
}
function isUsageHourRow(value) {
    return isPlainObject(value)
        && typeof value['hour'] === 'string'
        && typeof value['model'] === 'string'
        && isUsageTotals(value['totals']);
}
function decodeCheckedArray(value, guard, required) {
    if (value === undefined)
        return required ? null : [];
    if (!Array.isArray(value))
        return null;
    for (const item of value) {
        if (!guard(item))
            return null;
    }
    return value;
}
function decodeOptionalArray(value) {
    if (value === undefined)
        return undefined;
    return Array.isArray(value) ? value : null;
}
function isToolAttributionItemShape(value) {
    if (!isPlainObject(value))
        return false;
    const buckets = value['sizeBuckets'];
    return typeof value['toolName'] === 'string'
        && value['toolName'] !== ''
        && (value['sourceKind'] === 'mcp' || value['sourceKind'] === 'builtin' || value['sourceKind'] === 'plugin')
        && typeof value['sourceId'] === 'string'
        && isFiniteNumber(value['calls'])
        && value['calls'] >= 0
        && isFiniteNumber(value['totalOutTokens'])
        && value['totalOutTokens'] >= 0
        && isFiniteNumber(value['rereadTokens'])
        && value['rereadTokens'] >= 0
        && (value['rereadCost'] === null || (isFiniteNumber(value['rereadCost']) && value['rereadCost'] >= 0))
        && Array.isArray(buckets)
        && buckets.length === 4
        && buckets.every(v => isFiniteNumber(v) && v >= 0);
}
function isToolAttributionShape(value) {
    if (!isPlainObject(value))
        return false;
    return isFiniteNumber(value['totalCalls'])
        && value['totalCalls'] >= 0
        && isFiniteNumber(value['totalOutTokens'])
        && value['totalOutTokens'] >= 0
        && isFiniteNumber(value['rereadTokens'])
        && value['rereadTokens'] >= 0
        && (value['rereadCost'] === null || (isFiniteNumber(value['rereadCost']) && value['rereadCost'] >= 0))
        && Array.isArray(value['items'])
        && value['items'].every(isToolAttributionItemShape);
}
function sanitizeSessionToolAttribution(raw) {
    return isToolAttributionShape(raw) ? raw : undefined;
}
function sanitizeGlobalToolAttribution(raw) {
    if (!isToolAttributionShape(raw))
        return undefined;
    const obj = raw;
    if (obj['currency'] !== 'CNY' && obj['currency'] !== 'USD')
        return undefined;
    return raw;
}
function decodeOptionalObject(value) {
    if (value === undefined)
        return undefined;
    return isPlainObject(value) ? value : null;
}
function decodeOptionalFiniteNumber(value) {
    if (value === undefined)
        return undefined;
    return isFiniteNumber(value) ? value : null;
}
function invalidResponse(intent, detail) {
    return new Error(`unexpected stats ${intent} response: ${detail}`);
}
/** Encode one local query intent into the existing `/token-usage/stats` URL. */
export function statsQueryUrl(request) {
    switch (request.intent) {
        case 'providers':
            return STATS_PATH + encodeStatsQuery({ fields: 'providers' });
        case 'cache-survival':
            return STATS_PATH + encodeStatsQuery({ fields: 'cache-survival' });
        case 'alerts':
            return STATS_PATH + encodeStatsQuery({
                fields: 'alerts',
                ...(request.root !== undefined && request.root !== '' ? { root: request.root } : {}),
                ...(request.model !== undefined && request.model !== '' ? { model: request.model } : {}),
                ...(request.provider !== undefined && request.provider !== '' ? { provider: request.provider } : {}),
            });
        case 'sidebar-summary':
            return STATS_PATH + encodeStatsQuery({
                fields: 'sidebar-summary',
                ...(request.model !== undefined && request.model !== '' ? { model: request.model } : {}),
                ...(request.provider !== undefined && request.provider !== '' ? { provider: request.provider } : {}),
            });
        case 'chip':
            return STATS_PATH + encodeStatsQuery({ root: request.root, scope: request.scope, fields: 'chip' });
        case 'session':
            return STATS_PATH + encodeStatsQuery({ root: request.root, scope: request.scope, fields: 'session' });
        case 'whole': {
            const params = new URLSearchParams();
            if (request.from !== undefined && request.from !== '')
                params.set('from', request.from);
            if (request.to !== undefined && request.to !== '')
                params.set('to', request.to);
            if (request.compare !== undefined && request.compare !== 'contiguous')
                params.set('compare', request.compare);
            if (request.project !== undefined && request.project !== '')
                params.set('project', request.project);
            if (request.model !== undefined && request.model !== '')
                params.set('model', request.model);
            if (request.provider !== undefined && request.provider !== '')
                params.set('provider', request.provider);
            const qs = params.toString();
            return qs === '' ? STATS_PATH : `${STATS_PATH}?${qs}`;
        }
    }
}
/**
 * Decode a `fields=providers` response (or a legacy full whole-log response
 * from an older host) into {@link ProvidersStatsPayload}, picking only valid
 * provider rows and display-name entries.
 */
export function decodeProvidersStats(value) {
    if (!isPlainObject(value))
        throw invalidResponse('providers', 'body must be an object');
    if (value['scope'] !== undefined && value['scope'] !== 'whole') {
        throw invalidResponse('providers', 'scope mismatch');
    }
    if (!Array.isArray(value['byProvider'])) {
        throw invalidResponse('providers', 'missing byProvider array');
    }
    const byProvider = [];
    for (const row of value['byProvider']) {
        if (isCostedProviderRow(row)) {
            byProvider.push(row);
        }
        else if (isPlainObject(row) && typeof row['provider'] === 'string') {
            // Tolerate minimal legacy provider rows carrying only the route key.
            byProvider.push({
                provider: row['provider'],
                totals: isUsageTotals(row['totals']) ? row['totals'] : EMPTY_TOTALS,
                cost: isFiniteNumber(row['cost']) ? row['cost'] : 0,
            });
        }
    }
    const providerNames = decodeProviderNamesMap(value['providerNames']);
    const availableProviders = value['availableProviders'] === undefined
        ? undefined
        : decodeCheckedArray(value['availableProviders'], isAvailableProviderOption, false);
    if (availableProviders === null)
        throw invalidResponse('whole', 'invalid availableProviders');
    const activeProviders = Array.isArray(value['activeProviders'])
        ? [...new Set(value['activeProviders'].filter((item) => typeof item === 'string' && item !== ''))]
        : undefined;
    return {
        scope: 'whole',
        byProvider,
        ...(providerNames !== undefined ? { providerNames } : {}),
        ...(activeProviders !== undefined ? { activeProviders } : {}),
    };
}
function isContextAnomalySignal(value) {
    if (!isPlainObject(value))
        return false;
    return typeof value['dedupeKey'] === 'string' && value['dedupeKey'] !== ''
        && typeof value['cycleKey'] === 'string' && value['cycleKey'] !== ''
        && typeof value['sessionId'] === 'string' && value['sessionId'] !== ''
        && typeof value['model'] === 'string' && value['model'] !== ''
        && isFiniteNumber(value['consecutiveTurns']) && value['consecutiveTurns'] >= 1
        && isFiniteNumber(value['avgHitRatePct'])
        && (value['baselineHitRatePct'] === null || isFiniteNumber(value['baselineHitRatePct']))
        && isFiniteNumber(value['promptTokens']);
}
/**
 * Decode a `fields=alerts` payload from `unknown`. Validates `asOf`, optional
 * `budget`, active/recent peak-pricing schedules, and optional `contextAnomaly`.
 */
export function decodeAlertsStats(value) {
    if (!isPlainObject(value))
        throw invalidResponse('alerts', 'body must be an object');
    if (value['scope'] !== undefined && value['scope'] !== 'alerts') {
        throw invalidResponse('alerts', 'scope mismatch');
    }
    const asOf = isFiniteNumber(value['asOf']) ? value['asOf'] : Date.now();
    const budget = decodeOptionalObject(value['budget']);
    if (budget === null)
        throw invalidResponse('alerts', 'invalid budget');
    const rawSchedules = value['peakSchedules'];
    if (rawSchedules !== undefined && !Array.isArray(rawSchedules)) {
        throw invalidResponse('alerts', 'invalid peakSchedules');
    }
    const peakSchedules = [];
    for (const item of rawSchedules ?? []) {
        if (isPlainObject(item)
            && typeof item['model'] === 'string'
            && isPlainObject(item['base'])
            && Array.isArray(item['slots'])) {
            peakSchedules.push(item);
        }
    }
    let contextAnomaly;
    if (value['contextAnomaly'] !== undefined) {
        if (!isContextAnomalySignal(value['contextAnomaly'])) {
            throw invalidResponse('alerts', 'invalid contextAnomaly');
        }
        contextAnomaly = value['contextAnomaly'];
    }
    return {
        scope: 'alerts',
        asOf,
        ...(budget !== undefined ? { budget } : {}),
        peakSchedules,
        ...(contextAnomaly !== undefined ? { contextAnomaly } : {}),
    };
}
function isSidebarSummaryProviderItem(value) {
    if (!isPlainObject(value))
        return false;
    return typeof value['provider'] === 'string'
        && value['provider'] !== ''
        && (value['displayName'] === undefined || typeof value['displayName'] === 'string')
        && isFiniteNumber(value['tokens'])
        && value['tokens'] >= 0
        && isFiniteNumber(value['cost'])
        && value['cost'] >= 0
        && (value['excluded'] === undefined || value['excluded'] === true);
}
/**
 * Decode a `fields=sidebar-summary` payload from `unknown`. Validates today's
 * totals/cost, currency/exchange metadata, optional budget and active peak
 * schedule, and top-provider summary rows.
 */
export function decodeSidebarSummaryStats(value) {
    if (!isPlainObject(value))
        throw invalidResponse('sidebar-summary', 'body must be an object');
    if (value['scope'] !== undefined && value['scope'] !== 'sidebar-summary') {
        throw invalidResponse('sidebar-summary', 'scope mismatch');
    }
    const asOf = isFiniteNumber(value['asOf']) ? value['asOf'] : Date.now();
    if (typeof value['day'] !== 'string' || !HEATMAP_DAY_KEY.test(value['day'])) {
        throw invalidResponse('sidebar-summary', 'invalid day');
    }
    if (!isUsageTotals(value['total']))
        throw invalidResponse('sidebar-summary', 'invalid total');
    if (!isFiniteNumber(value['totalCost']))
        throw invalidResponse('sidebar-summary', 'invalid totalCost');
    const costState = decodeCostState(value['costState']);
    if (costState === null)
        throw invalidResponse('sidebar-summary', 'invalid costState');
    const currency = decodeCurrency(value['currency']);
    if (currency === null)
        throw invalidResponse('sidebar-summary', 'invalid currency');
    const usdExchangeRate = decodeExchangeRate(value['usdExchangeRate']);
    if (usdExchangeRate === null)
        throw invalidResponse('sidebar-summary', 'invalid usdExchangeRate');
    const excludedCost = decodeOptionalFiniteNumber(value['excludedCost']);
    if (excludedCost === null)
        throw invalidResponse('sidebar-summary', 'invalid excludedCost');
    const excludedProviderCount = decodeOptionalFiniteNumber(value['excludedProviderCount']);
    if (excludedProviderCount === null)
        throw invalidResponse('sidebar-summary', 'invalid excludedProviderCount');
    const budget = decodeOptionalObject(value['budget']);
    if (budget === null)
        throw invalidResponse('sidebar-summary', 'invalid budget');
    const peakSchedule = decodeOptionalObject(value['peakSchedule']);
    if (peakSchedule === null)
        throw invalidResponse('sidebar-summary', 'invalid peakSchedule');
    const topProviders = decodeCheckedArray(value['topProviders'], isSidebarSummaryProviderItem, false);
    if (topProviders === null)
        throw invalidResponse('sidebar-summary', 'invalid topProviders');
    const totalProviderCount = isFiniteNumber(value['totalProviderCount']) && value['totalProviderCount'] >= 0
        ? value['totalProviderCount']
        : topProviders.length;
    return {
        scope: 'sidebar-summary',
        asOf,
        day: value['day'],
        total: value['total'],
        totalCost: value['totalCost'],
        ...(excludedCost !== undefined ? { excludedCost } : {}),
        ...(excludedProviderCount !== undefined ? { excludedProviderCount } : {}),
        costState,
        currency,
        usdExchangeRate,
        ...(budget !== undefined ? { budget } : {}),
        ...(peakSchedule !== undefined ? { peakSchedule } : {}),
        topProviders,
        totalProviderCount,
    };
}
function isSessionImageCompressionSummaryItem(value) {
    if (!isPlainObject(value))
        return false;
    const source = value['source'];
    const preset = value['preset'];
    return isFiniteNumber(value['ts'])
        && typeof value['attachmentId'] === 'string' && value['attachmentId'] !== ''
        && typeof value['variantId'] === 'string' && value['variantId'] !== ''
        && (source === 'user' || source === 'tool')
        && (preset === 'compact' || preset === 'balanced' || preset === 'quality')
        && isFiniteNumber(value['originalWidth']) && value['originalWidth'] > 0
        && isFiniteNumber(value['originalHeight']) && value['originalHeight'] > 0
        && isFiniteNumber(value['originalBytes']) && value['originalBytes'] >= 0
        && isFiniteNumber(value['compressedWidth']) && value['compressedWidth'] > 0
        && isFiniteNumber(value['compressedHeight']) && value['compressedHeight'] > 0
        && isFiniteNumber(value['compressedBytes']) && value['compressedBytes'] >= 0
        && typeof value['mediaType'] === 'string' && value['mediaType'] !== ''
        && (value['name'] === undefined || typeof value['name'] === 'string')
        && (value['sendCount'] === undefined || (isFiniteNumber(value['sendCount']) && value['sendCount'] >= 1))
        && (value['cumulativeSavedBytes'] === undefined || (isFiniteNumber(value['cumulativeSavedBytes']) && value['cumulativeSavedBytes'] >= 0));
}
/**
 * Decode a `fields=chip` session summary from `unknown`. Preserves its lean
 * shape and never fabricates `byModel` or `pricing`.
 */
export function decodeSessionChipStats(value) {
    if (!isPlainObject(value))
        throw invalidResponse('chip', 'body must be an object');
    if (value['scope'] !== undefined && value['scope'] !== 'session') {
        throw invalidResponse('chip', 'scope mismatch');
    }
    if (!isUsageTotals(value['total']))
        throw invalidResponse('chip', 'invalid total');
    if (!isFiniteNumber(value['totalCost']))
        throw invalidResponse('chip', 'invalid totalCost');
    const costState = decodeCostState(value['costState']);
    if (costState === null)
        throw invalidResponse('chip', 'invalid costState');
    const currency = decodeCurrency(value['currency']);
    if (currency === null)
        throw invalidResponse('chip', 'invalid currency');
    const usdExchangeRate = decodeExchangeRate(value['usdExchangeRate']);
    if (usdExchangeRate === null)
        throw invalidResponse('chip', 'invalid usdExchangeRate');
    const unpricedModels = decodeStringArray(value['unpricedModels']);
    if (unpricedModels === null)
        throw invalidResponse('chip', 'invalid unpricedModels');
    const sessionIds = decodeStringArray(value['sessionIds']);
    if (sessionIds === null)
        throw invalidResponse('chip', 'invalid sessionIds');
    const excludedCost = decodeOptionalFiniteNumber(value['excludedCost']);
    if (excludedCost === null)
        throw invalidResponse('chip', 'invalid excludedCost');
    const excludedProviderCount = decodeOptionalFiniteNumber(value['excludedProviderCount']);
    if (excludedProviderCount === null)
        throw invalidResponse('chip', 'invalid excludedProviderCount');
    const feedVersion = decodeOptionalFiniteNumber(value['feedVersion']);
    if (feedVersion === null)
        throw invalidResponse('chip', 'invalid feedVersion');
    const children = decodeOptionalObject(value['children']);
    if (children === null)
        throw invalidResponse('chip', 'invalid children');
    const peakSchedule = decodeOptionalObject(value['peakSchedule']);
    if (peakSchedule === null)
        throw invalidResponse('chip', 'invalid peakSchedule');
    const budget = decodeOptionalObject(value['budget']);
    if (budget === null)
        throw invalidResponse('chip', 'invalid budget');
    if (value['associationStorageError'] !== undefined && typeof value['associationStorageError'] !== 'string') {
        throw invalidResponse('chip', 'invalid associationStorageError');
    }
    if (value['customPricingStorageError'] !== undefined && typeof value['customPricingStorageError'] !== 'string') {
        throw invalidResponse('chip', 'invalid customPricingStorageError');
    }
    const cloudCoveredCustomPrices = decodeOptionalArray(value['cloudCoveredCustomPrices']);
    if (cloudCoveredCustomPrices === null)
        throw invalidResponse('chip', 'invalid cloudCoveredCustomPrices');
    if (value['pricingUnavailableReason'] !== undefined && typeof value['pricingUnavailableReason'] !== 'string') {
        throw invalidResponse('chip', 'invalid pricingUnavailableReason');
    }
    if (value['activeProvider'] !== undefined && typeof value['activeProvider'] !== 'string') {
        throw invalidResponse('chip', 'invalid activeProvider');
    }
    const imageCompressions = value['imageCompressions'] === undefined
        ? undefined
        : decodeCheckedArray(value['imageCompressions'], isSessionImageCompressionSummaryItem, false);
    if (imageCompressions === null)
        throw invalidResponse('chip', 'invalid imageCompressions');
    const cacheSurvival = decodeOptionalObject(value['cacheSurvival']);
    if (cacheSurvival === null)
        throw invalidResponse('chip', 'invalid cacheSurvival');
    return {
        scope: 'session',
        sessionIds,
        total: value['total'],
        totalCost: value['totalCost'],
        costState,
        unpricedModels,
        currency,
        usdExchangeRate,
        ...(excludedCost !== undefined ? { excludedCost } : {}),
        ...(excludedProviderCount !== undefined ? { excludedProviderCount } : {}),
        ...(feedVersion !== undefined ? { feedVersion } : {}),
        ...(value['associationStorageError'] !== undefined
            ? { associationStorageError: value['associationStorageError'] }
            : {}),
        ...(value['customPricingStorageError'] !== undefined
            ? { customPricingStorageError: value['customPricingStorageError'] }
            : {}),
        ...(cloudCoveredCustomPrices !== undefined && cloudCoveredCustomPrices.length > 0
            ? { cloudCoveredCustomPrices }
            : {}),
        ...(value['pricingUnavailableReason'] !== undefined
            ? { pricingUnavailableReason: value['pricingUnavailableReason'] }
            : {}),
        ...(children !== undefined ? { children } : {}),
        ...(peakSchedule !== undefined ? { peakSchedule } : {}),
        ...(typeof value['activeProvider'] === 'string' && value['activeProvider'] !== ''
            ? { activeProvider: value['activeProvider'] }
            : {}),
        ...(budget !== undefined ? { budget } : {}),
        ...(imageCompressions !== undefined && imageCompressions.length > 0 ? { imageCompressions } : {}),
        ...(cacheSurvival !== undefined ? { cacheSurvival } : {}),
    };
}
/**
 * Decode a `fields=session` session detail payload from `unknown`.
 */
export function decodeSessionDetailStats(value) {
    let chip;
    try {
        chip = decodeSessionChipStats(value);
    }
    catch (error) {
        throw invalidResponse('session', error instanceof Error ? error.message : String(error));
    }
    const raw = value;
    const byModel = decodeCheckedArray(raw['byModel'], isCostedModelRow, true);
    if (byModel === null)
        throw invalidResponse('session', 'invalid byModel');
    const byDay = decodeCheckedArray(raw['byDay'], isUsageDayRow, false);
    if (byDay === null)
        throw invalidResponse('session', 'invalid byDay');
    const byProvider = decodeCheckedArray(raw['byProvider'], isCostedProviderRow, false);
    if (byProvider === null)
        throw invalidResponse('session', 'invalid byProvider');
    const modelResolutions = decodeOptionalArray(raw['modelResolutions']);
    if (modelResolutions === null)
        throw invalidResponse('session', 'invalid modelResolutions');
    const requestSeries = decodeOptionalArray(raw['requestSeries']);
    if (requestSeries === null)
        throw invalidResponse('session', 'invalid requestSeries');
    const requestSequence = decodeOptionalArray(raw['requestSequence']);
    if (requestSequence === null)
        throw invalidResponse('session', 'invalid requestSequence');
    const mainRequestSeries = decodeOptionalArray(raw['mainRequestSeries']);
    if (mainRequestSeries === null)
        throw invalidResponse('session', 'invalid mainRequestSeries');
    const mainRequestSequence = decodeOptionalArray(raw['mainRequestSequence']);
    if (mainRequestSequence === null)
        throw invalidResponse('session', 'invalid mainRequestSequence');
    const bucketCosts = decodeOptionalObject(raw['bucketCosts']);
    if (bucketCosts === null)
        throw invalidResponse('session', 'invalid bucketCosts');
    const peakBreakdown = decodeOptionalObject(raw['peakBreakdown']);
    if (peakBreakdown === null)
        throw invalidResponse('session', 'invalid peakBreakdown');
    if (raw['providerNames'] !== undefined && !isPlainObject(raw['providerNames'])) {
        throw invalidResponse('session', 'invalid providerNames');
    }
    const providerNames = decodeProviderNamesMap(raw['providerNames']);
    const providerCostMultipliers = decodeProviderCostMultipliers(raw['providerCostMultipliers']);
    const auxSummary = decodeOptionalObject(raw['auxSummary']);
    if (auxSummary === null)
        throw invalidResponse('session', 'invalid auxSummary');
    const timing = decodeOptionalObject(raw['timing']);
    if (timing === null)
        throw invalidResponse('session', 'invalid timing');
    const requestDetails = decodeOptionalObject(raw['requestDetails']);
    if (requestDetails === null)
        throw invalidResponse('session', 'invalid requestDetails');
    const subagents = decodeOptionalObject(raw['subagents']);
    if (subagents === null)
        throw invalidResponse('session', 'invalid subagents');
    const rawSideConversations = decodeOptionalArray(raw['sideConversations']);
    if (rawSideConversations === null)
        throw invalidResponse('session', 'invalid sideConversations');
    let sideConversations;
    if (rawSideConversations !== undefined) {
        sideConversations = [];
        for (const item of rawSideConversations) {
            if (!isPlainObject(item) || typeof item['id'] !== 'string' || item['id'] === '') {
                throw invalidResponse('session', 'invalid sideConversations');
            }
            if (item['title'] !== undefined && typeof item['title'] !== 'string') {
                throw invalidResponse('session', 'invalid sideConversations');
            }
            sideConversations.push(item['title'] !== undefined
                ? { id: item['id'], title: item['title'] }
                : { id: item['id'] });
        }
    }
    const rawParentSession = decodeOptionalObject(raw['parentSession']);
    if (rawParentSession === null)
        throw invalidResponse('session', 'invalid parentSession');
    let parentSession;
    if (rawParentSession !== undefined) {
        if (typeof rawParentSession['id'] !== 'string' || rawParentSession['id'] === '') {
            throw invalidResponse('session', 'invalid parentSession');
        }
        if (rawParentSession['title'] !== undefined && typeof rawParentSession['title'] !== 'string') {
            throw invalidResponse('session', 'invalid parentSession');
        }
        parentSession = rawParentSession['title'] !== undefined
            ? { id: rawParentSession['id'], title: rawParentSession['title'] }
            : { id: rawParentSession['id'] };
    }
    const rawContextHealth = decodeOptionalObject(raw['contextHealth']);
    if (rawContextHealth === null)
        throw invalidResponse('session', 'invalid contextHealth');
    let contextHealth;
    if (rawContextHealth !== undefined) {
        if (rawContextHealth['toolAttribution'] !== undefined) {
            const cleanToolAttr = sanitizeSessionToolAttribution(rawContextHealth.toolAttribution);
            if (cleanToolAttr !== undefined) {
                contextHealth = { ...rawContextHealth, toolAttribution: cleanToolAttr };
            }
            else {
                const { toolAttribution: _ignored, ...restHealth } = rawContextHealth;
                contextHealth = restHealth;
            }
        }
        else {
            contextHealth = rawContextHealth;
        }
    }
    return {
        ...chip,
        byModel,
        modelResolutions: modelResolutions ?? [],
        byDay,
        byProvider,
        requestSeries: requestSeries ?? [],
        ...(bucketCosts !== undefined ? { bucketCosts } : {}),
        ...(peakBreakdown !== undefined ? { peakBreakdown } : {}),
        ...(providerNames !== undefined ? { providerNames } : {}),
        ...(providerCostMultipliers !== undefined ? { providerCostMultipliers } : {}),
        ...(requestSequence !== undefined ? { requestSequence } : {}),
        ...(mainRequestSeries !== undefined ? { mainRequestSeries } : {}),
        ...(mainRequestSequence !== undefined ? { mainRequestSequence } : {}),
        ...(auxSummary !== undefined ? { auxSummary } : {}),
        ...(timing !== undefined ? { timing } : {}),
        ...(requestDetails !== undefined ? { requestDetails } : {}),
        ...(subagents !== undefined ? { subagents } : {}),
        ...(sideConversations !== undefined && sideConversations.length > 0 ? { sideConversations } : {}),
        ...(parentSession !== undefined ? { parentSession } : {}),
        ...(contextHealth !== undefined ? { contextHealth } : {}),
    };
}
/**
 * Decode a whole-log analytics response (`fields=full`) from `unknown`.
 * Preserves `projectRows === undefined` when an older host omits it so the
 * dashboard keeps folding projects from `sessionRows`.
 */
export function decodeWholeStats(value) {
    if (!isPlainObject(value))
        throw invalidResponse('whole', 'body must be an object');
    if (value['scope'] !== undefined && value['scope'] !== 'whole') {
        throw invalidResponse('whole', 'scope mismatch');
    }
    if (!isUsageTotals(value['total']))
        throw invalidResponse('whole', 'invalid total');
    if (!isFiniteNumber(value['totalCost']))
        throw invalidResponse('whole', 'invalid totalCost');
    const costState = decodeCostState(value['costState']);
    if (costState === null)
        throw invalidResponse('whole', 'invalid costState');
    const currency = decodeCurrency(value['currency']);
    if (currency === null)
        throw invalidResponse('whole', 'invalid currency');
    const usdExchangeRate = decodeExchangeRate(value['usdExchangeRate']);
    if (usdExchangeRate === null)
        throw invalidResponse('whole', 'invalid usdExchangeRate');
    const unpricedModels = decodeStringArray(value['unpricedModels']);
    if (unpricedModels === null)
        throw invalidResponse('whole', 'invalid unpricedModels');
    const byModel = decodeCheckedArray(value['byModel'], isCostedModelRow, true);
    if (byModel === null)
        throw invalidResponse('whole', 'invalid byModel');
    const byDay = decodeCheckedArray(value['byDay'], isUsageDayRow, true);
    if (byDay === null)
        throw invalidResponse('whole', 'invalid byDay');
    const byHour = decodeCheckedArray(value['byHour'], isUsageHourRow, true);
    if (byHour === null)
        throw invalidResponse('whole', 'invalid byHour');
    const byProvider = decodeCheckedArray(value['byProvider'], isCostedProviderRow, false);
    if (byProvider === null)
        throw invalidResponse('whole', 'invalid byProvider');
    if (value['dataDir'] !== undefined && typeof value['dataDir'] !== 'string') {
        throw invalidResponse('whole', 'invalid dataDir');
    }
    const sessionRows = decodeOptionalArray(value['sessionRows']);
    if (sessionRows === null)
        throw invalidResponse('whole', 'invalid sessionRows');
    const projectRows = decodeOptionalArray(value['projectRows']);
    if (projectRows === null)
        throw invalidResponse('whole', 'invalid projectRows');
    const modelResolutions = decodeOptionalArray(value['modelResolutions']);
    if (modelResolutions === null)
        throw invalidResponse('whole', 'invalid modelResolutions');
    const rateRows = decodeOptionalArray(value['rateRows']);
    if (rateRows === null)
        throw invalidResponse('whole', 'invalid rateRows');
    const auxRows = decodeOptionalArray(value['auxRows']);
    if (auxRows === null)
        throw invalidResponse('whole', 'invalid auxRows');
    const webRows = decodeOptionalArray(value['webRows']);
    if (webRows === null)
        throw invalidResponse('whole', 'invalid webRows');
    const recent = decodeOptionalArray(value['recent']);
    if (recent === null)
        throw invalidResponse('whole', 'invalid recent');
    const pricing = decodeOptionalObject(value['pricing']);
    if (pricing === null)
        throw invalidResponse('whole', 'invalid pricing');
    const aux = decodeOptionalObject(value['aux']);
    if (aux === null)
        throw invalidResponse('whole', 'invalid aux');
    const web = decodeOptionalObject(value['web']);
    if (web === null)
        throw invalidResponse('whole', 'invalid web');
    const bucketCosts = decodeOptionalObject(value['bucketCosts']);
    if (bucketCosts === null)
        throw invalidResponse('whole', 'invalid bucketCosts');
    const peakBreakdown = decodeOptionalObject(value['peakBreakdown']);
    if (peakBreakdown === null)
        throw invalidResponse('whole', 'invalid peakBreakdown');
    const excludedCost = decodeOptionalFiniteNumber(value['excludedCost']);
    if (excludedCost === null)
        throw invalidResponse('whole', 'invalid excludedCost');
    const excludedProviderCount = decodeOptionalFiniteNumber(value['excludedProviderCount']);
    if (excludedProviderCount === null)
        throw invalidResponse('whole', 'invalid excludedProviderCount');
    const feedVersion = decodeOptionalFiniteNumber(value['feedVersion']);
    if (feedVersion === null)
        throw invalidResponse('whole', 'invalid feedVersion');
    if (value['associationStorageError'] !== undefined && typeof value['associationStorageError'] !== 'string') {
        throw invalidResponse('whole', 'invalid associationStorageError');
    }
    if (value['customPricingStorageError'] !== undefined && typeof value['customPricingStorageError'] !== 'string') {
        throw invalidResponse('whole', 'invalid customPricingStorageError');
    }
    const cloudCoveredCustomPrices = decodeOptionalArray(value['cloudCoveredCustomPrices']);
    if (cloudCoveredCustomPrices === null)
        throw invalidResponse('whole', 'invalid cloudCoveredCustomPrices');
    if (value['pricingUnavailableReason'] !== undefined && typeof value['pricingUnavailableReason'] !== 'string') {
        throw invalidResponse('whole', 'invalid pricingUnavailableReason');
    }
    if (value['providerNames'] !== undefined && !isPlainObject(value['providerNames'])) {
        throw invalidResponse('whole', 'invalid providerNames');
    }
    const providerNames = decodeProviderNamesMap(value['providerNames']);
    const providerCostMultipliers = decodeProviderCostMultipliers(value['providerCostMultipliers']);
    const availableProviders = value['availableProviders'] === undefined
        ? undefined
        : decodeCheckedArray(value['availableProviders'], isAvailableProviderOption, false);
    if (availableProviders === null)
        throw invalidResponse('whole', 'invalid availableProviders');
    const rawContextHealthOverview = decodeOptionalObject(value['contextHealthOverview']);
    if (rawContextHealthOverview === null)
        throw invalidResponse('whole', 'invalid contextHealthOverview');
    let contextHealthOverview;
    if (rawContextHealthOverview !== undefined) {
        if (rawContextHealthOverview['toolAttribution'] !== undefined) {
            const cleanGlobalToolAttr = sanitizeGlobalToolAttribution(rawContextHealthOverview.toolAttribution);
            if (cleanGlobalToolAttr !== undefined) {
                contextHealthOverview = { ...rawContextHealthOverview, toolAttribution: cleanGlobalToolAttr };
            }
            else {
                const { toolAttribution: _ignored, ...restOverview } = rawContextHealthOverview;
                contextHealthOverview = restOverview;
            }
        }
        else {
            contextHealthOverview = rawContextHealthOverview;
        }
    }
    const budget = decodeOptionalObject(value['budget']);
    if (budget === null)
        throw invalidResponse('whole', 'invalid budget');
    const activity = decodeOptionalObject(value['activity']);
    if (activity === null)
        throw invalidResponse('whole', 'invalid activity');
    const activePeakSlots = decodeOptionalArray(value['activePeakSlots']);
    if (activePeakSlots === null)
        throw invalidResponse('whole', 'invalid activePeakSlots');
    const heatmapDays = value['heatmapDays'] === undefined
        ? undefined
        : decodeCheckedArray(value['heatmapDays'], isUsageHeatmapDay, false);
    if (heatmapDays === null)
        throw invalidResponse('whole', 'invalid heatmapDays');
    if (value['heatmapEndDay'] !== undefined
        && (typeof value['heatmapEndDay'] !== 'string' || !HEATMAP_DAY_KEY.test(value['heatmapEndDay']))) {
        throw invalidResponse('whole', 'invalid heatmapEndDay');
    }
    const heatmapEndDay = value['heatmapEndDay'];
    if (value['periodComparison'] !== undefined && !isPeriodComparison(value['periodComparison'])) {
        throw invalidResponse('whole', 'invalid periodComparison');
    }
    const periodComparison = value['periodComparison'];
    return {
        scope: 'whole',
        dataDir: typeof value['dataDir'] === 'string' ? value['dataDir'] : '',
        total: value['total'],
        totalCost: value['totalCost'],
        costState,
        unpricedModels,
        currency,
        usdExchangeRate,
        byModel,
        byDay,
        byHour,
        byProvider,
        modelResolutions: modelResolutions ?? [],
        rateRows: rateRows ?? [],
        auxRows: auxRows ?? [],
        recent: recent ?? [],
        pricing: pricing ?? {},
        aux: aux ?? EMPTY_AUX,
        web: web ?? EMPTY_WEB,
        sessionRows: sessionRows ?? [],
        ...(projectRows !== undefined ? { projectRows } : {}),
        ...(webRows !== undefined ? { webRows } : {}),
        ...(bucketCosts !== undefined ? { bucketCosts } : {}),
        ...(peakBreakdown !== undefined ? { peakBreakdown } : {}),
        ...(excludedCost !== undefined ? { excludedCost } : {}),
        ...(excludedProviderCount !== undefined ? { excludedProviderCount } : {}),
        ...(feedVersion !== undefined ? { feedVersion } : {}),
        ...(value['associationStorageError'] !== undefined
            ? { associationStorageError: value['associationStorageError'] }
            : {}),
        ...(value['customPricingStorageError'] !== undefined
            ? { customPricingStorageError: value['customPricingStorageError'] }
            : {}),
        ...(cloudCoveredCustomPrices !== undefined && cloudCoveredCustomPrices.length > 0
            ? { cloudCoveredCustomPrices }
            : {}),
        ...(value['pricingUnavailableReason'] !== undefined
            ? { pricingUnavailableReason: value['pricingUnavailableReason'] }
            : {}),
        ...(providerNames !== undefined ? { providerNames } : {}),
        ...(providerCostMultipliers !== undefined ? { providerCostMultipliers } : {}),
        ...(availableProviders !== undefined ? { availableProviders } : {}),
        ...(contextHealthOverview !== undefined ? { contextHealthOverview } : {}),
        ...(budget !== undefined ? { budget } : {}),
        ...(activity !== undefined ? { activity } : {}),
        ...(activePeakSlots !== undefined ? { activePeakSlots } : {}),
        ...(heatmapDays !== undefined ? { heatmapDays } : {}),
        ...(heatmapEndDay !== undefined ? { heatmapEndDay } : {}),
        ...(periodComparison !== undefined ? { periodComparison } : {}),
    };
}
/**
 * Fetch and decode one stats response according to the caller's local query intent.
 * @param request - locally discriminated stats query intent.
 * @param options - optional `AbortSignal` forwarded to `fetch`.
 * @returns the decoded response narrowed to the matching intent contract.
 */
const statsListeners = new Set();
/**
 * Subscribe to decoded `/token-usage/stats` payloads across all stats readers
 * (`chip`, `session`, `whole`, `alerts`). Used by proactive alerts to reuse
 * live updates without issuing redundant HTTP requests.
 */
export function subscribeStatsPayload(listener) {
    statsListeners.add(listener);
    return () => { statsListeners.delete(listener); };
}
function notifyStatsListeners(payload) {
    for (const listener of [...statsListeners]) {
        try {
            listener(payload);
        }
        catch {
            // Listener errors must never break the triggering caller's fetch.
        }
    }
}
function isCacheSurvivalOverviewRow(value) {
    return isPlainObject(value)
        && typeof value['provider'] === 'string'
        && value['provider'] !== ''
        && typeof value['model'] === 'string'
        && value['model'] !== ''
        && (value['status'] === 'fitted' || value['status'] === 'collecting')
        && (value['missFromMs'] === undefined || (isFiniteNumber(value['missFromMs']) && value['missFromMs'] > 0))
        && isFiniteNumber(value['sampleCount'])
        && isFiniteNumber(value['hitCount'])
        && isFiniteNumber(value['missCount'])
        && isFiniteNumber(value['expiredMissCount'])
        && isFiniteNumber(value['absorbedMissCount'])
        && (value['maxHitIdleMs'] === undefined || isFiniteNumber(value['maxHitIdleMs']))
        && (value['minExpiredMissIdleMs'] === undefined || isFiniteNumber(value['minExpiredMissIdleMs']))
        && (value['maxExpiredMissIdleMs'] === undefined || isFiniteNumber(value['maxExpiredMissIdleMs']))
        && isFiniteNumber(value['lastSampleAt']);
}
/** Decode a `fields=cache-survival` response into {@link CacheSurvivalOverviewPayload}. */
export function decodeCacheSurvivalOverview(value) {
    if (!isPlainObject(value))
        throw invalidResponse('cache-survival', 'body must be an object');
    if (value['scope'] !== 'cache-survival')
        throw invalidResponse('cache-survival', 'scope mismatch');
    if (!isFiniteNumber(value['asOf']))
        throw invalidResponse('cache-survival', 'invalid asOf');
    if (!isFiniteNumber(value['windowDays']))
        throw invalidResponse('cache-survival', 'invalid windowDays');
    if (!isFiniteNumber(value['minHits']) || !isFiniteNumber(value['minMisses'])) {
        throw invalidResponse('cache-survival', 'invalid thresholds');
    }
    if (typeof value['strategy'] !== 'string' || value['strategy'] === '') {
        throw invalidResponse('cache-survival', 'invalid strategy');
    }
    const rows = decodeCheckedArray(value['rows'], isCacheSurvivalOverviewRow, true);
    if (rows === null)
        throw invalidResponse('cache-survival', 'invalid rows');
    const providerNames = decodeProviderNamesMap(value['providerNames']);
    return {
        scope: 'cache-survival',
        asOf: value['asOf'],
        windowDays: value['windowDays'],
        minHits: value['minHits'],
        minMisses: value['minMisses'],
        strategy: value['strategy'],
        rows,
        ...(providerNames !== undefined ? { providerNames } : {}),
    };
}
export async function fetchStats(request, options = {}) {
    const init = {
        headers: { accept: 'application/json' },
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
    };
    const response = await fetch(statsQueryUrl(request), init);
    if (response == null || !response.ok) {
        throw new Error(`HTTP ${String(response?.status ?? 'unknown')}`);
    }
    const body = await response.json();
    let decoded;
    switch (request.intent) {
        case 'providers':
            decoded = decodeProvidersStats(body);
            break;
        case 'cache-survival':
            decoded = decodeCacheSurvivalOverview(body);
            break;
        case 'alerts':
            decoded = decodeAlertsStats(body);
            notifyStatsListeners(decoded);
            break;
        case 'sidebar-summary':
            decoded = decodeSidebarSummaryStats(body);
            notifyStatsListeners(decoded);
            break;
        case 'chip':
            decoded = decodeSessionChipStats(body);
            notifyStatsListeners(decoded);
            break;
        case 'session':
            decoded = decodeSessionDetailStats(body);
            notifyStatsListeners(decoded);
            break;
        case 'whole':
            decoded = decodeWholeStats(body);
            notifyStatsListeners(decoded);
            break;
    }
    return decoded;
}
/** Build the `/token-usage/annual-report` JSON URL. */
export function annualReportUrl(query) {
    const params = new URLSearchParams({ year: String(query.year) });
    if (query.anonProject === true)
        params.set('anonProject', '1');
    if (query.hideCost === true)
        params.set('hideCost', '1');
    if (query.includeExcluded === true)
        params.set('includeExcluded', '1');
    return `${ANNUAL_REPORT_PATH}?${params.toString()}`;
}
/** Validate the top-level structure of an annual report response. */
export function decodeAnnualReport(value) {
    if (!isPlainObject(value))
        throw new Error('unexpected annual report response: body must be an object');
    if (!isFiniteNumber(value['year']) || typeof value['hasData'] !== 'boolean') {
        throw new Error('unexpected annual report response: missing year or hasData');
    }
    if (!isPlainObject(value['overview']) || !isPlainObject(value['habits'])
        || !isPlainObject(value['spend']) || !isPlainObject(value['workflow'])) {
        throw new Error('unexpected annual report response: missing report sections');
    }
    const currency = decodeCurrency(value['currency']);
    if (currency === null)
        throw new Error('unexpected annual report response: invalid currency');
    const costState = decodeCostState(value['costState']);
    if (costState === null)
        throw new Error('unexpected annual report response: invalid costState');
    const usdExchangeRate = decodeExchangeRate(value['usdExchangeRate']);
    if (usdExchangeRate === null)
        throw new Error('unexpected annual report response: invalid usdExchangeRate');
    const privacyRaw = isPlainObject(value['privacy']) ? value['privacy'] : {};
    const privacy = {
        anonProject: privacyRaw['anonProject'] === true,
        hideCost: privacyRaw['hideCost'] === true,
    };
    return {
        ...value,
        currency,
        costState,
        usdExchangeRate,
        privacy,
    };
}
/** Fetch and decode one annual report payload from `/token-usage/annual-report`. */
export async function fetchAnnualReport(query, options = {}) {
    const init = {
        headers: { accept: 'application/json' },
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
    };
    const response = await fetch(annualReportUrl(query), init);
    if (response == null || !response.ok) {
        throw new Error(`HTTP ${String(response?.status ?? 'unknown')}`);
    }
    const body = await response.json();
    return decodeAnnualReport(body);
}
/** Build the `/token-usage/bill-share` JSON URL. */
export function billShareUrl(query) {
    const params = new URLSearchParams({ from: query.from, to: query.to });
    if (query.project !== undefined && query.project !== '')
        params.set('project', query.project);
    if (query.model !== undefined && query.model !== '')
        params.set('model', query.model);
    if (query.provider !== undefined && query.provider !== '')
        params.set('provider', query.provider);
    if (query.includeExcluded === true)
        params.set('includeExcluded', '1');
    return `${BILL_SHARE_PATH}?${params.toString()}`;
}
/** Validate the top-level numeric, boolean, and array fields of a bill-share response. */
export function decodeBillShareSummary(value) {
    if (!isPlainObject(value)) {
        throw new Error('unexpected bill share response: body must be an object');
    }
    const numericFields = [
        'days',
        'generatedAt',
        'totalCost',
        'totalTokens',
        'requests',
        'inputTokens',
        'outputTokens',
        'cacheReadTokens',
        'cacheWriteTokens',
        'cacheHitRate',
        'cacheSavedCost',
        'offPeakSavedCost',
        'offPeakShare',
        'activeDays',
    ];
    for (const field of numericFields) {
        if (!isFiniteNumber(value[field])) {
            throw new Error(`unexpected bill share response: invalid ${field}`);
        }
    }
    if (typeof value['from'] !== 'string'
        || typeof value['to'] !== 'string'
        || typeof value['hasData'] !== 'boolean'
        || !Array.isArray(value['models'])
        || !Array.isArray(value['topModels'])
        || !Array.isArray(value['daily'])
        || !isPlainObject(value['otherModels'])) {
        throw new Error('unexpected bill share response: missing range fields');
    }
    if ((value['previousCost'] !== null && !isFiniteNumber(value['previousCost']))
        || (value['previousCostDelta'] !== null && !isFiniteNumber(value['previousCostDelta']))
        || (value['topProject'] !== null && !isPlainObject(value['topProject']))
        || (value['peakDay'] !== null && !isPlainObject(value['peakDay']))) {
        throw new Error('unexpected bill share response: invalid optional fields');
    }
    const privacy = isPlainObject(value['privacy']) ? value['privacy'] : {};
    const totalLatencyMs = isFiniteNumber(value['totalLatencyMs']) && value['totalLatencyMs'] >= 0
        ? value['totalLatencyMs']
        : 0;
    return {
        ...value,
        totalLatencyMs,
        privacy: {
            anonProject: privacy['anonProject'] === true,
            hideCost: privacy['hideCost'] === true,
        },
    };
}
/** Fetch and decode one range bill-share snapshot from `/token-usage/bill-share`. */
export async function fetchBillShare(query, options = {}) {
    const init = {
        headers: { accept: 'application/json' },
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
    };
    const response = await fetch(billShareUrl(query), init);
    if (response == null || !response.ok) {
        throw new Error(`HTTP ${String(response?.status ?? 'unknown')}`);
    }
    const body = await response.json();
    return decodeBillShareSummary(body);
}
//# sourceMappingURL=stats-client.js.map