/**
 * Read-only HTTP route for the annual report easter egg:
 * `GET /token-usage/annual-report` serves the aggregated JSON payload.
 *
 * Shares the host admission guard, same-origin fence, pricing table,
 * and excluded-cost-provider settings with `/token-usage/stats`.
 *
 * @module token-usage/annual-report-route
 */
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import { type LoggerLike } from './log.ts';
import type { RouteAdmission } from './route-admission.ts';
import { type DisplayCurrency, type PeakRuleOverride } from './wire.ts';
export { ANNUAL_REPORT_PATH } from './wire.ts';
/** Options for {@link createAnnualReportRoute}. */
export interface AnnualReportRouteOptions {
    /** Reads the live display currency per request; defaults to `'CNY'`. */
    currency?: () => DisplayCurrency;
    /** Host admission check; omitted leaves the same-origin guard alone. */
    admission?: RouteAdmission;
    /** Reads the set of provider route keys excluded from cost billing per request. */
    excludedCostProviders?: () => ReadonlySet<string>;
    /** Reads the custom billing multipliers per provider route key. */
    providerCostMultipliers?: () => ReadonlyMap<string, number>;
    /** Reads the active user peak-pricing overrides. */
    peakRules?: () => readonly PeakRuleOverride[];
    /** Clock provider for default year & YTD calculations; defaults to `() => new Date()`. */
    now?: () => Date;
    /** Diagnostic sink; defaults to console. */
    logger?: LoggerLike;
}
/**
 * Build the read-only annual report JSON route at {@link ANNUAL_REPORT_PATH}.
 */
export declare function createAnnualReportRoute(dir: () => string, options?: AnnualReportRouteOptions): WebRoute;
//# sourceMappingURL=annual-report-route.d.ts.map