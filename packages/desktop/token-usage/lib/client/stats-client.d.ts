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
import { type AlertsStatsPayload, type AnnualReportPayload, type BillShareSummary, type CacheSurvivalOverviewPayload, type PeriodCompareMode, type ProvidersStatsPayload, type SessionChipStatsPayload, type SessionDetailStatsPayload, type SidebarSummaryPayload, type StatsScope, type StatsPayload, type WholeStatsView } from '../wire.ts';
/** Locally discriminated stats query intent. The `intent` tag never goes on the wire. */
export type StatsQueryRequest = {
    intent: 'whole';
    from?: string | undefined;
    to?: string | undefined;
    compare?: PeriodCompareMode | undefined;
    model?: string | undefined;
    project?: string | undefined;
    provider?: string | undefined;
} | {
    intent: 'providers';
} | {
    intent: 'alerts';
    root?: string | undefined;
    model?: string | undefined;
    provider?: string | undefined;
} | {
    intent: 'sidebar-summary';
    model?: string | undefined;
    provider?: string | undefined;
} | {
    intent: 'cache-survival';
} | {
    intent: 'chip';
    root: string;
    scope: StatsScope;
} | {
    intent: 'session';
    root: string;
    scope: StatsScope;
};
/** Exact decoded response type for each local query intent. */
export interface StatsResponseMap {
    whole: WholeStatsView;
    providers: ProvidersStatsPayload;
    alerts: AlertsStatsPayload;
    'sidebar-summary': SidebarSummaryPayload;
    'cache-survival': CacheSurvivalOverviewPayload;
    chip: SessionChipStatsPayload;
    session: SessionDetailStatsPayload;
}
/** Optional transport controls for {@link fetchStats}. */
export interface FetchStatsOptions {
    signal?: AbortSignal | undefined;
}
/** Encode one local query intent into the existing `/token-usage/stats` URL. */
export declare function statsQueryUrl(request: StatsQueryRequest): string;
/**
 * Decode a `fields=providers` response (or a legacy full whole-log response
 * from an older host) into {@link ProvidersStatsPayload}, picking only valid
 * provider rows and display-name entries.
 */
export declare function decodeProvidersStats(value: unknown): ProvidersStatsPayload;
/**
 * Decode a `fields=alerts` payload from `unknown`. Validates `asOf`, optional
 * `budget`, active/recent peak-pricing schedules, and optional `contextAnomaly`.
 */
export declare function decodeAlertsStats(value: unknown): AlertsStatsPayload;
/**
 * Decode a `fields=sidebar-summary` payload from `unknown`. Validates today's
 * totals/cost, currency/exchange metadata, optional budget and active peak
 * schedule, and top-provider summary rows.
 */
export declare function decodeSidebarSummaryStats(value: unknown): SidebarSummaryPayload;
/**
 * Decode a `fields=chip` session summary from `unknown`. Preserves its lean
 * shape and never fabricates `byModel` or `pricing`.
 */
export declare function decodeSessionChipStats(value: unknown): SessionChipStatsPayload;
/**
 * Decode a `fields=session` session detail payload from `unknown`.
 */
export declare function decodeSessionDetailStats(value: unknown): SessionDetailStatsPayload;
/**
 * Decode a whole-log analytics response (`fields=full`) from `unknown`.
 * Preserves `projectRows === undefined` when an older host omits it so the
 * dashboard keeps folding projects from `sessionRows`.
 */
export declare function decodeWholeStats(value: unknown): WholeStatsView;
/**
 * Subscribe to decoded `/token-usage/stats` payloads across all stats readers
 * (`chip`, `session`, `whole`, `alerts`). Used by proactive alerts to reuse
 * live updates without issuing redundant HTTP requests.
 */
export declare function subscribeStatsPayload(listener: (payload: StatsPayload) => void): () => void;
/** Decode a `fields=cache-survival` response into {@link CacheSurvivalOverviewPayload}. */
export declare function decodeCacheSurvivalOverview(value: unknown): CacheSurvivalOverviewPayload;
export declare function fetchStats<R extends StatsQueryRequest>(request: R, options?: FetchStatsOptions): Promise<StatsResponseMap[R['intent']]>;
/** Query parameters for the annual report JSON endpoint. */
export interface AnnualReportQuery {
    year: number;
    anonProject?: boolean | undefined;
    hideCost?: boolean | undefined;
    includeExcluded?: boolean | undefined;
}
/** Build the `/token-usage/annual-report` JSON URL. */
export declare function annualReportUrl(query: AnnualReportQuery): string;
/** Validate the top-level structure of an annual report response. */
export declare function decodeAnnualReport(value: unknown): AnnualReportPayload;
/** Fetch and decode one annual report payload from `/token-usage/annual-report`. */
export declare function fetchAnnualReport(query: AnnualReportQuery, options?: FetchStatsOptions): Promise<AnnualReportPayload>;
/** Query parameters for the range bill-share JSON endpoint. */
export interface BillShareQuery {
    from: string;
    to: string;
    project?: string | undefined;
    model?: string | undefined;
    provider?: string | undefined;
    includeExcluded?: boolean | undefined;
}
/** Build the `/token-usage/bill-share` JSON URL. */
export declare function billShareUrl(query: BillShareQuery): string;
/** Validate the top-level numeric, boolean, and array fields of a bill-share response. */
export declare function decodeBillShareSummary(value: unknown): BillShareSummary;
/** Fetch and decode one range bill-share snapshot from `/token-usage/bill-share`. */
export declare function fetchBillShare(query: BillShareQuery, options?: FetchStatsOptions): Promise<BillShareSummary>;
//# sourceMappingURL=stats-client.d.ts.map