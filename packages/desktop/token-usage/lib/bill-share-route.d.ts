/**
 * Read-only HTTP route for range bill-share snapshots:
 * `GET /token-usage/bill-share?from=YYYY-MM-DD&to=YYYY-MM-DD[&project=…][&model=…][&provider=…][&includeExcluded=1]`.
 *
 * The route shares the stats endpoint's admission guard, pricing context and
 * excluded-provider setting. It returns one snapshot scoped to the active
 * project/model/provider filters and an equal-length previous-range cost comparison.
 *
 * @module token-usage/bill-share-route
 */
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import { type LoggerLike } from './log.ts';
import type { RouteAdmission } from './route-admission.ts';
import { type PeakRuleOverride } from './wire.ts';
export { BILL_SHARE_PATH } from './wire.ts';
/** Options for {@link createBillShareRoute}. */
export interface BillShareRouteOptions {
    /** Host admission check; omitted leaves the same-origin guard alone. */
    admission?: RouteAdmission;
    /** Reads the provider route keys excluded from cost billing per request. */
    excludedCostProviders?: () => ReadonlySet<string>;
    /** Reads the custom billing multipliers per provider route key. */
    providerCostMultipliers?: () => ReadonlyMap<string, number>;
    /** Reads the active user peak-pricing overrides. */
    peakRules?: () => readonly PeakRuleOverride[];
    /** Clock for the previous-range window and `generatedAt`; defaults to now. */
    now?: () => Date;
    /** Diagnostic sink; defaults to console. */
    logger?: LoggerLike;
}
/**
 * Build the read-only range bill-share route at {@link BILL_SHARE_PATH}.
 */
export declare function createBillShareRoute(dir: () => string, options?: BillShareRouteOptions): WebRoute;
//# sourceMappingURL=bill-share-route.d.ts.map