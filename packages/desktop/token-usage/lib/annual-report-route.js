/**
 * Read-only HTTP route for the annual report easter egg:
 * `GET /token-usage/annual-report` serves the aggregated JSON payload.
 *
 * Shares the host admission guard, same-origin fence, pricing table,
 * and excluded-cost-provider settings with `/token-usage/stats`.
 *
 * @module token-usage/annual-report-route
 */
import { computeAnnualReport } from "./annual-report.js";
import { consoleLogger } from "./log.js";
import { createMetaStoreReader, loadCostedStats } from "./stats-query.js";
import { REFUSAL_HEADERS, refusalText, routeRejection } from "./stats-route.js";
import { ANNUAL_REPORT_PATH, } from "./wire.js";
export { ANNUAL_REPORT_PATH } from "./wire.js";
const YEAR_PATTERN = /^\d{4}$/u;
const MIN_YEAR = 2020;
const MAX_YEAR = 2100;
function defaultTargetYear(now) {
    const month = now.getMonth();
    const day = now.getDate();
    if (month === 0 && day >= 1 && day <= 10)
        return now.getFullYear() - 1;
    return now.getFullYear();
}
function parseBooleanFlag(value) {
    return value === '1' || value === 'true';
}
function parseAnnualQuery(req, now) {
    const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const rawYear = params.get('year');
    let year;
    if (rawYear === null || rawYear === '') {
        year = defaultTargetYear(now);
    }
    else if (!YEAR_PATTERN.test(rawYear)) {
        return { ok: false, message: 'invalid year' };
    }
    else {
        year = Number(rawYear);
        if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
            return { ok: false, message: 'invalid year' };
        }
    }
    return {
        ok: true,
        query: {
            year,
            privacy: {
                anonProject: parseBooleanFlag(params.get('anonProject')),
                hideCost: parseBooleanFlag(params.get('hideCost')),
            },
            includeExcluded: parseBooleanFlag(params.get('includeExcluded')),
        },
    };
}
async function loadAnnualReport(dir, metaStoreOf, options, query, now) {
    const logger = options.logger ?? consoleLogger;
    const dataDir = dir();
    const excludedCostProviders = query.includeExcluded
        ? undefined
        : options.excludedCostProviders?.();
    const providerCostMultipliers = options.providerCostMultipliers?.();
    const peakRules = options.peakRules?.();
    const loaded = await loadCostedStats({
        dataDir,
        isCurrentDir: () => dir() === dataDir,
        metaStoreOf,
        from: `${String(query.year)}-01-01`,
        to: `${String(query.year)}-12-31`,
        needAllRecords: true,
        ...(excludedCostProviders !== undefined ? { excludedCostProviders } : {}),
        ...(providerCostMultipliers !== undefined ? { providerCostMultipliers } : {}),
        ...(peakRules !== undefined ? { peakRules } : {}),
        includeHeatmap: false,
        includeComparison: false,
        nowMs: now.getTime(),
        logger,
    });
    return computeAnnualReport({
        year: query.year,
        records: loaded.allRecords ?? [],
        meta: loaded.meta,
        pricing: loaded.context,
        currency: options.currency?.() ?? 'CNY',
        costState: loaded.summary.costState,
        ...(excludedCostProviders !== undefined ? { excludedCostProviders } : {}),
        ...(providerCostMultipliers !== undefined ? { providerCostMultipliers } : {}),
        privacy: query.privacy,
        now,
    });
}
/**
 * Build the read-only annual report JSON route at {@link ANNUAL_REPORT_PATH}.
 */
export function createAnnualReportRoute(dir, options = {}) {
    const logger = options.logger ?? consoleLogger;
    const metaStoreOf = createMetaStoreReader(logger);
    return {
        kind: 'exact',
        path: ANNUAL_REPORT_PATH,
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
            const now = options.now?.() ?? new Date();
            const parsed = parseAnnualQuery(req, now);
            if (!parsed.ok) {
                res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
                res.end(parsed.message);
                return;
            }
            try {
                const payload = await loadAnnualReport(dir, metaStoreOf, options, parsed.query, now);
                res.writeHead(200, {
                    'content-type': 'application/json; charset=utf-8',
                    'cache-control': 'no-store',
                });
                res.end(JSON.stringify(payload));
            }
            catch (error) {
                logger.error('[token-usage] failed to build annual report:', error);
                res.writeHead(500, {
                    'content-type': 'application/json; charset=utf-8',
                    'cache-control': 'no-store',
                });
                res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
            }
        },
    };
}
//# sourceMappingURL=annual-report-route.js.map