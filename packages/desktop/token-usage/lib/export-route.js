/**
 * The CSV export HTTP route of the token-usage plugin: a webServer exact GET
 * route at `/token-usage/export` reusing the same admission, filter, pricing,
 * project-attribution, and subtree-folding logic as `/token-usage/stats`.
 *
 * @module token-usage/export-route
 */
import { buildExportFilename, exportDailyCsv, exportModelCsv, exportProjectCsv, exportProviderCsv, exportRecordsCsv, exportSessionCsv, } from "./csv-export.js";
import { consoleLogger } from "./log.js";
import { costOf, canonicalName, resolveRate } from "./pricing.js";
import { projectRowsOf } from "./project-rows.js";
import { providerLabel } from "./provider-label.js";
import { buildLineageIndex, buildSessionRows, dayRangeFilter, filterRecordsByRange, filterRecordsBySessions, lineageRootOf, } from "./stats.js";
import { createMetaStoreReader, isValidDayRange, loadCostedStats, sessionProjectName, } from "./stats-query.js";
import { REFUSAL_HEADERS, refusalText, routeRejection } from "./stats-route.js";
import { effectiveModelOf } from "./usage-record.js";
import { EXPORT_PATH, hasDailySlots, isExportKind, isProviderCostExcluded, resolveProviderCostMultiplier, } from "./wire.js";
export { EXPORT_PATH } from "./wire.js";
function parseExportQuery(req) {
    const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const pick = (key) => {
        const value = params.get(key);
        return value === null || value === '' ? undefined : value;
    };
    const rawKind = pick('kind');
    if (rawKind !== undefined && !isExportKind(rawKind)) {
        return { ok: false, message: 'invalid export kind' };
    }
    const kind = rawKind ?? 'daily';
    const from = pick('from');
    const to = pick('to');
    if (!isValidDayRange(from, to)) {
        return { ok: false, message: 'invalid filter' };
    }
    const lang = params.get('lang') === 'en' ? 'en' : 'zh';
    return {
        ok: true,
        query: {
            kind,
            from,
            to,
            project: pick('project'),
            model: pick('model'),
            provider: pick('provider'),
            lang,
        },
    };
}
/**
 * Build the CSV export route over a data directory that may relocate live.
 * @param dir - reads the data directory currently in force.
 * @param options - currency, admission, provider display names, and logger.
 * @returns the exact GET route serving UTF-8 BOM CSV downloads.
 */
export function createExportRoute(dir, options = {}) {
    const logger = options.logger ?? consoleLogger;
    const metaStoreOf = createMetaStoreReader(logger);
    return {
        kind: 'exact',
        path: EXPORT_PATH,
        handler: async (req, res, peer) => {
            const rejection = routeRejection(req, options.admission, peer);
            if (rejection !== undefined) {
                res.writeHead(rejection, REFUSAL_HEADERS);
                res.end(refusalText(rejection));
                return;
            }
            if (req.method !== 'GET') {
                res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8', allow: 'GET' });
                res.end('method not allowed');
                return;
            }
            const parsed = parseExportQuery(req);
            if (!parsed.ok) {
                res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
                res.end(parsed.message);
                return;
            }
            const { kind, from, to, project, model, provider, lang } = parsed.query;
            try {
                const dataDir = dir();
                const excludedCostProviders = options.excludedCostProviders?.();
                const providerCostMultipliers = options.providerCostMultipliers?.();
                const peakRules = options.peakRules?.();
                const providerPricingAliases = options.providerPricingAliases?.();
                const loaded = await loadCostedStats({
                    dataDir,
                    isCurrentDir: () => dir() === dataDir,
                    metaStoreOf,
                    ...(from !== undefined ? { from } : {}),
                    ...(to !== undefined ? { to } : {}),
                    ...(model !== undefined ? { model } : {}),
                    ...(provider !== undefined ? { provider } : {}),
                    ...(project !== undefined ? { project } : {}),
                    needAllRecords: kind === 'records',
                    ...(excludedCostProviders !== undefined ? { excludedCostProviders } : {}),
                    ...(providerCostMultipliers !== undefined ? { providerCostMultipliers } : {}),
                    ...(peakRules !== undefined ? { peakRules } : {}),
                    ...(providerPricingAliases !== undefined ? { providerPricingAliases } : {}),
                    includeHeatmap: false,
                    includeComparison: false,
                    logger,
                });
                const { meta, context, summary } = loaded;
                const { canonical, usdExchangeRate } = context;
                const currency = options.currency?.() ?? 'CNY';
                const costReady = summary.costState === 'ready';
                const needProviderNames = kind === 'provider' || kind === 'records';
                const providerNames = needProviderNames && options.providerNames !== undefined
                    ? await options.providerNames().catch(() => undefined)
                    : undefined;
                const exportCtx = {
                    lang,
                    currency,
                    usdExchangeRate,
                    costReady,
                };
                let csv;
                let truncated = false;
                switch (kind) {
                    case 'daily':
                        csv = exportDailyCsv(summary.byDay, exportCtx);
                        break;
                    case 'project': {
                        const allSessionRows = buildSessionRows(summary, meta, Infinity, undefined, canonical, false);
                        csv = exportProjectCsv(projectRowsOf(allSessionRows), exportCtx);
                        break;
                    }
                    case 'model':
                        csv = exportModelCsv(summary.byModel, exportCtx);
                        break;
                    case 'session': {
                        const allSessionRows = buildSessionRows(summary, meta, Infinity, undefined, canonical, false);
                        csv = exportSessionCsv(allSessionRows, exportCtx);
                        break;
                    }
                    case 'provider':
                        csv = exportProviderCsv(summary.byProvider, {
                            ...exportCtx,
                            ...(providerNames !== undefined ? { providerNames } : {}),
                        });
                        break;
                    case 'records': {
                        const all = loaded.allRecords ?? [];
                        const projectScoped = loaded.projectSessionIds !== undefined
                            ? filterRecordsBySessions(all, loaded.projectSessionIds)
                            : all;
                        const filteredRecords = filterRecordsByRange(projectScoped, undefined, dayRangeFilter(from, to, model, canonical, provider));
                        const parentOf = buildLineageIndex(meta);
                        const entries = filteredRecords.map((rec) => {
                            const rootId = lineageRootOf(parentOf, rec.sessionId);
                            const rawModel = effectiveModelOf(rec);
                            const resolvedModel = rawModel !== '' ? canonicalName(rawModel, canonical) : '';
                            const providerDisplay = rec.provider !== undefined && rec.provider !== ''
                                ? providerLabel(rec.provider, providerNames)
                                : '';
                            const costExcluded = isProviderCostExcluded(rec.provider, excludedCostProviders);
                            let isPeak;
                            let costRmb;
                            if (costReady) {
                                const rules = rawModel !== '' ? context.ratesForModel(rawModel, rec.provider) : undefined;
                                if (rules !== undefined && rec.usage !== undefined) {
                                    const inputTokens = rec.usage.inputTokens;
                                    const cacheReadTokens = rec.usage.cacheReadTokens ?? 0;
                                    const cacheWriteTokens = rec.usage.cacheWriteTokens ?? 0;
                                    const resolved = resolveRate(rules, rec.time, inputTokens + cacheReadTokens + cacheWriteTokens);
                                    if (hasDailySlots(rules)) {
                                        isPeak = resolved.key.slot >= 0;
                                    }
                                    if (!costExcluded) {
                                        const multiplier = resolveProviderCostMultiplier(rec.provider, excludedCostProviders, providerCostMultipliers);
                                        costRmb = costOf({
                                            requests: 1,
                                            inputTokens,
                                            outputTokens: rec.usage.outputTokens,
                                            cacheReadTokens,
                                            cacheWriteTokens,
                                        }, resolved.prices) * multiplier;
                                    }
                                }
                                if (costExcluded && rec.usage !== undefined) {
                                    costRmb = 0;
                                }
                            }
                            return {
                                record: rec,
                                project: sessionProjectName(rec.sessionId, parentOf, meta),
                                sessionTitle: meta.get(rec.sessionId)?.title ?? meta.get(rootId)?.title ?? '',
                                model: resolvedModel,
                                providerName: providerDisplay,
                                isPeak,
                                costRmb,
                                ...(costExcluded ? { costExcluded: true } : {}),
                            };
                        });
                        const result = exportRecordsCsv(entries, exportCtx);
                        csv = result.csv;
                        truncated = result.truncated;
                        break;
                    }
                }
                const filename = buildExportFilename(kind, from, to);
                res.writeHead(200, {
                    'content-type': 'text/csv; charset=utf-8',
                    'content-disposition': `attachment; filename="${filename}"`,
                    'cache-control': 'no-store',
                    'x-content-type-options': 'nosniff',
                    ...(truncated ? { 'x-token-usage-truncated': 'true' } : {}),
                });
                res.end(csv);
            }
            catch (error) {
                res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
            }
        },
    };
}
//# sourceMappingURL=export-route.js.map