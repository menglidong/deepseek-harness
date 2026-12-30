/**
 * The CSV export HTTP route of the token-usage plugin: a webServer exact GET
 * route at `/token-usage/export` reusing the same admission, filter, pricing,
 * project-attribution, and subtree-folding logic as `/token-usage/stats`.
 *
 * @module token-usage/export-route
 */
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import { type LoggerLike } from './log.ts';
import type { RouteAdmission } from './route-admission.ts';
import { type DisplayCurrency, type PeakRuleOverride } from './wire.ts';
export { EXPORT_PATH } from './wire.ts';
/** Options for {@link createExportRoute}. */
export interface ExportRouteOptions {
    /** Reads the live display currency per request; defaults to `'CNY'`. */
    currency?: () => DisplayCurrency;
    /** Host admission check; omitted leaves the same-origin guard alone. */
    admission?: RouteAdmission;
    /** Reads the data directory's provider display-name registry. */
    providerNames?: () => Promise<Readonly<Record<string, string>>>;
    /** Reads the set of provider route keys excluded from cost billing per request. */
    excludedCostProviders?: () => ReadonlySet<string>;
    /** Reads the custom billing multipliers per provider route key. */
    providerCostMultipliers?: () => ReadonlyMap<string, number>;
    /** Reads the active user peak-pricing overrides. */
    peakRules?: () => readonly PeakRuleOverride[];
    /** Reads runtime routeKey → canonicalProviderId aliases inferred from provider base URLs. */
    providerPricingAliases?: () => Readonly<Record<string, string>>;
    /** Diagnostic sink; defaults to console. */
    logger?: LoggerLike;
}
/**
 * Build the CSV export route over a data directory that may relocate live.
 * @param dir - reads the data directory currently in force.
 * @param options - currency, admission, provider display names, and logger.
 * @returns the exact GET route serving UTF-8 BOM CSV downloads.
 */
export declare function createExportRoute(dir: () => string, options?: ExportRouteOptions): WebRoute;
//# sourceMappingURL=export-route.d.ts.map