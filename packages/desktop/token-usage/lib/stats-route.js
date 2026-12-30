/**
 * The stats HTTP route of the token-usage plugin: a webServer exact route
 * serving the JSON summary at `/token-usage/stats` for the web settings page.
 * The /api prefix is owned by the browser-transport connection plugin and its
 * RPC method table is closed, so the plugin data channel is its own route.
 *
 * @module token-usage/stats-route
 */
import { consoleLogger } from "./log.js";
import { readPricingContext } from "./pricing.js";
import { resolvePeakRuleFor } from "./peak-rules.js";
import { aggregateRequestTiming, attachCosts, buildGlobalContextHealthOverview, buildSessionRows, buildSideConversationRoster, buildSubagentRoster, dayRangeFilter, filterRecordsByRange, filterSummary, requestSeriesSplitOf, resolveParentSessionRef, SESSION_ROW_LIMIT, summarizeRecords, summaryForSessions } from "./stats.js";
import { createMetaStoreReader, isValidDayRange, loadAlertsStatsBase, loadCostedStats } from "./stats-query.js";
import { buildSessionRequestDetails } from "./session-request-details.js";
import { readSyncState } from "./sync-state.js";
import { projectRowsOf } from "./project-rows.js";
import { bucketSeries, pointsOfBuckets, sequenceSeries } from "./trend-bucket.js";
import { localDayAndMonthKeys } from "./budget.js";
import { evaluateGlobalBudget } from "./budget-summary.js";
import { computeActivityInsights } from "./activity-insights.js";
import { toPersistedToolAttribution } from "./tool-attribution.js";
import { attachAdvisoriesToRequestDetails, attachAdvisoriesToRequestPoints, } from "./context-health/advisory-log.js";
import { attachImageCompressionsToRequestPoints, } from "./context-health/image-compression-log.js";
import { CACHE_COLLAPSE_WINDOW, evaluateCacheCollapseAlert, resolveAlertsConfig, } from "./alerts.js";
import { DEFAULT_MIN_HITS, DEFAULT_MIN_MISSES, DEFAULT_SAMPLE_MAX_AGE_DAYS, extractSessionCacheAnchor, fitCacheSurvival, summarizeCacheSurvivalOverview, SURVIVAL_CURVE_STRATEGY, } from "./cache-survival.js";
import { readRecentCacheSamples } from "./cache-survival-store.js";
import { activePeakScheduleOf, decodeChildGroups, decodeSessionScope, decodeStatsScope, DIR_GUARD_PATH, FULL_SYNC_PATH, isProviderCostExcluded, MIGRATION_PATH, MISSING_PROVIDER_KEY, PRICING_PATH, serializeProviderCostMultipliers, STATS_PATH } from "./wire.js";
import { effectiveModelOf } from "./usage-record.js";
import { AssociationError } from "./pricing-associations.js";
import { PRICING_SYNC_PATH } from "./wire.js";
/** The stats endpoint path, exported for tests and the client half. */
export { STATS_PATH } from "./wire.js";
/** The migration-progress endpoint path, exported for the client half. */
export { MIGRATION_PATH } from "./wire.js";
/** The directory-guard endpoint path, exported for the client half. */
export { DIR_GUARD_PATH } from "./wire.js";
/** The full-sync endpoint path, exported for the client half. */
export { FULL_SYNC_PATH } from "./wire.js";
/** The pricing-overview endpoint path, exported for the client half. */
export { PRICING_PATH } from "./wire.js";
/** Sentinel query value representing sessions without a working directory. */
export { UNTITLED_PROJECT_KEY } from "./stats-query.js";
/** Sentinel query value representing records without a provider route key. */
export { MISSING_PROVIDER_KEY } from "./wire.js";
/** Recent activity lookback window (7 days) when scanning for peak-scheduled models. */
const RECENT_PEAK_MODEL_WINDOW_MS = 7 * 86_400_000;
/** Read the filter query parameters off the request URL. */
function readFilters(req) {
    const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const pick = (key) => {
        const value = params.get(key);
        return value === null || value === '' ? undefined : value;
    };
    const fields = pick('fields');
    const rawCompare = pick('compare');
    const compare = rawCompare === 'prev-week' || rawCompare === 'prev-month'
        ? rawCompare
        : undefined;
    const scopeRule = decodeStatsScope(params);
    return {
        from: pick('from'),
        to: pick('to'),
        compare,
        model: pick('model'),
        provider: pick('provider'),
        project: pick('project'),
        root: scopeRule?.root,
        scope: scopeRule?.scope ?? 'self',
        sessionIds: decodeSessionScope(params),
        childGroups: decodeChildGroups(params),
        fields: fields === 'chip'
            || fields === 'session'
            || fields === 'providers'
            || fields === 'alerts'
            || fields === 'cache-survival'
            || fields === 'sidebar-summary'
            ? fields
            : 'full',
    };
}
/** Whether every present day key is well-formed and ordered. */
function isValidRange(filter) {
    return isValidDayRange(filter.from, filter.to);
}
/**
 * Whether a request may read the stats: same-origin browser fetches only.
 * Browsers send `Sec-Fetch-Site` on cross-origin requests; a cross-site value
 * (or a cross-site GET from a page on another origin) is refused. The header
 * is absent for non-browser clients (curl, tests), which are allowed.
 * @param req - the incoming request.
 * @returns whether the request originates from the served page.
 */
export function isSameOriginFetch(req) {
    const site = req.headers['sec-fetch-site'];
    if (site === undefined)
        return true;
    return site === 'same-origin' || site === 'none';
}
/**
 * Whether a request may reach a route handler: the host's admission verdict
 * first, then this plugin's own same-origin guard as the second fence.
 * @param req - the incoming request.
 * @param admission - the host admission check, when the composition has one.
 * @returns the status refusing the request, or `undefined` when it may proceed.
 */
export function routeRejection(req, admission, peer) {
    const host = admission?.(req, peer);
    if (host !== undefined)
        return host;
    return isSameOriginFetch(req) ? undefined : 403;
}
/** Plain-text headers of a refused request; a refusal is never cacheable. */
export const REFUSAL_HEADERS = {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
};
/**
 * The plain-text body answering a refusal status, mirroring the connection
 * package's own `/api` answers.
 * @param status - the refusal status the route is answering with.
 * @returns `unauthorized` for 401, `service unavailable` for 503, `forbidden` otherwise.
 */
export function refusalText(status) {
    if (status === 401)
        return 'unauthorized';
    if (status === 503)
        return 'service unavailable';
    return 'forbidden';
}
/**
 * The machine error code a JSON route answers a refusal with.
 * @param status - the refusal status the route is answering with.
 * @returns the `error` code naming that refusal.
 */
export function refusalCode(status) {
    if (status === 401)
        return 'unauthorized';
    if (status === 503)
        return 'admission-unavailable';
    return 'forbidden';
}
/**
 * Build the migration-progress route the browser card polls while a move
 * runs. Read-only by construction: it answers the shared status object and
 * nothing else.
 * @param status - reads the live migration state.
 * @param options - the host admission check; omitted leaves the same-origin guard alone.
 * @returns the exact GET route answering the progress JSON.
 */
export function createMigrationRoute(status, options = {}) {
    return {
        kind: 'exact',
        path: MIGRATION_PATH,
        handler: (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            if (req.method !== 'GET') {
                res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
                res.end('method not allowed');
                return;
            }
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
            res.end(JSON.stringify(status() ?? null));
        },
    };
}
/**
 * Build the directory-guard route the browser card consults before saving a
 * staged directory edit: the settings wire never delivers a refused write's
 * reason, so the card asks here whether the save would be refused and shows
 * the verdict's count itself. Read-only by construction: it answers the
 * caller's judge verdict and writes nothing.
 * @param judge - answers the verdict for one proposed stored path
 * (`undefined` when the save would clear the override).
 * @param options - the host admission check; omitted leaves the same-origin guard alone.
 * @returns the exact GET route answering the verdict JSON.
 */
export function createDirectoryGuardRoute(judge, options = {}) {
    return {
        kind: 'exact',
        path: DIR_GUARD_PATH,
        handler: (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            if (req.method !== 'GET') {
                res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
                res.end('method not allowed');
                return;
            }
            const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
            const raw = params.get('path');
            // A blank path is the clear-back-to-default gesture, not a stored ''.
            const proposed = raw === null || raw === '' ? undefined : raw;
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
            res.end(JSON.stringify(judge(proposed)));
        },
    };
}
/**
 * Manual refresh uses the host's saved source, never a client-supplied URL.
 * @param sync - runs one mirror refresh for the host's saved source.
 * @param options - the host admission check; omitted leaves the same-origin guard alone.
 * @returns the exact POST route answering the sync result JSON.
 */
export function createPricingSyncRoute(sync, options = {}) {
    return {
        kind: 'exact',
        path: PRICING_SYNC_PATH,
        handler: async (req, res, peer) => {
            const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, headers);
                res.end(JSON.stringify({ error: refusalCode(rejection) }));
                return;
            }
            if (req.method !== 'POST') {
                res.writeHead(405, { ...headers, allow: 'POST' });
                res.end(JSON.stringify({ error: 'method-not-allowed' }));
                return;
            }
            try {
                const result = await sync();
                res.writeHead(200, headers);
                res.end(JSON.stringify(result));
            }
            catch (error) {
                res.writeHead(error instanceof AssociationError ? error.statusCode : 502, headers);
                res.end(JSON.stringify({ error: error instanceof AssociationError ? error.code : 'sync-failed' }));
            }
        },
    };
}
/**
 * Build the pricing-overview route the settings page's overview dialog reads:
 * the full cloud-mirror model list in its model-row shape (modelId + aliasPatterns
 * + family + rules, never flattened into the alias-keyed table). The overview
 * is deliberately filter-free — it serves every model the mirror carries, so
 * it takes no query parameters and stays independent of the stats filters.
 * @param dir - reads the directory currently in force (per request, so a
 * settings-driven move starts answering from the new location at once).
 * @param options - the currency thunk; defaults to CNY (the domestic default).
 * @returns the exact GET route serving the overview JSON.
 */
export function createPricingRoute(dir, options = {}) {
    const logger = options.logger ?? consoleLogger;
    return {
        kind: 'exact',
        path: PRICING_PATH,
        handler: async (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            if (req.method !== 'GET') {
                res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
                res.end('method not allowed');
                return;
            }
            try {
                const dataDir = dir();
                if (options.ensurePricingReady !== undefined) {
                    await options.ensurePricingReady(dataDir).catch(() => { });
                }
                const context = await readPricingContext(dataDir, logger);
                const { models, providers, usdExchangeRate } = context;
                res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
                res.end(JSON.stringify({
                    ...(Object.keys(providers).length > 0 ? { providers } : {}),
                    models,
                    ...(context.feedVersion !== undefined ? { feedVersion: context.feedVersion } : {}),
                    costState: context.available ? 'ready' : 'pricing-unavailable',
                    ...(context.unavailableReason !== undefined ? { pricingUnavailableReason: context.unavailableReason } : {}),
                    currency: options.currency?.() ?? 'CNY',
                    usdExchangeRate,
                }));
            }
            catch (error) {
                res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
            }
        },
    };
}
/**
 * Build the full-sync route backing the card's manual "scan again" button.
 * The handler is small by design: it only owns the request/response shape
 * (GET polls the live status, POST kicks off a run). The actual scan lives
 * on the host half and updates the shared status object, which `status()`
 * reads. The scan is fire-and-forget on POST so the request never blocks
 * behind a long walk; the card polls until the status leaves `running`.
 * @param status - reads the shared status (the same view the card renders).
 * @param trigger - kicks off a new run when the host is idle.
 * @param options - the host admission check; omitted leaves the same-origin guard alone.
 * @returns the exact route serving both methods.
 */
export function createFullSyncRoute(status, trigger, options = {}) {
    return {
        kind: 'exact',
        path: FULL_SYNC_PATH,
        handler: (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            if (req.method === 'GET') {
                res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
                res.end(JSON.stringify(status()));
                return;
            }
            if (req.method === 'POST') {
                const result = trigger();
                if (!result.started) {
                    res.writeHead(409, { 'content-type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ error: result.reason }));
                    return;
                }
                res.writeHead(202, { 'content-type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ status: 'running' }));
                return;
            }
            res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
            res.end('method not allowed');
        },
    };
}
/** Fold one child group into the slim row the usage tab's subagent table reads. */
function childBreakdown(records, filter, dataDir, resolve, pricing, canonical, context, costState, fallback, excludedCostProviders, providerCostMultipliers) {
    const rows = {};
    const groups = filter.childGroups;
    // One pass over the raw records instead of one filter() per group: a
    // subtree with ~200 direct children would otherwise rescan the whole day
    // log 200 times. Scope-rule reads can now legitimately reach that size
    // (they used to die at HTTP 431 before any of this ran). Direct-child
    // subtrees are disjoint, but the map keeps a list defensively so a
    // duplicated id can never be dropped.
    const groupsOf = new Map();
    for (const group of groups) {
        for (const id of group.sessionIds) {
            const bucket = groupsOf.get(id);
            if (bucket === undefined)
                groupsOf.set(id, [group.id]);
            else if (!bucket.includes(group.id))
                bucket.push(group.id);
        }
    }
    const buckets = new Map();
    for (const record of records) {
        const targets = groupsOf.get(record.sessionId);
        if (targets === undefined)
            continue;
        for (const id of targets) {
            const bucket = buckets.get(id);
            if (bucket === undefined)
                buckets.set(id, [record]);
            else
                bucket.push(record);
        }
    }
    for (const group of groups) {
        const scoped = buckets.get(group.id) ?? [];
        // Timing rides the same one-pass buckets: no extra scan, and the
        // subagent table no longer depends on the runtime mirror retaining a
        // sessionStats projection for long-finished subagents.
        const timing = aggregateRequestTiming(scoped);
        const summary = attachCosts({ ...filterSummary({ dataDir, ...(costState === 'history-incomplete' ? summaryForSessions(fallback, group.sessionIds) : summarizeRecords(scoped, resolve)) }, filter.from, filter.to, filter.model, canonical, filter.provider), costState }, pricing, canonical, context, excludedCostProviders, providerCostMultipliers);
        rows[group.id] = {
            total: summary.total,
            totalCost: summary.totalCost,
            unpricedModels: summary.unpricedModels,
            costState: summary.costState,
            ...(timing !== undefined ? { timing } : {}),
        };
    }
    return rows;
}
/** Session-scoped wire shape: `full` keeps the CostedSummary (minus the
 * granular bySession cells — the fold happened server-side); `session` /
 * `chip` drop the unused pricing / rate / recent / hour layers, and
 * `session` sends a pre-bucketed request series (≤ 60 points) plus the
 * live request pool (`requestDetails`). */
function slimSessionPayload(input) {
    const { summary, sessionIds, series, mainSeries, auxSummary, currency, usdExchangeRate, fields, children, timing, requestDetails, providerNames, providerCostMultipliers, subagents, sideConversations, parentSession, contextHealth, peakSchedule, activeProvider, budget, chipImageCompressions, cacheSurvival } = input;
    // The granular per-session cells stay behind the route: session-scoped
    // consumers read totals / byModel / requestSeries, never the cells.
    const { bySession: _cells, ...summaryRest } = summary;
    const chip = {
        scope: 'session',
        sessionIds,
        total: summary.total,
        totalCost: summary.totalCost,
        ...(summary.excludedProviderCount !== undefined && summary.excludedProviderCount > 0
            ? {
                excludedProviderCount: summary.excludedProviderCount,
                ...(summary.excludedCost !== undefined ? { excludedCost: summary.excludedCost } : {}),
            }
            : {}),
        unpricedModels: summary.unpricedModels,
        costState: summary.costState,
        ...(summary.feedVersion !== undefined ? { feedVersion: summary.feedVersion } : {}),
        ...(summary.associationStorageError !== undefined ? { associationStorageError: summary.associationStorageError } : {}),
        ...(summary.customPricingStorageError !== undefined ? { customPricingStorageError: summary.customPricingStorageError } : {}),
        ...(summary.cloudCoveredCustomPrices !== undefined && summary.cloudCoveredCustomPrices.length > 0
            ? { cloudCoveredCustomPrices: summary.cloudCoveredCustomPrices }
            : {}),
        ...(summary.pricingUnavailableReason !== undefined ? { pricingUnavailableReason: summary.pricingUnavailableReason } : {}),
        currency,
        usdExchangeRate,
        ...children !== undefined ? { children } : {},
        ...(peakSchedule !== undefined ? { peakSchedule } : {}),
        ...(activeProvider !== undefined ? { activeProvider } : {}),
        ...(budget !== undefined ? { budget } : {}),
        ...(fields === 'chip' && chipImageCompressions !== undefined && chipImageCompressions.length > 0
            ? { imageCompressions: chipImageCompressions }
            : {}),
        ...(fields === 'chip' && cacheSurvival !== undefined ? { cacheSurvival } : {}),
    };
    if (fields === 'chip')
        return chip;
    const allSeries = series ?? [];
    const mainOnlySeries = mainSeries ?? [];
    const requestSeries = fields === 'session' ? pointsOfBuckets(bucketSeries(allSeries)) : [...allSeries];
    const requestSequence = fields === 'session' ? sequenceSeries(allSeries) : undefined;
    // Emit the main-conversation-only series pair only when the session has both
    // main turns and auxiliary bypass calls (zero extra wire weight otherwise).
    const hasSplit = fields === 'session' && auxSummary !== undefined && auxSummary.count > 0 && mainOnlySeries.length > 0;
    const mainRequestSeries = hasSplit ? pointsOfBuckets(bucketSeries(mainOnlySeries)) : undefined;
    const mainRequestSequence = hasSplit ? sequenceSeries(mainOnlySeries) : undefined;
    const full = {
        ...summaryRest,
        scope: 'session',
        sessionIds,
        requestSeries,
        currency,
        usdExchangeRate,
        ...(providerNames !== undefined ? { providerNames } : {}),
        ...(providerCostMultipliers !== undefined ? { providerCostMultipliers } : {}),
        ...children !== undefined ? { children } : {},
        ...timing !== undefined ? { timing } : {},
        ...(peakSchedule !== undefined ? { peakSchedule } : {}),
        ...(activeProvider !== undefined ? { activeProvider } : {}),
        ...(budget !== undefined ? { budget } : {}),
    };
    if (fields === 'full')
        return full;
    return {
        ...chip,
        ...(summary.bucketCosts !== undefined ? { bucketCosts: summary.bucketCosts } : {}),
        ...(summary.peakBreakdown !== undefined ? { peakBreakdown: summary.peakBreakdown } : {}),
        byModel: summary.byModel,
        modelResolutions: summary.modelResolutions,
        byDay: summary.byDay,
        byProvider: summary.byProvider,
        ...(providerNames !== undefined ? { providerNames } : {}),
        ...(providerCostMultipliers !== undefined ? { providerCostMultipliers } : {}),
        requestSeries,
        ...(requestSequence !== undefined ? { requestSequence } : {}),
        ...(mainRequestSeries !== undefined ? { mainRequestSeries } : {}),
        ...(mainRequestSequence !== undefined ? { mainRequestSequence } : {}),
        ...(hasSplit ? { auxSummary } : {}),
        ...(timing !== undefined ? { timing } : {}),
        // The request pool rides ONLY the `session` read: chip stays slim, and
        // the whole-log `full` read never grows runtime-state payloads.
        ...(requestDetails !== undefined ? { requestDetails } : {}),
        // The subagent table's identity block rides `session` only: the name
        // badge, the external rows and the team-mode badge are that table's.
        ...(subagents !== undefined ? { subagents } : {}),
        ...(sideConversations !== undefined && sideConversations.length > 0 ? { sideConversations } : {}),
        ...(parentSession !== undefined ? { parentSession } : {}),
        // Context health snapshot rides `session` only: chip and whole stay slim.
        ...(contextHealth !== undefined ? { contextHealth } : {}),
    };
}
/**
 * Build the stats route over a data directory the caller may relocate live.
 * @param dir - reads the directory currently in force (per request, so a
 * settings-driven move starts answering from the new location at once).
 * @param options - the currency thunk; defaults to CNY (the domestic default).
 * @returns the exact GET route serving the JSON summary.
 */
export function createStatsRoute(dir, options = {}) {
    // One metadata store per data directory (its mtime cache is per-path), so
    // repeated stats reads do not reparse an unchanged sessions.json. A
    // relocation keys a new entry and the old one just goes unused.
    const metaStoreOf = createMetaStoreReader(options.logger ?? consoleLogger);
    return {
        kind: 'exact',
        path: STATS_PATH,
        handler: async (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            if (req.method !== 'GET') {
                res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
                res.end('method not allowed');
                return;
            }
            let filter = readFilters(req);
            if (!isValidRange(filter)) {
                res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
                res.end('invalid filter');
                return;
            }
            try {
                const dataDir = dir();
                const logger = options.logger ?? consoleLogger;
                if (options.ensurePricingReady !== undefined && filter.fields !== 'providers') {
                    await options.ensurePricingReady(dataDir).catch(() => { });
                }
                const excludedCostProviders = options.excludedCostProviders?.();
                const providerCostMultipliers = options.providerCostMultipliers?.();
                const peakRules = options.peakRules?.();
                const providerPricingAliases = options.providerPricingAliases?.();
                const serializedMultipliers = serializeProviderCostMultipliers(providerCostMultipliers);
                const isProvidersOnly = filter.fields === 'providers';
                const isAlertsOnly = filter.fields === 'alerts';
                const isSidebarSummaryOnly = filter.fields === 'sidebar-summary';
                const asOf = Date.now();
                if (isSidebarSummaryOnly) {
                    const { context, whole } = await loadAlertsStatsBase({
                        dataDir,
                        isCurrentDir: () => dir() === dataDir,
                        metaStoreOf,
                        scope: 'self',
                        includeChildren: false,
                        sessionIds: [],
                        childGroups: [],
                        needAllRecords: false,
                        ...(excludedCostProviders !== undefined ? { excludedCostProviders } : {}),
                        ...(peakRules !== undefined ? { peakRules } : {}),
                        ...(providerPricingAliases !== undefined ? { providerPricingAliases } : {}),
                        nowMs: asOf,
                        logger,
                    });
                    const currency = options.currency?.() ?? 'CNY';
                    const { day } = localDayAndMonthKeys(asOf);
                    const todaySummary = attachCosts({
                        ...filterSummary(whole, day, day, undefined, context.canonical),
                        ...(whole.costState !== undefined ? { costState: whole.costState } : {}),
                    }, context.table, context.canonical, context, excludedCostProviders, providerCostMultipliers);
                    const providerNames = options.providerNames !== undefined
                        ? await options.providerNames().catch(() => undefined)
                        : undefined;
                    const budget = evaluateGlobalBudget(whole, context, options.budgetConfig?.(), currency, asOf, excludedCostProviders, providerNames, providerCostMultipliers);
                    let peakSchedule;
                    if (context.available) {
                        const tryResolveSchedule = (rawModel, provider) => {
                            if (rawModel === '' || isProviderCostExcluded(provider, excludedCostProviders))
                                return undefined;
                            const rules = context.ratesForModel(rawModel, provider);
                            if (rules === undefined)
                                return undefined;
                            const modelId = context.resolveModel(rawModel).modelId ?? rawModel;
                            const matchedRule = resolvePeakRuleFor(context.peakRules, provider, modelId, rawModel);
                            const scopedProvider = matchedRule?.provider !== undefined ? provider : undefined;
                            return activePeakScheduleOf(modelId, rules, asOf, scopedProvider);
                        };
                        if (filter.model !== undefined) {
                            peakSchedule = tryResolveSchedule(filter.model, filter.provider);
                        }
                        if (peakSchedule === undefined) {
                            const rateCandidates = todaySummary.rateRows.length > 0 ? todaySummary.rateRows : whole.rateRows;
                            const seen = new Set();
                            const ranked = [...rateCandidates].sort((a, b) => {
                                const ta = a.totals.inputTokens + a.totals.outputTokens + a.totals.cacheReadTokens + a.totals.cacheWriteTokens;
                                const tb = b.totals.inputTokens + b.totals.outputTokens + b.totals.cacheReadTokens + b.totals.cacheWriteTokens;
                                return tb - ta;
                            });
                            for (const row of ranked) {
                                const key = `${row.provider ?? ''}\0${row.model}`;
                                if (seen.has(key))
                                    continue;
                                seen.add(key);
                                const found = tryResolveSchedule(row.model, row.provider);
                                if (found !== undefined) {
                                    peakSchedule = found;
                                    break;
                                }
                            }
                        }
                    }
                    const nonEmptyProviders = todaySummary.byProvider.filter(row => row.provider !== '');
                    const sortedProviders = [...nonEmptyProviders].sort((a, b) => {
                        if (todaySummary.costState === 'ready' && b.cost !== a.cost)
                            return b.cost - a.cost;
                        const ta = a.totals.inputTokens + a.totals.outputTokens + a.totals.cacheReadTokens + a.totals.cacheWriteTokens;
                        const tb = b.totals.inputTokens + b.totals.outputTokens + b.totals.cacheReadTokens + b.totals.cacheWriteTokens;
                        return tb - ta || b.totals.requests - a.totals.requests;
                    });
                    const topProviders = sortedProviders.slice(0, 3).map((row) => {
                        const displayName = providerNames?.[row.provider];
                        const excluded = isProviderCostExcluded(row.provider, excludedCostProviders);
                        return {
                            provider: row.provider,
                            ...(displayName !== undefined && displayName !== '' ? { displayName } : {}),
                            tokens: row.totals.inputTokens + row.totals.outputTokens + row.totals.cacheReadTokens + row.totals.cacheWriteTokens,
                            cost: row.cost,
                            ...(excluded ? { excluded: true } : {}),
                        };
                    });
                    res.writeHead(200, {
                        'content-type': 'application/json; charset=utf-8',
                        'cache-control': 'no-store',
                    });
                    res.end(JSON.stringify({
                        scope: 'sidebar-summary',
                        asOf,
                        day,
                        total: todaySummary.total,
                        totalCost: todaySummary.totalCost,
                        ...(todaySummary.excludedProviderCount !== undefined && todaySummary.excludedProviderCount > 0
                            ? {
                                excludedProviderCount: todaySummary.excludedProviderCount,
                                ...(todaySummary.excludedCost !== undefined ? { excludedCost: todaySummary.excludedCost } : {}),
                            }
                            : {}),
                        costState: todaySummary.costState,
                        currency,
                        usdExchangeRate: context.usdExchangeRate,
                        ...(budget !== undefined ? { budget } : {}),
                        ...(peakSchedule !== undefined ? { peakSchedule } : {}),
                        topProviders,
                        totalProviderCount: nonEmptyProviders.length,
                    }));
                    return;
                }
                if (filter.fields === 'cache-survival') {
                    const [samples, providerNames] = await Promise.all([
                        readRecentCacheSamples(dataDir, { nowMs: asOf, logger }).catch((error) => {
                            logger.warn('[token-usage] cache survival overview sample read failed:', error);
                            return [];
                        }),
                        options.providerNames !== undefined
                            ? options.providerNames().catch(() => undefined)
                            : Promise.resolve(undefined),
                    ]);
                    const predictor = options.cacheHitPredictor;
                    const rows = summarizeCacheSurvivalOverview(samples, {
                        nowMs: asOf,
                        ...(predictor !== undefined ? { predictor } : {}),
                    });
                    res.writeHead(200, {
                        'content-type': 'application/json; charset=utf-8',
                        'cache-control': 'no-store',
                    });
                    res.end(JSON.stringify({
                        scope: 'cache-survival',
                        asOf,
                        windowDays: DEFAULT_SAMPLE_MAX_AGE_DAYS,
                        minHits: DEFAULT_MIN_HITS,
                        minMisses: DEFAULT_MIN_MISSES,
                        strategy: predictor?.name ?? SURVIVAL_CURVE_STRATEGY,
                        rows,
                        ...(providerNames !== undefined ? { providerNames } : {}),
                    }));
                    return;
                }
                if (isAlertsOnly) {
                    const { context, whole, allRecords, scoped } = await loadAlertsStatsBase({
                        dataDir,
                        isCurrentDir: () => dir() === dataDir,
                        metaStoreOf,
                        ...(filter.root !== undefined ? { root: filter.root } : {}),
                        scope: 'self',
                        includeChildren: false,
                        sessionIds: filter.sessionIds,
                        childGroups: [],
                        needAllRecords: true,
                        ...(excludedCostProviders !== undefined ? { excludedCostProviders } : {}),
                        ...(peakRules !== undefined ? { peakRules } : {}),
                        ...(providerPricingAliases !== undefined ? { providerPricingAliases } : {}),
                        nowMs: asOf,
                        logger,
                    });
                    const currency = options.currency?.() ?? 'CNY';
                    const budgetCfg = options.budgetConfig?.();
                    const providerNames = budgetCfg?.providers !== undefined && options.providerNames !== undefined
                        ? await options.providerNames().catch(() => undefined)
                        : undefined;
                    const budget = evaluateGlobalBudget(whole, context, budgetCfg, currency, asOf, excludedCostProviders, providerNames, providerCostMultipliers);
                    const peakSchedules = [];
                    if (context.available) {
                        const seenScheduleKeys = new Set();
                        const considerModel = (rawModel, provider) => {
                            if (rawModel === '')
                                return;
                            const rules = context.ratesForModel(rawModel, provider);
                            if (rules === undefined)
                                return;
                            const modelId = context.resolveModel(rawModel).modelId ?? rawModel;
                            const matchedRule = resolvePeakRuleFor(context.peakRules, provider, modelId, rawModel);
                            const scopedProvider = matchedRule?.provider !== undefined ? provider : undefined;
                            const dedupeKey = `${scopedProvider ?? ''}\0${modelId}`;
                            if (seenScheduleKeys.has(dedupeKey))
                                return;
                            seenScheduleKeys.add(dedupeKey);
                            const schedule = activePeakScheduleOf(modelId, rules, asOf, scopedProvider);
                            if (schedule !== undefined)
                                peakSchedules.push(schedule);
                        };
                        if (filter.model !== undefined && !isProviderCostExcluded(filter.provider, excludedCostProviders)) {
                            considerModel(filter.model, filter.provider);
                        }
                        if (scoped !== undefined) {
                            let fallback;
                            for (let i = scoped.length - 1; i >= 0; i -= 1) {
                                const rec = scoped[i];
                                if (rec.kind === 'web' || rec.kind === 'failure' || rec.failureCode !== undefined)
                                    continue;
                                if (isProviderCostExcluded(rec.provider, excludedCostProviders))
                                    continue;
                                const model = effectiveModelOf(rec);
                                if (model === '')
                                    continue;
                                if (rec.kind !== 'aux') {
                                    considerModel(model, rec.provider);
                                    fallback = undefined;
                                    break;
                                }
                                if (fallback === undefined)
                                    fallback = { model, ...(rec.provider !== undefined ? { provider: rec.provider } : {}) };
                            }
                            if (fallback !== undefined)
                                considerModel(fallback.model, fallback.provider);
                        }
                        if (allRecords !== undefined) {
                            const cutoffMs = asOf - RECENT_PEAK_MODEL_WINDOW_MS;
                            for (let i = allRecords.length - 1; i >= 0; i -= 1) {
                                const rec = allRecords[i];
                                if (rec.time < cutoffMs)
                                    continue;
                                if (rec.kind === 'aux' || rec.kind === 'web' || rec.kind === 'failure' || rec.failureCode !== undefined)
                                    continue;
                                if (isProviderCostExcluded(rec.provider, excludedCostProviders))
                                    continue;
                                considerModel(effectiveModelOf(rec), rec.provider);
                            }
                        }
                    }
                    let contextAnomaly;
                    if (filter.root !== undefined && scoped !== undefined && scoped.length >= CACHE_COLLAPSE_WINDOW + 1) {
                        const rawMain = requestSeriesSplitOf(scoped, undefined, undefined, undefined, context.canonical, undefined, excludedCostProviders).main;
                        if (rawMain.length >= CACHE_COLLAPSE_WINDOW + 1) {
                            let mainPoints = rawMain;
                            if (options.sessionImageCompressions !== undefined) {
                                const compressions = await options.sessionImageCompressions([filter.root]).catch(() => []);
                                if (compressions.length > 0) {
                                    mainPoints = attachImageCompressionsToRequestPoints(rawMain, compressions);
                                }
                            }
                            const candidate = evaluateCacheCollapseAlert(mainPoints, {
                                sessionId: filter.root,
                                nowMs: asOf,
                                config: resolveAlertsConfig(undefined),
                            });
                            if (candidate !== undefined) {
                                contextAnomaly = {
                                    dedupeKey: candidate.dedupeKey,
                                    cycleKey: candidate.cycleKey,
                                    sessionId: candidate.sessionId,
                                    consecutiveTurns: candidate.consecutiveTurns,
                                    avgHitRatePct: candidate.avgHitRatePct,
                                    baselineHitRatePct: candidate.baselineHitRatePct,
                                    promptTokens: candidate.promptTokens,
                                    model: candidate.model,
                                };
                            }
                        }
                    }
                    res.writeHead(200, {
                        'content-type': 'application/json; charset=utf-8',
                        'cache-control': 'no-store',
                    });
                    res.end(JSON.stringify({
                        scope: 'alerts',
                        asOf,
                        ...(budget !== undefined ? { budget } : {}),
                        peakSchedules,
                        ...(contextAnomaly !== undefined ? { contextAnomaly } : {}),
                    }));
                    return;
                }
                const loaded = await loadCostedStats({
                    dataDir,
                    isCurrentDir: () => dir() === dataDir,
                    metaStoreOf,
                    ...(filter.from !== undefined ? { from: filter.from } : {}),
                    ...(filter.to !== undefined ? { to: filter.to } : {}),
                    ...(filter.compare !== undefined ? { compare: filter.compare } : {}),
                    ...(filter.model !== undefined ? { model: filter.model } : {}),
                    ...(!isProvidersOnly && filter.provider !== undefined ? { provider: filter.provider } : {}),
                    ...(!isProvidersOnly && filter.project !== undefined ? { project: filter.project } : {}),
                    ...(!isProvidersOnly && filter.root !== undefined ? { root: filter.root } : {}),
                    scope: isProvidersOnly ? 'self' : filter.scope,
                    includeChildren: !isProvidersOnly && filter.fields === 'session',
                    sessionIds: isProvidersOnly ? [] : filter.sessionIds,
                    childGroups: isProvidersOnly ? [] : filter.childGroups,
                    needAllRecords: !isProvidersOnly && filter.root === undefined && filter.sessionIds.length === 0,
                    includeHeatmap: !isProvidersOnly && filter.fields === 'full' && filter.root === undefined && filter.sessionIds.length === 0,
                    includeComparison: !isProvidersOnly && filter.fields === 'full' && filter.root === undefined && filter.sessionIds.length === 0,
                    ...(excludedCostProviders !== undefined ? { excludedCostProviders } : {}),
                    ...(providerCostMultipliers !== undefined ? { providerCostMultipliers } : {}),
                    ...(peakRules !== undefined ? { peakRules } : {}),
                    ...(providerPricingAliases !== undefined ? { providerPricingAliases } : {}),
                    nowMs: asOf,
                    logger,
                });
                const { meta, context, resolve, whole, summary, allRecords, scoped } = loaded;
                if (isProvidersOnly) {
                    const providerNames = options.providerNames !== undefined
                        ? await options.providerNames().catch(() => undefined)
                        : undefined;
                    const rawActive = options.activeProviders?.();
                    const activeProviders = rawActive !== undefined
                        ? [...new Set(rawActive.filter(key => typeof key === 'string' && key !== ''))]
                        : undefined;
                    res.writeHead(200, {
                        'content-type': 'application/json; charset=utf-8',
                        'cache-control': 'no-store',
                    });
                    res.end(JSON.stringify({
                        scope: 'whole',
                        byProvider: summary.byProvider,
                        ...(providerNames !== undefined ? { providerNames } : {}),
                        ...(activeProviders !== undefined ? { activeProviders } : {}),
                    }));
                    return;
                }
                const { table: pricing, canonical, usdExchangeRate } = context;
                filter = { ...filter, sessionIds: loaded.sessionIds, childGroups: loaded.childGroups };
                // Display-currency metadata: amounts stay RMB on the wire; the
                // page converts (÷ usdExchangeRate) when the region pick says USD.
                const currency = options.currency?.() ?? 'CNY';
                // The provider-name registry rides every payload that carries the
                // provider dimension; a host without the registry seam serves the
                // raw keys and the client falls back to them. The `chip` payload
                // carries no provider dimension — it is polled on every request —
                // so the registry is not read for it at all.
                const providerNames = filter.fields !== 'chip' && options.providerNames !== undefined
                    ? await options.providerNames().catch(() => undefined)
                    : undefined;
                // The session table's final rows: the costed bySession cells fold
                // per top-level session (the whole subtree merges in), sorted by
                // cost and truncated top-N server-side, with the metadata index's
                // titles and directories attached. The fold is unconditional —
                // subagents badge through childCount, never their own rows.
                // Project totals must see every root, not just the most expensive
                // sessions retained in the bounded session-list payload.
                const healthEnabled = options.contextHealthEnabled?.() ?? true;
                // Whole-scope session/project tables and global context-health overview
                // are only emitted on `scope: 'whole'`; session/chip reads skip folding
                // and sorting the full session ledger on every request.
                const allSessionRows = scoped === undefined
                    ? buildSessionRows(summary, meta, Infinity, healthEnabled ? whole.contextHealthBySession : undefined, canonical, healthEnabled)
                    : undefined;
                // Inline lazy upgrade: when a date-bounded whole-scope query encounters
                // legacy persisted `toolAttribution` entries lacking `day`/`byDay`,
                // recompute up to 20 active rows on the fly so Today/7d views immediately
                // isolate per-day re-reads and backfill `sessions.json` in the background.
                let effectiveAllSessionRows = allSessionRows;
                if (healthEnabled
                    && options.contextHealth !== undefined
                    && allSessionRows !== undefined
                    && allRecords !== undefined
                    && (filter.from !== undefined || filter.to !== undefined)) {
                    const MAX_INLINE_DAY_SLICE_BACKFILL = 20;
                    const staleIds = new Set();
                    for (const row of allSessionRows) {
                        const ta = row.contextHealth?.toolAttribution;
                        if (ta !== undefined && ta.day === undefined && ta.byDay === undefined) {
                            staleIds.add(row.sessionId);
                            if (staleIds.size >= MAX_INLINE_DAY_SLICE_BACKFILL)
                                break;
                        }
                    }
                    if (staleIds.size > 0) {
                        const recordsBySession = new Map();
                        for (const rec of allRecords) {
                            if (!staleIds.has(rec.sessionId))
                                continue;
                            let list = recordsBySession.get(rec.sessionId);
                            if (list === undefined) {
                                list = [];
                                recordsBySession.set(rec.sessionId, list);
                            }
                            list.push(rec);
                        }
                        const refreshedBySession = new Map();
                        for (const sid of staleIds) {
                            const snap = await options.contextHealth({
                                sessionId: sid,
                                records: recordsBySession.get(sid) ?? [],
                                pricing: context,
                                currency,
                                costState: summary.costState,
                            }).catch(() => undefined);
                            const persisted = toPersistedToolAttribution(snap?.toolAttribution);
                            if (persisted !== undefined) {
                                refreshedBySession.set(sid, persisted);
                            }
                        }
                        if (refreshedBySession.size > 0) {
                            effectiveAllSessionRows = allSessionRows.map((row) => {
                                const updatedTa = refreshedBySession.get(row.sessionId);
                                if (updatedTa === undefined || row.contextHealth === undefined)
                                    return row;
                                return {
                                    ...row,
                                    contextHealth: {
                                        ...row.contextHealth,
                                        toolAttribution: updatedTa,
                                    },
                                };
                            });
                        }
                    }
                }
                const sessionRows = effectiveAllSessionRows?.slice(0, SESSION_ROW_LIMIT);
                const syncState = healthEnabled && scoped === undefined
                    ? await readSyncState(dataDir, logger)
                    : null;
                const contextHealthSyncedAt = syncState?.contextHealthSyncedAt;
                const contextHealthSynced = contextHealthSyncedAt !== undefined;
                const globalAdvisoryOverview = healthEnabled && effectiveAllSessionRows !== undefined && options.globalAdvisoryOverview !== undefined
                    ? await options.globalAdvisoryOverview({
                        ...(filter.from !== undefined ? { from: filter.from } : {}),
                        ...(filter.to !== undefined ? { to: filter.to } : {}),
                        ...(filter.model !== undefined ? { model: filter.model } : {}),
                        ...(loaded.projectSessionIds !== undefined ? { projectSessionIds: new Set(loaded.projectSessionIds) } : {}),
                        meta,
                    }).catch((error) => {
                        logger.warn('[token-usage] global advisory overview computation failed:', error);
                        return undefined;
                    })
                    : undefined;
                const globalImageCompressionOverview = healthEnabled && effectiveAllSessionRows !== undefined && options.globalImageCompressionOverview !== undefined
                    ? await options.globalImageCompressionOverview({
                        ...(filter.from !== undefined ? { from: filter.from } : {}),
                        ...(filter.to !== undefined ? { to: filter.to } : {}),
                        ...(filter.model !== undefined ? { model: filter.model } : {}),
                        ...(loaded.projectSessionIds !== undefined ? { projectSessionIds: new Set(loaded.projectSessionIds) } : {}),
                    }).catch((error) => {
                        logger.warn('[token-usage] global image compression overview computation failed:', error);
                        return undefined;
                    })
                    : undefined;
                const contextHealthOverview = healthEnabled && effectiveAllSessionRows !== undefined
                    ? {
                        ...buildGlobalContextHealthOverview(effectiveAllSessionRows, {
                            displayCurrency: currency,
                            usdExchangeRate,
                            canonical,
                            contextHealthSynced,
                            ...(contextHealthSyncedAt !== undefined ? { contextHealthSyncedAt } : {}),
                            ...(filter.from !== undefined ? { from: filter.from } : {}),
                            ...(filter.to !== undefined ? { to: filter.to } : {}),
                        }),
                        ...(globalAdvisoryOverview !== undefined ? { advisories: globalAdvisoryOverview } : {}),
                        ...(globalImageCompressionOverview !== undefined ? { imageCompressions: globalImageCompressionOverview } : {}),
                    }
                    : undefined;
                // Strip the granular cells from the whole-scope payload: the client
                // renders the folded rows, and sending the cells would duplicate
                // every aggregate once more on the wire.
                const { bySession: _cells, ...summaryRest } = summary;
                const children = allRecords !== undefined && filter.childGroups.length > 0
                    ? childBreakdown(allRecords, filter, dataDir, resolve, pricing, canonical, context, summary.costState, whole, excludedCostProviders, providerCostMultipliers)
                    : undefined;
                // The live request pool (fields=session only): merge the scoped
                // persisted records with the observer's runtime state — scope filter
                // and dedupe happen before the 20-item cut inside the builder. A
                // host without the observer seam still gets the pool, honestly
                // capped at `settled-only` (persisted records alone).
                const liveObserver = scoped !== undefined && filter.fields === 'session' ? options.live?.() : undefined;
                const budget = evaluateGlobalBudget(whole, context, options.budgetConfig?.(), currency, asOf, excludedCostProviders, providerNames, providerCostMultipliers);
                const sessionAdvisories = healthEnabled
                    && scoped !== undefined
                    && filter.fields === 'session'
                    && options.sessionAdvisories !== undefined
                    ? await options.sessionAdvisories(filter.sessionIds).catch((error) => {
                        logger.warn('[token-usage] session advisories read failed:', error);
                        return [];
                    })
                    : [];
                const rawRequestDetails = scoped !== undefined && filter.fields === 'session'
                    ? buildSessionRequestDetails({
                        records: scoped,
                        live: liveObserver?.snapshot(filter.sessionIds, asOf) ?? { attempts: [], activeCount: 0 },
                        pricing: {
                            resolve,
                            rulesOf: (name, provider) => context.ratesForModel(name, provider),
                            modelIdOf: name => context.resolveModel(name).modelId ?? name,
                            ready: summary.costState === 'ready',
                            ...(excludedCostProviders !== undefined ? { excludedCostProviders } : {}),
                            ...(providerCostMultipliers !== undefined ? { providerCostMultipliers } : {}),
                        },
                        asOf,
                        liveCapability: liveObserver?.capability ?? 'settled-only',
                        ...(options.requestPoolLimit !== undefined ? { limit: options.requestPoolLimit() } : {}),
                    })
                    : undefined;
                const requestDetails = rawRequestDetails !== undefined && sessionAdvisories.length > 0
                    ? {
                        ...rawRequestDetails,
                        items: attachAdvisoriesToRequestDetails(rawRequestDetails.items, sessionAdvisories),
                    }
                    : rawRequestDetails;
                const timing = scoped !== undefined && filter.fields !== 'chip'
                    ? aggregateRequestTiming(scoped)
                    : undefined;
                // The subagent table's identity block: direct children's names /
                // labels / modes (external ones included) and the lineage root's
                // team mode, read off the already-loaded metadata index. A scope
                // that was not expressed as a `root` rule (the legacy explicit-id
                // form) has no root to state it for, and chip / full reads never
                // render the table.
                const subagents = filter.root !== undefined && filter.fields === 'session'
                    ? buildSubagentRoster(meta, filter.root)
                    : undefined;
                const sideConversations = filter.root !== undefined && filter.fields === 'session'
                    ? buildSideConversationRoster(meta, filter.root)
                    : undefined;
                const parentSession = filter.root !== undefined && filter.fields === 'session'
                    ? resolveParentSessionRef(meta, filter.root)
                    : undefined;
                // Single-session context health always evaluates the focused main session
                // (subagents own independent context windows and must not be summed).
                const contextHealthSessionId = filter.root ?? filter.sessionIds[0];
                const contextHealth = healthEnabled
                    && scoped !== undefined
                    && filter.fields === 'session'
                    && contextHealthSessionId !== undefined
                    && options.contextHealth !== undefined
                    ? await options.contextHealth({
                        sessionId: contextHealthSessionId,
                        records: scoped,
                        pricing: context,
                        currency,
                        costState: summary.costState,
                    }).catch((error) => {
                        logger.warn('[token-usage] context health computation failed:', error);
                        return undefined;
                    })
                    : undefined;
                // Image compression is independent of `contextHealthEnabled`.
                // On `fields=chip`, send only the focused root session's deduplicated
                // (latest per attachmentId) items to drive the composer-dock pill with
                // zero extra polling; omit the field completely when empty.
                const chipImageCompressions = scoped !== undefined
                    && filter.fields === 'chip'
                    && contextHealthSessionId !== undefined
                    && options.sessionImageCompressions !== undefined
                    ? await options.sessionImageCompressions([contextHealthSessionId])
                        .then((records) => {
                        if (records.length === 0)
                            return undefined;
                        const byAttachment = new Map();
                        for (const rec of records) {
                            const saved = Math.max(0, rec.savedBytes);
                            const existing = byAttachment.get(rec.attachmentId);
                            if (existing === undefined) {
                                byAttachment.set(rec.attachmentId, {
                                    ts: rec.ts,
                                    attachmentId: rec.attachmentId,
                                    variantId: rec.variantId,
                                    source: rec.source,
                                    preset: rec.preset,
                                    originalWidth: rec.originalWidth,
                                    originalHeight: rec.originalHeight,
                                    originalBytes: rec.originalBytes,
                                    compressedWidth: rec.compressedWidth,
                                    compressedHeight: rec.compressedHeight,
                                    compressedBytes: rec.compressedBytes,
                                    mediaType: rec.mediaType,
                                    ...(rec.name !== undefined && rec.name !== '' ? { name: rec.name } : {}),
                                    sendCount: 1,
                                    cumulativeSavedBytes: saved,
                                });
                                continue;
                            }
                            const sendCount = (existing.sendCount ?? 1) + 1;
                            const cumulativeSavedBytes = (existing.cumulativeSavedBytes ?? Math.max(0, existing.originalBytes - existing.compressedBytes)) + saved;
                            if (existing.ts > rec.ts) {
                                byAttachment.set(rec.attachmentId, {
                                    ...existing,
                                    sendCount,
                                    cumulativeSavedBytes,
                                });
                            }
                            else {
                                byAttachment.set(rec.attachmentId, {
                                    ts: rec.ts,
                                    attachmentId: rec.attachmentId,
                                    variantId: rec.variantId,
                                    source: rec.source,
                                    preset: rec.preset,
                                    originalWidth: rec.originalWidth,
                                    originalHeight: rec.originalHeight,
                                    originalBytes: rec.originalBytes,
                                    compressedWidth: rec.compressedWidth,
                                    compressedHeight: rec.compressedHeight,
                                    compressedBytes: rec.compressedBytes,
                                    mediaType: rec.mediaType,
                                    ...(rec.name !== undefined && rec.name !== ''
                                        ? { name: rec.name }
                                        : (existing.name !== undefined ? { name: existing.name } : {})),
                                    sendCount,
                                    cumulativeSavedBytes,
                                });
                            }
                        }
                        return byAttachment.size > 0 ? [...byAttachment.values()] : undefined;
                    })
                        .catch((error) => {
                        logger.warn('[token-usage] chip image compressions read failed:', error);
                        return undefined;
                    })
                    : undefined;
                // On `fields=session` / `full`, attach first-time compression anchors
                // when records exist for the session scope.
                const sessionImageCompressions = scoped !== undefined
                    && filter.fields !== 'chip'
                    && options.sessionImageCompressions !== undefined
                    ? await options.sessionImageCompressions(filter.sessionIds).catch((error) => {
                        logger.warn('[token-usage] session image compressions read failed:', error);
                        return [];
                    })
                    : [];
                const rawSplitSeries = scoped !== undefined && filter.fields !== 'chip'
                    ? requestSeriesSplitOf(scoped, filter.from, filter.to, filter.model, canonical, summary.costState === 'ready' ? context : undefined, excludedCostProviders, providerCostMultipliers)
                    : undefined;
                const withAdvisories = rawSplitSeries !== undefined && sessionAdvisories.length > 0
                    ? {
                        ...rawSplitSeries,
                        all: attachAdvisoriesToRequestPoints(rawSplitSeries.all, sessionAdvisories),
                        main: attachAdvisoriesToRequestPoints(rawSplitSeries.main, sessionAdvisories),
                    }
                    : rawSplitSeries;
                const splitSeries = withAdvisories !== undefined && sessionImageCompressions.length > 0
                    ? (() => {
                        // Only the focused root session's own compression events belong on
                        // `main`; subtree descendant compressions stay on `all` only.
                        const mainImageCompressions = contextHealthSessionId !== undefined
                            ? sessionImageCompressions.filter(rec => rec.sessionId === contextHealthSessionId)
                            : sessionImageCompressions;
                        const durationMsOf = (rec) => {
                            if (typeof rec.startedAt === 'number' && Number.isFinite(rec.startedAt) && rec.time > rec.startedAt) {
                                return rec.time - rec.startedAt;
                            }
                            if (typeof rec.latencyMs === 'number' && Number.isFinite(rec.latencyMs) && rec.latencyMs > 0) {
                                return rec.latencyMs;
                            }
                            if (rec.attemptTiming !== undefined
                                && Number.isFinite(rec.attemptTiming.startedAt)
                                && Number.isFinite(rec.attemptTiming.settledAt)
                                && rec.attemptTiming.settledAt > rec.attemptTiming.startedAt) {
                                return rec.attemptTiming.settledAt - rec.attemptTiming.startedAt;
                            }
                            return undefined;
                        };
                        const durationMapOf = (records, includeAux) => {
                            const map = new Map();
                            for (const rec of records) {
                                if (rec.kind === 'web')
                                    continue;
                                if (!includeAux && rec.kind === 'aux')
                                    continue;
                                if ((rec.kind === 'failure' || rec.failureCode !== undefined) && rec.usage === undefined)
                                    continue;
                                const d = durationMsOf(rec);
                                if (d === undefined)
                                    continue;
                                const prev = map.get(rec.time);
                                if (prev === undefined || d > prev)
                                    map.set(rec.time, d);
                            }
                            return map;
                        };
                        const allDurations = scoped !== undefined ? durationMapOf(scoped, true) : undefined;
                        const mainDurations = scoped !== undefined && mainImageCompressions.length > 0
                            ? durationMapOf(scoped, false)
                            : undefined;
                        return {
                            ...withAdvisories,
                            all: attachImageCompressionsToRequestPoints(withAdvisories.all, sessionImageCompressions, allDurations),
                            main: mainImageCompressions.length > 0
                                ? attachImageCompressionsToRequestPoints(withAdvisories.main, mainImageCompressions, mainDurations)
                                : withAdvisories.main,
                        };
                    })()
                    : withAdvisories;
                // Active peak/off-peak schedule for session-scoped surfaces (CostPill &
                // TrendChart peak bands): prefer the latest main-conversation model so
                // bypass auxiliary calls (e.g. session-title) never shadow the active
                // conversation model; fall back to any record / top byModel. Flat-rate
                // models stay undefined.
                const peakSchedule = scoped !== undefined && summary.costState === 'ready'
                    ? (() => {
                        let activeEntry;
                        let fallbackEntry;
                        for (let i = scoped.length - 1; i >= 0; i -= 1) {
                            const rec = scoped[i];
                            if (rec.kind === 'web' || rec.kind === 'failure' || rec.failureCode !== undefined)
                                continue;
                            if (isProviderCostExcluded(rec.provider, excludedCostProviders))
                                continue;
                            const model = effectiveModelOf(rec);
                            if (model === '')
                                continue;
                            if (rec.kind !== 'aux') {
                                activeEntry = { model, ...(rec.provider !== undefined ? { provider: rec.provider } : {}) };
                                break;
                            }
                            if (fallbackEntry === undefined) {
                                fallbackEntry = { model, ...(rec.provider !== undefined ? { provider: rec.provider } : {}) };
                            }
                        }
                        const chosen = activeEntry
                            ?? fallbackEntry
                            ?? (() => {
                                const top = summary.byModel.find(row => row.allCostExcluded !== true)?.model;
                                return top !== undefined && top !== '' ? { model: top } : undefined;
                            })();
                        if (chosen === undefined)
                            return undefined;
                        const rules = context.ratesForModel(chosen.model, chosen.provider);
                        if (rules === undefined)
                            return undefined;
                        const modelId = context.resolveModel(chosen.model).modelId ?? chosen.model;
                        const matchedRule = resolvePeakRuleFor(context.peakRules, chosen.provider, modelId, chosen.model);
                        const scopedProvider = matchedRule?.provider !== undefined ? chosen.provider : undefined;
                        return activePeakScheduleOf(modelId, rules, asOf, scopedProvider);
                    })()
                    : undefined;
                const wholeActivePeakSlots = scoped === undefined && summary.costState === 'ready'
                    ? (() => {
                        const seenPairs = new Set();
                        const seenSlotSigs = new Set();
                        const slots = [];
                        for (const row of summary.rateRows) {
                            if (isProviderCostExcluded(row.provider, excludedCostProviders))
                                continue;
                            const modelId = context.resolveModel(row.model).modelId ?? row.model;
                            const pairKey = `${row.provider ?? ''}\0${modelId}`;
                            if (seenPairs.has(pairKey))
                                continue;
                            seenPairs.add(pairKey);
                            const rules = context.ratesForModel(row.model, row.provider);
                            if (rules === undefined)
                                continue;
                            const schedule = activePeakScheduleOf(modelId, rules, asOf, row.provider);
                            if (schedule === undefined)
                                continue;
                            for (const slot of schedule.slots) {
                                const sig = JSON.stringify({
                                    w: slot.windows,
                                    d: slot.daysOfWeek ?? null,
                                    o: slot.offDays ?? null,
                                    k: slot.workDays ?? null,
                                    tz: slot.tzOffsetHours ?? null,
                                });
                                if (seenSlotSigs.has(sig))
                                    continue;
                                seenSlotSigs.add(sig);
                                slots.push(slot);
                            }
                        }
                        return slots.length > 0 ? slots : undefined;
                    })()
                    : undefined;
                const availableProviders = loaded.availableProviders.map(item => {
                    if (item.id === MISSING_PROVIDER_KEY)
                        return item;
                    const name = providerNames?.[item.id];
                    return name !== undefined && name !== '' ? { id: item.id, name } : item;
                });
                const activity = scoped === undefined
                    ? computeActivityInsights({
                        records: filter.provider !== undefined
                            ? filterRecordsByRange(allRecords ?? [], undefined, dayRangeFilter(undefined, undefined, undefined, undefined, filter.provider))
                            : (allRecords ?? []),
                        wholeByDay: filter.provider !== undefined ? summary.byDay : whole.byDay,
                        meta,
                        pricing: context,
                        nowMs: asOf,
                        ...(filter.from !== undefined ? { from: filter.from } : {}),
                        ...(filter.to !== undefined ? { to: filter.to } : {}),
                        ...(filter.model !== undefined ? { model: filter.model } : {}),
                        ...(loaded.projectSessionIds !== undefined ? { projectSessionIds: loaded.projectSessionIds } : {}),
                    })
                    : undefined;
                const activeProvider = scoped !== undefined && (budget?.providers?.length ?? 0) > 0
                    ? (() => {
                        let fallback = '';
                        for (let i = scoped.length - 1; i >= 0; i -= 1) {
                            const rec = scoped[i];
                            if (rec.kind === 'web' || rec.provider === undefined || rec.provider === '')
                                continue;
                            if (rec.kind !== 'aux')
                                return rec.provider;
                            if (fallback === '')
                                fallback = rec.provider;
                        }
                        if (fallback !== '')
                            return fallback;
                        const row = summary.byProvider.find(item => item.provider !== '');
                        return row?.provider;
                    })()
                    : undefined;
                let cacheSurvival;
                if (scoped !== undefined && filter.fields === 'chip' && contextHealthSessionId !== undefined) {
                    const anchor = extractSessionCacheAnchor(scoped, contextHealthSessionId);
                    if (anchor !== undefined) {
                        const samples = await readRecentCacheSamples(dataDir, {
                            nowMs: asOf,
                            logger,
                        }).catch((error) => {
                            logger.warn('[token-usage] cache survival sample read failed:', error);
                            return [];
                        });
                        const survival = fitCacheSurvival({
                            anchor,
                            nowMs: asOf,
                            samples,
                            ...(options.cacheHitPredictor !== undefined ? { predictor: options.cacheHitPredictor } : {}),
                        });
                        cacheSurvival = { anchor, survival };
                    }
                }
                const payload = scoped !== undefined
                    ? slimSessionPayload({
                        summary,
                        sessionIds: filter.sessionIds,
                        series: splitSeries?.all,
                        mainSeries: splitSeries?.main,
                        auxSummary: splitSeries?.auxSummary,
                        currency,
                        usdExchangeRate,
                        fields: filter.fields,
                        children,
                        timing,
                        requestDetails,
                        providerNames,
                        providerCostMultipliers: serializedMultipliers,
                        subagents,
                        sideConversations,
                        parentSession,
                        contextHealth,
                        peakSchedule,
                        activeProvider,
                        budget,
                        chipImageCompressions,
                        cacheSurvival,
                    })
                    : {
                        ...summaryRest,
                        scope: 'whole',
                        sessionRows: sessionRows ?? [],
                        projectRows: projectRowsOf(allSessionRows ?? []),
                        availableProviders,
                        currency,
                        usdExchangeRate,
                        ...(providerNames !== undefined ? { providerNames } : {}),
                        ...(serializedMultipliers !== undefined ? { providerCostMultipliers: serializedMultipliers } : {}),
                        ...(contextHealthOverview !== undefined ? { contextHealthOverview } : {}),
                        ...(budget !== undefined ? { budget } : {}),
                        ...(activity !== undefined ? { activity } : {}),
                        ...(wholeActivePeakSlots !== undefined ? { activePeakSlots: wholeActivePeakSlots } : {}),
                        ...(loaded.heatmapDays !== undefined ? { heatmapDays: loaded.heatmapDays } : {}),
                        ...(loaded.heatmapEndDay !== undefined ? { heatmapEndDay: loaded.heatmapEndDay } : {}),
                        ...(loaded.periodComparison !== undefined ? { periodComparison: loaded.periodComparison } : {}),
                    };
                res.writeHead(200, {
                    'content-type': 'application/json; charset=utf-8',
                    // Stats change with every request; the browser must not cache them.
                    'cache-control': 'no-store',
                });
                res.end(JSON.stringify(payload));
            }
            catch (error) {
                res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
            }
        },
    };
}
//# sourceMappingURL=stats-route.js.map